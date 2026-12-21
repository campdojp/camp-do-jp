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

  const safePhase = escapeHtml(phaseLabel);
  const safeLabel = escapeHtml(params.contestLabel);
  const safeDuel = escapeHtml(params.duelText);
  const safeVoteUrl = escapeHtml(params.voteUrl);
  const safeUnsubUrl = escapeHtml(params.unsubscribeUrl);

  const subject = isFollowUp
    ? isFinal
      ? 'Última chamada: a Grande Final do CAMP JP ainda aguarda seu voto'
      : `Lembrete: ainda dá tempo de votar nas ${phaseLabel} do CAMP JP`
    : isFinal
      ? 'A Grande Final do CAMP JP está aberta para votação'
      : `Hora de votar: ${phaseLabel} liberadas no CAMP JP`;

  const headline = isFollowUp
    ? isFinal
      ? 'Ainda dá tempo de decidir o campeão!'
      : 'Você ainda não registrou seu voto!'
    : isFinal
      ? 'A Grande Final começou agora!'
      : `Votação aberta: ${safePhase}`;

  const intro = isFollowUp
    ? `Já se passaram ${params.followUpHours}h desde a abertura e ainda não identificamos seu voto neste confronto. Assista às edits e faça sua escolha antes que o prazo encerre.`
    : isFinal
      ? 'Chegou o momento mais esperado do campeonato! Assista às duas edits finalistas com calma e vote em quem merece levantar o troféu.'
      : 'Um novo confronto acabou de abrir no chaveamento oficial. Entre agora, assista às edits com som e garanta o seu voto.';

  const badgeBg = isFinal ? '#facc15' : '#27272a';
  const badgeColor = isFinal ? '#09090b' : '#fde047';

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#070709;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e4e4e7;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070709;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#0e0e13;border:1px solid #2b261b;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="height:4px;background:linear-gradient(90deg,#b45309 0%,#fde047 50%,#d97706 100%);font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:20px 24px;background-color:#131218;border-bottom:1px solid #25252e;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="left" valign="middle">
                    <table role="presentation" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="width:34px;height:34px;background-color:#1b1710;border:1.5px solid #f59e0b;border-radius:9px;text-align:center;vertical-align:middle;font-size:17px;line-height:32px;">
                          &#127942;
                        </td>
                        <td style="padding-left:10px;vertical-align:middle;">
                          <span style="display:block;font-size:15px;font-weight:900;letter-spacing:-0.02em;color:#ffffff;line-height:1.1;">CAMP <span style="color:#facc15;">JP</span></span>
                          <span style="display:block;font-size:10px;color:#a1a1aa;letter-spacing:0.04em;">@JPEdits00</span>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:5px 10px;border-radius:999px;background-color:${badgeBg};color:${badgeColor};font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;">
                      ${safePhase}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 24px 24px 24px;">
              <h1 style="margin:0 0 12px 0;font-size:23px;line-height:1.25;font-weight:800;color:#ffffff;letter-spacing:-0.02em;">
                ${headline}
              </h1>
              <p style="margin:0 0 22px 0;font-size:14px;line-height:1.65;color:#b4b4bd;">
                ${escapeHtml(intro)}
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#16161d;border:1px solid #302b1f;border-radius:14px;margin-bottom:24px;">
                <tr>
                  <td style="padding:18px 20px;">
                    <p style="margin:0 0 6px 0;font-size:10px;letter-spacing:0.09em;text-transform:uppercase;color:#facc15;font-weight:800;">
                      ${safeLabel}
                    </p>
                    <p style="margin:0;font-size:18px;font-weight:800;color:#fafafa;line-height:1.3;">
                      ${safeDuel}
                    </p>
                  </td>
                </tr>
              </table>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:20px;">
                <tr>
                  <td align="center" style="border-radius:12px;background-color:#facc15;">
                    <a href="${safeVoteUrl}" target="_blank" rel="noopener noreferrer" style="display:block;padding:15px 24px;font-size:14px;font-weight:800;color:#09090b;text-decoration:none;border-radius:12px;text-align:center;">
                      Assistir e votar no Mata-Mata &rarr;
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:0;font-size:11px;line-height:1.6;color:#71717a;">
                Link direto caso o botão não abra:<br />
                <a href="${safeVoteUrl}" style="color:#facc15;word-break:break-all;text-decoration:none;">${safeVoteUrl}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px;background-color:#0a0a0e;border-top:1px solid #22222a;font-size:11px;line-height:1.6;color:#71717a;">
              Aviso oficial enviado por <span style="color:#d4d4d8;">campdojp@gmail.com</span>. Seu e-mail fica protegido com criptografia AES-256.<br />
              <a href="${safeUnsubUrl}" style="color:#a1a1aa;text-decoration:underline;">Cancelar estes lembretes</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `${headline}\n\n${params.contestLabel}: ${params.duelText}\n\n${intro}\n\nVote agora: ${params.voteUrl}\n\nCancelar lembretes: ${params.unsubscribeUrl}`;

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
}): Promise<{
  ok: true;
  provider: EmailProviderName;
  fromAddress: string;
  to: string;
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
  const safeBaseUrl = isValidAppUrl(params.appBaseUrl);
  const content = buildVoteReminderEmailContent({
    phase: 'final',
    contestLabel: 'E-mail de Teste · Painel Admin',
    duelText: 'Tudo certo com o envio automático do CAMP JP!',
    kind: 'initial',
    voteUrl: `${safeBaseUrl}/chaveamento`,
    unsubscribeUrl: `${safeBaseUrl}/`,
    followUpHours: 3,
  });
  const delivery = await sendEmailViaConfiguredProvider({
    to: email,
    subject: '[TESTE] Lembrete oficial do CAMP JP funcionando!',
    html: content.html,
    text: content.text,
  });
  return {
    ok: true,
    provider: delivery.provider,
    fromAddress: status.fromAddress,
    to: email,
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
