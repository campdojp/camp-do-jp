import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { ensureSchemaInitialized, getPool, isDatabaseConfigured } from '../db/index.js';

export const ALLOWED_REMINDER_PHASES = [
  'round_of_16',
  'quarterfinals',
  'semifinals',
  'final',
] as const;

export type ReminderPhase = (typeof ALLOWED_REMINDER_PHASES)[number];
export type ReminderDeliveryKind = 'initial' | 'followup';
export type EmailProviderName = 'resend' | 'brevo' | 'gmail' | null;

const PHASE_LABELS: Record<ReminderPhase, string> = {
  round_of_16: 'Oitavas de Final',
  quarterfinals: 'Quartas de Final',
  semifinals: 'Semifinais',
  final: 'Grande Final',
};

const EPHEMERAL_REMINDER_SECRET = crypto.randomBytes(32).toString('hex');
const EMAIL_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function cleanEnvValue(name: string): string {
  const raw = process.env[name];
  if (typeof raw !== 'string') return '';
  let val = raw.trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

function resolveReminderSecret(secretOverride?: string): string {
  if (secretOverride && secretOverride.trim().length >= 8) {
    return secretOverride.trim();
  }
  const dedicated = cleanEnvValue('REMINDER_ENCRYPTION_KEY');
  if (dedicated && dedicated.length >= 16) return dedicated;

  const hmacFallback = cleanEnvValue('VOTING_HMAC_SECRET');
  if (hmacFallback && hmacFallback.length >= 16) return hmacFallback;

  const vercelProject = cleanEnvValue('VERCEL_PROJECT_ID');
  if (vercelProject) {
    return crypto
      .createHmac('sha256', vercelProject)
      .update(`campjp-reminder:${cleanEnvValue('VERCEL_ORG_ID') || vercelProject}`)
      .digest('hex');
  }
  return EPHEMERAL_REMINDER_SECRET;
}

function deriveAesKey(secretOverride?: string): Buffer {
  return crypto
    .createHash('sha256')
    .update(`campjp-email-aes:${resolveReminderSecret(secretOverride)}`)
    .digest();
}

export function normalizeReminderEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized.length > 254) return null;
  if (!EMAIL_REGEX.test(normalized)) return null;
  return normalized;
}

export function normalizeReminderPhases(raw: unknown): ReminderPhase[] {
  if (!Array.isArray(raw)) {
    return [...ALLOWED_REMINDER_PHASES];
  }
  const allowed = new Set<string>(ALLOWED_REMINDER_PHASES);
  const filtered = Array.from(
    new Set(
      raw
        .map((v) => String(v || '').trim())
        .filter((v): v is ReminderPhase => allowed.has(v)),
    ),
  );
  return filtered.length > 0 ? filtered : [...ALLOWED_REMINDER_PHASES];
}

export function clampFollowUpHours(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 3;
  return Math.max(1, Math.min(24, Math.round(num)));
}

export function encryptEmail(email: string, secretOverride?: string): string {
  const key = deriveAesKey(secretOverride);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(email, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}:${authTag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptEmail(payload: string, secretOverride?: string): string {
  const parts = String(payload || '').split(':');
  if (parts.length !== 3) {
    throw new Error('Payload de e-mail criptografado inválido.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(dataB64, 'base64url');
  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error('Estrutura de criptografia AES-256-GCM inválida.');
  }
  const key = deriveAesKey(secretOverride);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function hashEmail(email: string, secretOverride?: string): string {
  const normalized = email.trim().toLowerCase();
  return crypto
    .createHmac('sha256', resolveReminderSecret(secretOverride))
    .update(`campjp-email-hash:${normalized}`)
    .digest('hex');
}

export function hashDeviceToken(userUuid: string, secretOverride?: string): string {
  const clean = String(userUuid || '').trim();
  if (!clean) return '';
  return crypto
    .createHmac('sha256', resolveReminderSecret(secretOverride))
    .update(`campjp-device:${clean}`)
    .digest('hex');
}

export function createUnsubscribeToken(reminderId: string, secretOverride?: string): string {
  const idClean = String(reminderId || '').trim();
  const payload = Buffer.from(idClean, 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', resolveReminderSecret(secretOverride))
    .update(`campjp-unsub:${payload}`)
    .digest('hex');
  return `${payload}.${sig}`;
}

export function verifyUnsubscribeToken(token: string, secretOverride?: string): string | null {
  if (typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac('sha256', resolveReminderSecret(secretOverride))
    .update(`campjp-unsub:${payload}`)
    .digest('hex');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const decoded = Buffer.from(payload, 'base64url').toString('utf8');
    if (!/^rem_[a-zA-Z0-9_-]{6,64}$/.test(decoded)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getEmailProviderStatus(): {
  providerConfigured: boolean;
  provider: EmailProviderName;
  fromAddress: string;
} {
  const fromAddress =
    cleanEnvValue('EMAIL_FROM') ||
    cleanEnvValue('GMAIL_USER') ||
    'campdojp@gmail.com';

  const preferred = cleanEnvValue('EMAIL_PROVIDER').toLowerCase();
  const hasBrevo = Boolean(cleanEnvValue('BREVO_API_KEY'));
  const hasGmail = Boolean(cleanEnvValue('GMAIL_USER') && cleanEnvValue('GMAIL_APP_PASSWORD'));
  const hasResend = Boolean(cleanEnvValue('RESEND_API_KEY'));

  if (preferred === 'brevo' && hasBrevo) {
    return { providerConfigured: true, provider: 'brevo', fromAddress };
  }
  if (preferred === 'gmail' && hasGmail) {
    return { providerConfigured: true, provider: 'gmail', fromAddress };
  }
  if (preferred === 'resend' && hasResend) {
    return { providerConfigured: true, provider: 'resend', fromAddress };
  }

  // Prefer Brevo and Gmail over Resend because both support @gmail.com senders
  // (like campdojp@gmail.com) without requiring a custom owned domain.
  if (hasBrevo) {
    return { providerConfigured: true, provider: 'brevo', fromAddress };
  }
  if (hasGmail) {
    return { providerConfigured: true, provider: 'gmail', fromAddress };
  }
  if (hasResend) {
    return { providerConfigured: true, provider: 'resend', fromAddress };
  }
  return { providerConfigured: false, provider: null, fromAddress };
}

export function isValidAppUrl(raw: string): string {
  const fallback = 'https://camp-jp.vercel.app';
  const cleaned = String(raw || '').trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function buildVoteReminderEmailContent(params: {
  phase: ReminderPhase;
  contestLabel: string;
  duelText: string;
  kind: ReminderDeliveryKind;
  voteUrl: string;
  unsubscribeUrl: string;
  followUpHours: number;
}): { subject: string; text: string; html: string } {
  const phaseLabel = PHASE_LABELS[params.phase] || 'Mata-Mata';
  const isFinal = params.phase === 'final';
  const isFollowUp = params.kind === 'followup';

  const phaseTheme: Record<
    ReminderPhase,
    { accent: string; accentSoft: string; border: string; ctaText: string; tagline: string; stepHint: string }
  > = {
    round_of_16: {
      accent: '#facc15',
      accentSoft: '#221e0e',
      border: '#3a3319',
      ctaText: 'Abrir Oitavas e votar',
      tagline: 'O mata-mata começou oficialmente.',
      stepHint: 'Os 8 confrontos das Oitavas acontecem juntos no chaveamento.',
    },
    quarterfinals: {
      accent: '#38bdf8',
      accentSoft: '#0d1f2d',
      border: '#1c3b52',
      ctaText: 'Abrir Quartas e votar',
      tagline: 'Os 8 melhores editores seguem na disputa.',
      stepHint: 'Cada voto pesa ainda mais rumo às Semifinais.',
    },
    semifinals: {
      accent: '#c084fc',
      accentSoft: '#1f1330',
      border: '#3e265e',
      ctaText: 'Abrir Semifinais e votar',
      tagline: 'Um passo da Grande Final do CAMP JP.',
      stepHint: 'Dois confrontos decisivos definem os finalistas da edição.',
    },
    final: {
      accent: '#facc15',
      accentSoft: '#29200a',
      border: '#6b5314',
      ctaText: 'Votar na Grande Final',
      tagline: 'O momento máximo do torneio chegou.',
      stepHint: 'Assista às edits finalistas e decida quem levanta o troféu.',
    },
  };

  const theme = phaseTheme[params.phase] || phaseTheme.round_of_16;
  const safePhase = escapeHtml(phaseLabel);
  const safeLabel = escapeHtml(params.contestLabel);
  const safeVoteUrl = escapeHtml(params.voteUrl);
  const safeUnsubUrl = escapeHtml(params.unsubscribeUrl);

  const duelParts = params.duelText.split(/\s+(?:vs\.?|x|×)\s+/i).map((s) => s.trim()).filter(Boolean);
  const hasVsSplit = duelParts.length === 2;
  const safeDuel = escapeHtml(params.duelText);

  const subject = isFollowUp
    ? isFinal
      ? 'Última chamada · A Grande Final do CAMP JP aguarda seu voto'
      : `Lembrete · Ainda dá tempo de votar (${phaseLabel}) no CAMP JP`
    : isFinal
      ? 'A Grande Final do CAMP JP está aberta agora'
      : `Votação aberta · ${phaseLabel} liberadas no CAMP JP`;

  const eyebrow = isFollowUp ? `Segundo aviso · ${safePhase}` : `Votação oficial · ${safePhase}`;

  const headline = isFollowUp
    ? isFinal
      ? 'Sua decisão ainda pode mudar o campeão'
      : `Ainda dá tempo de votar nas ${safePhase}`
    : isFinal
      ? 'A Grande Final do CAMP JP está no ar'
      : `${safePhase} abertas para votação`;

  const intro = isFollowUp
    ? `Já se passaram ${params.followUpHours}h desde a abertura e ainda não registramos o seu voto neste confronto. Assista às edits com som e garanta sua escolha antes do encerramento.`
    : isFinal
      ? 'Chegou a decisão da temporada. Veja as duas edits finalistas com atenção e vote em quem merece erguer o troféu oficial.'
      : `${theme.tagline} Entre no site oficial, assista às edits com fone ou som alto e vote na melhor edição.`;

  const duelBlockHtml = hasVsSplit
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tr>
          <td width="43%" align="center" valign="middle" style="padding:12px 10px;background-color:#0e0e14;border:1px solid #2a2a35;border-radius:12px;">
            <span style="display:block;font-size:15px;font-weight:800;color:#fafafa;line-height:1.3;">${escapeHtml(duelParts[0])}</span>
          </td>
          <td width="14%" align="center" valign="middle">
            <span style="display:inline-block;padding:5px 8px;border-radius:8px;background-color:${theme.accentSoft};border:1px solid ${theme.border};font-size:11px;font-weight:900;color:${theme.accent};letter-spacing:0.06em;">VS</span>
          </td>
          <td width="43%" align="center" valign="middle" style="padding:12px 10px;background-color:#0e0e14;border:1px solid #2a2a35;border-radius:12px;">
            <span style="display:block;font-size:15px;font-weight:800;color:#fafafa;line-height:1.3;">${escapeHtml(duelParts[1])}</span>
          </td>
        </tr>
      </table>`
    : `<p style="margin:0;font-size:19px;font-weight:800;color:#fafafa;line-height:1.35;">${safeDuel}</p>`;

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="dark" />
  <meta name="supported-color-schemes" content="dark" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#050507;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e4e4e7;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">
    ${escapeHtml(intro)}
  </div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#050507;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#0c0c11;border:1px solid ${theme.border};border-radius:20px;overflow:hidden;">
          <tr>
            <td style="height:4px;background-color:${theme.accent};font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:22px 26px;background-color:#111117;border-bottom:1px solid #22222c;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="left" valign="middle">
                    <table role="presentation" cellspacing="0" cellpadding="0">
                      <tr>
                        <td width="38" height="38" align="center" valign="middle" style="background-color:${theme.accentSoft};border:1px solid ${theme.border};border-radius:11px;font-size:18px;line-height:38px;">
                          &#127942;
                        </td>
                        <td style="padding-left:12px;vertical-align:middle;">
                          <span style="display:block;font-size:16px;font-weight:900;letter-spacing:-0.02em;color:#ffffff;line-height:1.15;">CAMP <span style="color:${theme.accent};">JP</span></span>
                          <span style="display:block;font-size:11px;color:#a1a1aa;letter-spacing:0.02em;">Torneio Oficial · @JPEdits00</span>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:5px 11px;border-radius:999px;background-color:${theme.accentSoft};border:1px solid ${theme.border};color:${theme.accent};font-size:11px;font-weight:700;">
                      ${safePhase}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 26px 26px 26px;">
              <p style="margin:0 0 10px 0;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${theme.accent};">
                ${eyebrow}
              </p>
              <h1 style="margin:0 0 12px 0;font-size:26px;line-height:1.2;font-weight:900;color:#ffffff;letter-spacing:-0.025em;">
                ${headline}
              </h1>
              <p style="margin:0 0 24px 0;font-size:14px;line-height:1.68;color:#b8b8c2;">
                ${escapeHtml(intro)}
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#13131b;border:1px solid ${theme.border};border-radius:16px;margin-bottom:24px;">
                <tr>
                  <td style="padding:20px;">
                    <p style="margin:0 0 12px 0;font-size:11px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:${theme.accent};">
                      ${safeLabel}
                    </p>
                    ${duelBlockHtml}
                    <p style="margin:12px 0 0 0;font-size:12px;color:#9ca3af;line-height:1.5;">
                      ${escapeHtml(theme.stepHint)}
                    </p>
                  </td>
                </tr>
              </table>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:24px;">
                <tr>
                  <td align="center" style="border-radius:14px;background-color:${theme.accent};">
                    <a href="${safeVoteUrl}" target="_blank" rel="noopener noreferrer" style="display:block;padding:16px 26px;font-size:15px;font-weight:900;color:#09090b;text-decoration:none;border-radius:14px;text-align:center;">
                      ${escapeHtml(theme.ctaText)} &rarr;
                    </a>
                  </td>
                </tr>
              </table>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid #22222c;padding-top:18px;margin-bottom:18px;">
                <tr>
                  <td width="33%" valign="top" style="padding:14px 8px 0 0;">
                    <span style="display:block;font-size:11px;font-weight:800;color:${theme.accent};">01</span>
                    <span style="display:block;font-size:12px;color:#e4e4e7;font-weight:600;margin-top:2px;">Assista</span>
                    <span style="display:block;font-size:11px;color:#8e8e98;margin-top:2px;">Com som ligado</span>
                  </td>
                  <td width="33%" valign="top" style="padding:14px 8px 0 4px;">
                    <span style="display:block;font-size:11px;font-weight:800;color:${theme.accent};">02</span>
                    <span style="display:block;font-size:12px;color:#e4e4e7;font-weight:600;margin-top:2px;">Compare</span>
                    <span style="display:block;font-size:11px;color:#8e8e98;margin-top:2px;">Ritmo e corte</span>
                  </td>
                  <td width="34%" valign="top" style="padding:14px 0 0 8px;">
                    <span style="display:block;font-size:11px;font-weight:800;color:${theme.accent};">03</span>
                    <span style="display:block;font-size:12px;color:#e4e4e7;font-weight:600;margin-top:2px;">Vote</span>
                    <span style="display:block;font-size:11px;color:#8e8e98;margin-top:2px;">100% secreto</span>
                  </td>
                </tr>
              </table>
              <p style="margin:0;font-size:11px;line-height:1.6;color:#71717a;">
                Link direto caso o botão não funcione:<br />
                <a href="${safeVoteUrl}" style="color:${theme.accent};word-break:break-all;text-decoration:none;">${safeVoteUrl}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 26px;background-color:#09090d;border-top:1px solid #1e1e27;font-size:11px;line-height:1.6;color:#71717a;">
              Enviado oficialmente por <span style="color:#d4d4d8;">campdojp@gmail.com</span> · E-mail protegido com AES-256.<br />
              <a href="${safeUnsubUrl}" style="color:#a1a1aa;text-decoration:underline;">Cancelar lembretes por e-mail</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `${headline}\n\n${params.contestLabel}: ${params.duelText}\n\n${intro}\n\n${theme.ctaText}: ${params.voteUrl}\n\nCancelar lembretes: ${params.unsubscribeUrl}`;

  return { subject, text, html };
}

export async function sendEmailViaConfiguredProvider(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ provider: EmailProviderName; sent: boolean }> {
  const status = getEmailProviderStatus();
  if (!status.providerConfigured || !status.provider) {
    return { provider: null, sent: false };
  }

  const fromHeader = `CAMP JP <${status.fromAddress}>`;

  if (status.provider === 'resend') {
    const apiKey = cleanEnvValue('RESEND_API_KEY');
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [params.to],
        reply_to: 'campdojp@gmail.com',
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const lower = detail.toLowerCase();
      const hint =
        res.status === 403 && lower.includes('gmail.com')
          ? ' (O Resend não aceita @gmail.com como remetente sem domínio próprio. Remova RESEND_API_KEY e use BREVO_API_KEY ou GMAIL_APP_PASSWORD na Vercel para enviar direto por campdojp@gmail.com!)'
          : '';
      throw new Error(`Resend HTTP ${res.status}: ${detail.slice(0, 220)}${hint}`);
    }
    return { provider: 'resend', sent: true };
  }

  if (status.provider === 'brevo') {
    const apiKey = cleanEnvValue('BREVO_API_KEY');
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: 'CAMP JP', email: status.fromAddress },
        replyTo: { name: 'CAMP JP', email: 'campdojp@gmail.com' },
        to: [{ email: params.to }],
        subject: params.subject,
        htmlContent: params.html,
        textContent: params.text,
      }),
    });
    if (!res.ok) {
      const raw = await res.text().catch(() => '');
      let hint = '';
      const lower = raw.toLowerCase();
      if (res.status === 401 && lower.includes('ip')) {
        hint = ' (No Brevo, desative a restrição de IPs autorizados em Settings > Security > Authorized IPs!)';
      } else if (res.status === 401) {
        hint = ' (Verifique se BREVO_API_KEY está correta e com permissão "E-mails transacionais -> Todos".)';
      } else if (lower.includes('sender')) {
        hint = ` (Confirme o remetente ${status.fromAddress} em app.brevo.com/settings/senders.)`;
      }
      throw new Error(`Brevo HTTP ${res.status}: ${raw.slice(0, 200)}${hint}`);
    }
    return { provider: 'brevo', sent: true };
  }

  // Gmail SMTP via App Password
  const gmailUser = cleanEnvValue('GMAIL_USER');
  const gmailPass = cleanEnvValue('GMAIL_APP_PASSWORD').replace(/\s+/g, '');
  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: gmailUser,
      pass: gmailPass,
    },
  });
  await transporter.sendMail({
    from: `CAMP JP <${gmailUser}>`,
    to: params.to,
    replyTo: 'campdojp@gmail.com',
    subject: params.subject,
    text: params.text,
    html: params.html,
  });
  return { provider: 'gmail', sent: true };
}

export async function sendTestReminderEmail(params: {
  to: string;
  appBaseUrl: string;
  phase?: ReminderPhase;
  kind?: ReminderDeliveryKind;
}): Promise<{
  ok: true;
  provider: EmailProviderName;
  fromAddress: string;
  to: string;
  phase: ReminderPhase;
  kind: ReminderDeliveryKind;
}> {
  const email = normalizeReminderEmail(params.to);
  if (!email) {
    throw new Error('Informe um e-mail de destino válido para o teste.');
  }
  const status = getEmailProviderStatus();
  if (!status.providerConfigured || !status.provider) {
    throw new Error(
      'Nenhum provedor de e-mail configurado neste ambiente. Adicione BREVO_API_KEY (ou RESEND_API_KEY / GMAIL_APP_PASSWORD) na Vercel e faça Redeploy.',
    );
  }
  const safePhase: ReminderPhase =
    params.phase && ALLOWED_REMINDER_PHASES.includes(params.phase) ? params.phase : 'final';
  const safeKind: ReminderDeliveryKind = params.kind === 'followup' ? 'followup' : 'initial';
  const sampleDuels: Record<ReminderPhase, { label: string; duel: string }> = {
    round_of_16: { label: 'Teste · Oitavas de Final (Confronto 1)', duel: 'Editor Alfa vs Editor Beta' },
    quarterfinals: { label: 'Teste · Quartas de Final (Confronto 1)', duel: 'Editor Gama vs Editor Delta' },
    semifinals: { label: 'Teste · Semifinal 1', duel: 'Finalista Lado A vs Finalista Lado B' },
    final: { label: 'Teste · Grande Final Oficial', duel: 'Campeão Lado A vs Campeão Lado B' },
  };
  const sample = sampleDuels[safePhase];
  const safeBaseUrl = isValidAppUrl(params.appBaseUrl);
  const content = buildVoteReminderEmailContent({
    phase: safePhase,
    contestLabel: sample.label,
    duelText: sample.duel,
    kind: safeKind,
    voteUrl: `${safeBaseUrl}/chaveamento?stage=${encodeURIComponent(safePhase)}`,
    unsubscribeUrl: `${safeBaseUrl}/`,
    followUpHours: 3,
  });
  const delivery = await sendEmailViaConfiguredProvider({
    to: email,
    subject: `[TESTE · ${PHASE_LABELS[safePhase]}${safeKind === 'followup' ? ' · Reenvio' : ''}] ${content.subject}`,
    html: content.html,
    text: content.text,
  });
  return {
    ok: true,
    provider: delivery.provider,
    fromAddress: status.fromAddress,
    to: email,
    phase: safePhase,
    kind: safeKind,
  };
}

export interface ReminderStatusResponse {
  subscribed: boolean;
  phases: ReminderPhase[];
  followUpEnabled: boolean;
  followUpHours: number;
  providerConfigured: boolean;
  provider: EmailProviderName;
}

export async function subscribeVoteReminderInDb(params: {
  email: string;
  voterId: string;
  userUuid: string;
  phases: unknown;
  followUpEnabled: boolean;
  followUpHours: unknown;
}): Promise<ReminderStatusResponse> {
  const email = normalizeReminderEmail(params.email);
  if (!email) {
    throw new Error('Informe um e-mail válido.');
  }
  const phases = normalizeReminderPhases(params.phases);
  const followUpHours = clampFollowUpHours(params.followUpHours);
  const followUpEnabled = Boolean(params.followUpEnabled);
  const providerStatus = getEmailProviderStatus();

  await ensureSchemaInitialized();
  const pool = getPool();
  const emailHash = hashEmail(email);
  const emailEncrypted = encryptEmail(email);
  const deviceToken = hashDeviceToken(params.userUuid);
  const id = `rem_${crypto.randomBytes(12).toString('base64url')}`;

  await pool.query(
    `INSERT INTO vote_reminders (
      id, email_hash, email_encrypted, voter_id, device_token, phases, follow_up_enabled, follow_up_hours, active, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, TRUE, NOW(), NOW())
    ON CONFLICT (email_hash) DO UPDATE SET
      email_encrypted = EXCLUDED.email_encrypted,
      voter_id = CASE WHEN EXCLUDED.voter_id <> '' THEN EXCLUDED.voter_id ELSE vote_reminders.voter_id END,
      device_token = CASE WHEN EXCLUDED.device_token <> '' THEN EXCLUDED.device_token ELSE vote_reminders.device_token END,
      phases = EXCLUDED.phases,
      follow_up_enabled = EXCLUDED.follow_up_enabled,
      follow_up_hours = EXCLUDED.follow_up_hours,
      active = TRUE,
      updated_at = NOW()`,
    [
      id,
      emailHash,
      emailEncrypted,
      String(params.voterId || ''),
      deviceToken,
      JSON.stringify(phases),
      followUpEnabled,
      followUpHours,
    ],
  );

  return {
    subscribed: true,
    phases,
    followUpEnabled,
    followUpHours,
    providerConfigured: providerStatus.providerConfigured,
    provider: providerStatus.provider,
  };
}

export async function getReminderStatusForDevice(userUuid: string): Promise<ReminderStatusResponse> {
  const providerStatus = getEmailProviderStatus();
  if (!isDatabaseConfigured() || !userUuid) {
    return {
      subscribed: false,
      phases: [...ALLOWED_REMINDER_PHASES],
      followUpEnabled: true,
      followUpHours: 3,
      providerConfigured: providerStatus.providerConfigured,
      provider: providerStatus.provider,
    };
  }
  await ensureSchemaInitialized();
  const pool = getPool();
  const deviceToken = hashDeviceToken(userUuid);
  const res = await pool.query<{
    phases: string[];
    follow_up_enabled: boolean;
    follow_up_hours: number;
    active: boolean;
  }>(
    `SELECT phases, follow_up_enabled, follow_up_hours, active
     FROM vote_reminders
     WHERE device_token = $1 AND active = TRUE
     ORDER BY updated_at DESC
     LIMIT 1`,
    [deviceToken],
  );
  const row = res.rows[0];
  if (!row) {
    return {
      subscribed: false,
      phases: [...ALLOWED_REMINDER_PHASES],
      followUpEnabled: true,
      followUpHours: 3,
      providerConfigured: providerStatus.providerConfigured,
      provider: providerStatus.provider,
    };
  }
  return {
    subscribed: true,
    phases: normalizeReminderPhases(row.phases),
    followUpEnabled: Boolean(row.follow_up_enabled),
    followUpHours: clampFollowUpHours(row.follow_up_hours),
    providerConfigured: providerStatus.providerConfigured,
    provider: providerStatus.provider,
  };
}

export async function updateReminderPreferencesInDb(params: {
  userUuid: string;
  phases: unknown;
  followUpEnabled: boolean;
  followUpHours: unknown;
}): Promise<ReminderStatusResponse> {
  const providerStatus = getEmailProviderStatus();
  if (!isDatabaseConfigured() || !params.userUuid) {
    throw new Error('Não foi possível identificar seu dispositivo.');
  }
  const phases = normalizeReminderPhases(params.phases);
  const followUpHours = clampFollowUpHours(params.followUpHours);
  const followUpEnabled = Boolean(params.followUpEnabled);
  await ensureSchemaInitialized();
  const pool = getPool();
  const deviceToken = hashDeviceToken(params.userUuid);
  const updated = await pool.query(
    `UPDATE vote_reminders
     SET phases = $2::jsonb,
         follow_up_enabled = $3,
         follow_up_hours = $4,
         updated_at = NOW()
     WHERE device_token = $1 AND active = TRUE`,
    [deviceToken, JSON.stringify(phases), followUpEnabled, followUpHours],
  );
  if ((updated.rowCount ?? 0) === 0) {
    throw new Error('Nenhum lembrete ativo encontrado neste aparelho. Digite seu e-mail para ativar.');
  }
  return {
    subscribed: true,
    phases,
    followUpEnabled,
    followUpHours,
    providerConfigured: providerStatus.providerConfigured,
    provider: providerStatus.provider,
  };
}

export async function unsubscribeDeviceInDb(userUuid: string): Promise<{ ok: true }> {
  if (!isDatabaseConfigured() || !userUuid) return { ok: true };
  await ensureSchemaInitialized();
  const pool = getPool();
  const deviceToken = hashDeviceToken(userUuid);
  await pool.query(
    `UPDATE vote_reminders SET active = FALSE, updated_at = NOW() WHERE device_token = $1`,
    [deviceToken],
  );
  return { ok: true };
}

export async function unsubscribeByTokenInDb(token: string): Promise<boolean> {
  const reminderId = verifyUnsubscribeToken(token);
  if (!reminderId) return false;
  if (!isDatabaseConfigured()) return false;
  await ensureSchemaInitialized();
  const pool = getPool();
  const res = await pool.query(
    `UPDATE vote_reminders SET active = FALSE, updated_at = NOW() WHERE id = $1`,
    [reminderId],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function getReminderStatsForAdmin(): Promise<{
  activeSubscribers: number;
  totalDeliveries: number;
  initialDeliveries: number;
  followupDeliveries: number;
  lastSentAt: string | null;
  providerConfigured: boolean;
  provider: EmailProviderName;
  fromAddress: string;
}> {
  const providerStatus = getEmailProviderStatus();
  if (!isDatabaseConfigured()) {
    return {
      activeSubscribers: 0,
      totalDeliveries: 0,
      initialDeliveries: 0,
      followupDeliveries: 0,
      lastSentAt: null,
      ...providerStatus,
    };
  }
  await ensureSchemaInitialized();
  const pool = getPool();
  const [subRes, delRes] = await Promise.all([
    pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM vote_reminders WHERE active = TRUE`,
    ),
    pool.query<{
      total: number;
      initial: number;
      followup: number;
      last_sent_at: string | null;
    }>(
      `SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE kind = 'initial')::int AS initial,
        COUNT(*) FILTER (WHERE kind = 'followup')::int AS followup,
        MAX(sent_at)::text AS last_sent_at
       FROM reminder_deliveries`,
    ),
  ]);
  return {
    activeSubscribers: subRes.rows[0]?.count ?? 0,
    totalDeliveries: delRes.rows[0]?.total ?? 0,
    initialDeliveries: delRes.rows[0]?.initial ?? 0,
    followupDeliveries: delRes.rows[0]?.followup ?? 0,
    lastSentAt: delRes.rows[0]?.last_sent_at ?? null,
    ...providerStatus,
  };
}

export interface DispatchRemindersSummary {
  ok: true;
  providerConfigured: boolean;
  provider: EmailProviderName;
  openContests: number;
  activeSubscribers: number;
  pendingCount: number;
  sent: number;
  followupSent: number;
  skippedAlreadyVoted: number;
  failed: number;
  lastError?: string | null;
}

export async function dispatchDueVoteReminders(params: {
  appBaseUrl: string;
  dryRun?: boolean;
}): Promise<DispatchRemindersSummary> {
  const providerStatus = getEmailProviderStatus();
  if (!isDatabaseConfigured()) {
    return {
      ok: true,
      providerConfigured: providerStatus.providerConfigured,
      provider: providerStatus.provider,
      openContests: 0,
      activeSubscribers: 0,
      pendingCount: 0,
      sent: 0,
      followupSent: 0,
      skippedAlreadyVoted: 0,
      failed: 0,
    };
  }

  await ensureSchemaInitialized();
  const pool = getPool();
  const nowMs = Date.now();
  const safeBaseUrl = isValidAppUrl(params.appBaseUrl);

  const [matchupsRes, participantsRes, subsRes] = await Promise.all([
    pool.query<{
      id: string;
      stage: string;
      label: string;
      participant_a_id: string;
      participant_b_id: string;
      voting_status: string;
      voting_opens_at_ms: number;
      voting_closes_at_ms: number;
    }>(
      `SELECT id, stage, label, participant_a_id, participant_b_id, voting_status, voting_opens_at_ms, voting_closes_at_ms
       FROM matchups
       WHERE stage = ANY($1::text[])
         AND participant_a_id <> ''
         AND participant_b_id <> ''`,
      [ALLOWED_REMINDER_PHASES],
    ),
    pool.query<{ id: string; name: string }>(`SELECT id, name FROM participants`),
    pool.query<{
      id: string;
      email_encrypted: string;
      voter_id: string;
      phases: string[];
      follow_up_enabled: boolean;
      follow_up_hours: number;
    }>(
      `SELECT id, email_encrypted, voter_id, phases, follow_up_enabled, follow_up_hours
       FROM vote_reminders
       WHERE active = TRUE`,
    ),
  ]);

  const participantNameMap = new Map<string, string>();
  for (const p of participantsRes.rows) {
    participantNameMap.set(p.id, p.name);
  }

  const openMatchups = matchupsRes.rows.filter((m) => {
    const status = String(m.voting_status || '');
    const opensMs = Number(m.voting_opens_at_ms || 0);
    const closesMs = Number(m.voting_closes_at_ms || 0);
    if (status === 'closed') return false;
    if (closesMs > 0 && nowMs >= closesMs) return false;
    if (status === 'open') return true;
    if (status === 'scheduled' && opensMs > 0 && nowMs >= opensMs) return true;
    return false;
  });

  if (openMatchups.length === 0 || subsRes.rows.length === 0) {
    return {
      ok: true,
      providerConfigured: providerStatus.providerConfigured,
      provider: providerStatus.provider,
      openContests: openMatchups.length,
      activeSubscribers: subsRes.rows.length,
      pendingCount: 0,
      sent: 0,
      followupSent: 0,
      skippedAlreadyVoted: 0,
      failed: 0,
    };
  }

  const openIds = openMatchups.map((m) => m.id);
  const [deliveriesRes, receiptsRes] = await Promise.all([
    pool.query<{
      reminder_id: string;
      contest_id: string;
      kind: string;
      sent_at: string;
    }>(
      `SELECT reminder_id, contest_id, kind, sent_at::text
       FROM reminder_deliveries
       WHERE contest_id = ANY($1::text[])`,
      [openIds],
    ),
    pool.query<{ group_id: string; voter_id: string }>(
      `SELECT group_id, voter_id
       FROM voter_receipts
       WHERE group_id = ANY($1::text[])`,
      [openIds],
    ),
  ]);

  const deliveryMap = new Map<string, Date>();
  for (const d of deliveriesRes.rows) {
    deliveryMap.set(`${d.reminder_id}|${d.contest_id}|${d.kind}`, new Date(d.sent_at));
  }

  const votedSet = new Set<string>();
  for (const r of receiptsRes.rows) {
    votedSet.add(`${r.group_id}|${r.voter_id}`);
  }

  let pendingCount = 0;
  let sent = 0;
  let followupSent = 0;
  let skippedAlreadyVoted = 0;
  let failed = 0;
  let lastError: string | null = null;

  for (const sub of subsRes.rows) {
    const phases = normalizeReminderPhases(sub.phases);
    const phaseSet = new Set<ReminderPhase>(phases);
    const followUpHours = clampFollowUpHours(sub.follow_up_hours);
    const followUpDelayMs = followUpHours * 3600_000;

    let decryptedEmail: string | null = null;

    for (const m of openMatchups) {
      const stage = m.stage as ReminderPhase;
      if (!phaseSet.has(stage)) continue;

      const initialKey = `${sub.id}|${m.id}|initial`;
      const followupKey = `${sub.id}|${m.id}|followup`;
      const initialSentAt = deliveryMap.get(initialKey);
      const followupSentAt = deliveryMap.get(followupKey);

      let kind: ReminderDeliveryKind | null = null;
      if (!initialSentAt) {
        kind = 'initial';
      } else if (
        sub.follow_up_enabled &&
        !followupSentAt &&
        nowMs - initialSentAt.getTime() >= followUpDelayMs
      ) {
        if (sub.voter_id && votedSet.has(`${m.id}|${sub.voter_id}`)) {
          skippedAlreadyVoted += 1;
          continue;
        }
        kind = 'followup';
      }

      if (!kind) continue;
      pendingCount += 1;

      if (params.dryRun || !providerStatus.providerConfigured) {
        continue;
      }

      try {
        if (decryptedEmail === null) {
          decryptedEmail = decryptEmail(sub.email_encrypted);
        }
        const nameA = participantNameMap.get(m.participant_a_id) || 'Edit A';
        const nameB = participantNameMap.get(m.participant_b_id) || 'Edit B';
        const unsubToken = createUnsubscribeToken(sub.id);
        const voteUrl = `${safeBaseUrl}/chaveamento?stage=${encodeURIComponent(stage)}`;
        const unsubscribeUrl = `${safeBaseUrl}/api/community?view=reminder-unsubscribe&token=${encodeURIComponent(unsubToken)}`;

        const content = buildVoteReminderEmailContent({
          phase: stage,
          contestLabel: m.label || PHASE_LABELS[stage],
          duelText: `${nameA} × ${nameB}`,
          kind,
          voteUrl,
          unsubscribeUrl,
          followUpHours,
        });

        const delivery = await sendEmailViaConfiguredProvider({
          to: decryptedEmail,
          subject: content.subject,
          html: content.html,
          text: content.text,
        });

        if (delivery.sent) {
          const deliveryId = `del_${crypto.randomBytes(10).toString('base64url')}`;
          await pool.query(
            `INSERT INTO reminder_deliveries (id, reminder_id, contest_id, kind, provider, sent_at)
             VALUES ($1, $2, $3, $4, $5, NOW())
             ON CONFLICT (reminder_id, contest_id, kind) DO NOTHING`,
            [deliveryId, sub.id, m.id, kind, delivery.provider || 'unknown'],
          );
          deliveryMap.set(`${sub.id}|${m.id}|${kind}`, new Date());
          sent += 1;
          if (kind === 'followup') followupSent += 1;
        }
      } catch (err) {
        failed += 1;
        const msg = err instanceof Error ? err.message : String(err);
        if (!lastError) lastError = msg.slice(0, 260);
        console.error('Falha ao enviar lembrete de votação:', msg);
      }
    }
  }

  return {
    ok: true,
    providerConfigured: providerStatus.providerConfigured,
    provider: providerStatus.provider,
    openContests: openMatchups.length,
    activeSubscribers: subsRes.rows.length,
    pendingCount,
    sent,
    followupSent,
    skippedAlreadyVoted,
    failed,
    lastError,
  };
}

const AUTO_DISPATCH_COOLDOWN_MS = 3 * 60_000;
let lastAutoDispatchAtMs = 0;
let autoDispatchInFlight: Promise<DispatchRemindersSummary | null> | null = null;

export async function maybeAutoDispatchDueReminders(params: {
  appBaseUrl: string;
  force?: boolean;
  timeoutMs?: number;
}): Promise<void> {
  const providerStatus = getEmailProviderStatus();
  if (!providerStatus.providerConfigured || !isDatabaseConfigured()) {
    return;
  }
  const nowMs = Date.now();
  if (!params.force && nowMs - lastAutoDispatchAtMs < AUTO_DISPATCH_COOLDOWN_MS) {
    return;
  }
  if (autoDispatchInFlight) {
    return;
  }
  lastAutoDispatchAtMs = nowMs;
  const timeoutMs = Math.max(1000, Math.min(8000, params.timeoutMs ?? 4500));

  const task = dispatchDueVoteReminders({
    appBaseUrl: params.appBaseUrl,
    dryRun: false,
  })
    .catch((err) => {
      console.error(
        'Falha no disparo automático de lembretes:',
        err instanceof Error ? err.message : String(err),
      );
      return null;
    })
    .finally(() => {
      autoDispatchInFlight = null;
    });

  autoDispatchInFlight = task;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      task,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
