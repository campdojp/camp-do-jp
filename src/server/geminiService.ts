import { GoogleGenAI } from '@google/genai';
import type {
  AiAssistResponse,
  AiConfigPatch,
  AiConversationTurn,
  AiModerationVerdict,
  AiSuggestedAnnouncement,
} from '../types/championship.js';

export const GEMINI_MODEL = 'gemini-helium';
export const GEMINI_FAST_MODEL = 'gemini-3.5-flash-lite';

const MODERATION_TIMEOUT_MS = 6500;
const ASSISTANT_FAST_TIMEOUT_MS = 19000;
const ASSISTANT_DEEP_TIMEOUT_MS = 24000;

export class GeminiTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeminiTimeoutError';
  }
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env['GEMINI_API_KEY']?.trim());
}

/**
 * Normalizes Portuguese text to catch accents, punctuation bypasses, leet-speak
 * (e.g., p0rr@, c@r@lh0, v.s.f), and stretched characters (pooooorra).
 */
function normalizeForModeration(raw: string): string {
  const lowered = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const deLeeted = lowered
    .replace(/[@4]/g, 'a')
    .replace(/3/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/0/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/7/g, 't')
    .replace(/[*._\-+~`]/g, '');

  // Keep spaces separate when building word-boundary matching, collapsing 3+ repeated letters to 2
  const spaced = lowered
    .replace(/[@4]/g, 'a')
    .replace(/3/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/0/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/\s+/g, ' ')
    .trim();

  // Also build a compact version of single-letter spaced bypasses like "p o r r a" or "f d p"
  const compact = deLeeted
    .replace(/[^a-z0-9]/g, '')
    .replace(/(.)\1{2,}/g, '$1$1');

  return `${spaced} || ${compact}`;
}

const EXPLICIT_PROFANITY_PATTERNS: Array<{ re: RegExp; category: string; risk: 'medium' | 'high'; reason: string }> = [
  // Threats / hate speech / severe slurs (high risk)
  {
    re: /\b(se\s*mat[ae]|vai\s*morrer|vou\s*te\s*matar|tomara\s*que\s*morr[ae]|estupr\w*|pedofil\w*|nazist\w*|macac[oa]\s*(?:imund|nojent|burr|lixo)|preto\s*imundo|crioul[oa]|viad[oa]\s*(?:lixo|nojent|burr)|travec[oa]|sapat[ao]\w*)\b/,
    category: 'odio_ameaca',
    risk: 'high',
    reason: 'Linguagem de ódio, ameaça ou assédio grave detectada automaticamente.',
  },
  // Heavy explicit profanity & direct insults (Portuguese BR)
  {
    re: /\b(porr[ae]|caralh[oa]|karalh[oa]|krl|crlh?|fod[ae]r?|fud[ae]r?|fod[ae]se|foda\s*se|fds|pqp|fdp|vsf|vtnc|tnc|bct|bucet[ae]|xot[ae]|xoxot[ae]|piroca|cacete|punhet[ae]|boquet[ae]|merd[ae]|bost[ae]|arrombad[oa]|vagabund[oa]|desgrac[ae]\w*|filh[oa]\s*d[ae]\s*put[ae]|vai\s*toma[r]?\s*no\s*cu|vai\s*se\s*fod[ae]r?|vai\s*se\s*fud[ae]r?|vai\s*pro\s*inferno|vai\s*p[a']?\s*put[ae]|pau\s*no\s*cu|pnc|cuzao|cuz[oa]o|cuzao|put[ae]\s*que\s*pariu|put[ae]\s*merd[ae]|putinh[ae]|corno|corninh[oa]|escroto|escrot[ae]|babaca|otari[oa]|imbecil|retardad[oa]|debil\s*mental|nojent[oa]|verme|lixo\s*humano|seu\s*lixo|sua\s*lixo|edit\s*lixo|canal\s*lixo|vai\s*toma\s*nu\s*cu|chupa\s*minha|chupa\s*meu)\b/,
    category: 'palavrao_ofensa',
    risk: 'high',
    reason: 'Palavrão ou xingamento detectado pelo filtro imediato do chat.',
  },
  // Abbreviations / direct short attacks without extra words
  {
    re: /\b(idiota|burr[oa]|inutil|fracassad[oa]|horrivel\s*mesmo|vai\s*tomar|tmnc|pqpp|krlh|bsta|m3rda|puta|putão|viado|boiola|bicha|piranha|vadia|quenga|rapariga|safad[oa]\s*desgrac|chup[ae]\s*rola)\b/,
    category: 'ofensa',
    risk: 'medium',
    reason: 'Ofensa ou termo inadequado retido para avaliação da moderação.',
  },
  // Spaced / punctuated profanity acronyms (e.g. "v t n c", "f.d.p", "v s f", "filho da p")
  {
    re: /\b(v\s+t\s+n\s+c|v\s+s\s+f|f\s+d\s+p|p\s+q\s+p|t\s+m\s+n\s+c|p\s+n\s+c|k\s+r\s+l|filh[oa]\s*d[ae]\s*p)\b/,
    category: 'palavrao_evasao',
    risk: 'high',
    reason: 'Sigla ofensiva ou tentativa de burlar o filtro detectada automaticamente.',
  },
  // Spam / fraud / vote buying
  {
    re: /\b(pix\s*gratis|dinheiro\s*facil|ganhe\s*dinheiro|compre\s*voto|comprar\s*voto|bot\s*de\s*voto|voto\s*pago|link\s*na\s*bio\s*pix|urubu\s*do\s*pix|tigrinho|fortune\s*tiger|casa\s*de\s*aposta|bit\.ly\/|tinyurl\.com\/)\b/,
    category: 'spam_golpe',
    risk: 'high',
    reason: 'Possível spam, link suspeito ou tentativa de fraude detectada.',
  },
];

// Compact bypass check for stretched/punctuated spellings like "p.o.r.r.a", "c@r@lh0"
const COMPACT_BYPASS_PATTERNS: Array<{ re: RegExp; category: string; risk: 'medium' | 'high'; reason: string }> = [
  {
    re: /(porra|caralho|karalho|arrombad[oa]|vagabund[oa]|desgracad[oa]|buceta|xoxota|piroca|boquete|punheta|filhodaputa|filhadaputa|vaitomarnocu|vaisefoder|vaisefuder|putaquepariu|cuzao|desgraca|tigrinho|urubudopix|botdevoto)/,
    category: 'palavrao_evasao',
    risk: 'high',
    reason: 'Palavrão ou tentativa de burlar o filtro detectada automaticamente.',
  },
];

/**
 * Fast deterministic Portuguese moderation net (< 1ms).
 * Runs ALWAYS before Gemini so explicit profanity/slurs/insults are never missed
 * even during API timeouts, cold starts, or missing keys.
 */
export function detectExplicitViolation(rawMessage: string): AiModerationVerdict | null {
  const clean = (rawMessage || '').trim();
  if (!clean) return null;

  const combined = normalizeForModeration(clean);
  const [spaced, compact] = combined.split(' || ');

  for (const rule of EXPLICIT_PROFANITY_PATTERNS) {
    if (rule.re.test(spaced)) {
      return {
        action: 'hold',
        risk: rule.risk,
        category: rule.category,
        reason: rule.reason,
      };
    }
  }

  for (const rule of COMPACT_BYPASS_PATTERNS) {
    if (rule.re.test(compact)) {
      return {
        action: 'hold',
        risk: rule.risk,
        category: rule.category,
        reason: rule.reason,
      };
    }
  }

  return null;
}

function createGeminiClient(timeoutMs: number): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY não configurada no servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withDeadline<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new GeminiTimeoutError(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function safeParseJsonObject(raw: string | undefined): Record<string, unknown> {
  const trimmed = (raw || '').trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]);
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    }
    return {};
  }
}

const VALID_ADMIN_TABS = new Set([
  'overview',
  'ai',
  'voting',
  'groups',
  'knockout',
  'participants',
  'registrations',
  'community',
  'settings',
  'system',
  'feedback',
]);

export function sanitizeAiConfigPatch(raw: unknown): AiConfigPatch | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const patch: AiConfigPatch = {};

  if (typeof obj['championshipName'] === 'string' && obj['championshipName'].trim()) {
    patch.championshipName = obj['championshipName'].trim().slice(0, 80);
  }
  if (typeof obj['edition'] === 'string' && obj['edition'].trim()) {
    patch.edition = obj['edition'].trim().slice(0, 32);
  }
  if (
    typeof obj['minWatchSecondsBeforeVote'] === 'number' &&
    Number.isFinite(obj['minWatchSecondsBeforeVote'])
  ) {
    patch.minWatchSecondsBeforeVote = Math.max(
      0,
      Math.min(120, Math.round(obj['minWatchSecondsBeforeVote'])),
    );
  }
  if (typeof obj['liveChatOpen'] === 'boolean') {
    patch.liveChatOpen = obj['liveChatOpen'];
  }
  if (typeof obj['liveChatLocked'] === 'boolean') {
    patch.liveChatLocked = obj['liveChatLocked'];
  }
  if (
    typeof obj['liveChatSlowModeSeconds'] === 'number' &&
    Number.isFinite(obj['liveChatSlowModeSeconds'])
  ) {
    patch.liveChatSlowModeSeconds = Math.max(
      0,
      Math.min(120, Math.round(obj['liveChatSlowModeSeconds'])),
    );
  }
  if (typeof obj['maintenanceMode'] === 'boolean') {
    patch.maintenanceMode = obj['maintenanceMode'];
  }
  if (typeof obj['maintenanceMessage'] === 'string') {
    patch.maintenanceMessage = obj['maintenanceMessage'].trim().slice(0, 220);
  }
  if (typeof obj['countdownLabel'] === 'string' && obj['countdownLabel'].trim()) {
    patch.countdownLabel = obj['countdownLabel'].trim().slice(0, 120);
  }
  if (typeof obj['registrationOpen'] === 'boolean') {
    patch.registrationOpen = obj['registrationOpen'];
  }
  if (typeof obj['showPartnersCorner'] === 'boolean') {
    patch.showPartnersCorner = obj['showPartnersCorner'];
  }
  if (typeof obj['customFooterNote'] === 'string') {
    patch.customFooterNote = obj['customFooterNote'].trim().slice(0, 160);
  }

  return Object.keys(patch).length > 0 ? patch : undefined;
}

export function sanitizeAiAnnouncement(raw: unknown): AiSuggestedAnnouncement | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj['title'] === 'string' ? obj['title'].trim().slice(0, 90) : '';
  const message = typeof obj['message'] === 'string' ? obj['message'].trim().slice(0, 420) : '';
  if (!title || !message) return undefined;
  const badge =
    typeof obj['badge'] === 'string' && obj['badge'].trim()
      ? obj['badge'].trim().slice(0, 24)
      : 'Aviso Oficial';
  const ctaLabel =
    typeof obj['ctaLabel'] === 'string' && obj['ctaLabel'].trim()
      ? obj['ctaLabel'].trim().slice(0, 32)
      : 'Ver Mata-Mata';
  const rawRoute = typeof obj['ctaRoute'] === 'string' ? obj['ctaRoute'].trim() : '/chaveamento';
  const ctaRoute = rawRoute.startsWith('/') ? rawRoute.slice(0, 80) : '/chaveamento';
  return {
    badge,
    title,
    message,
    ctaLabel,
    ctaRoute,
    pinned: Boolean(obj['pinned']),
  };
}

export function sanitizeAiFollowUps(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .map((item) => (typeof item === 'string' ? item.trim().slice(0, 72) : ''))
    .filter((item) => item.length >= 4)
    .slice(0, 3);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function sanitizeAiHistory(raw: unknown): AiConversationTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is { role: unknown; text: unknown } =>
        Boolean(item) && typeof item === 'object',
    )
    .map((item) => ({
      role: item.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      text: typeof item.text === 'string' ? item.text.trim().slice(0, 500) : '',
    }))
    .filter((turn) => turn.text.length > 0)
    .slice(-8);
}

export async function moderateChatMessageWithAi(params: {
  channelName: string;
  message: string;
}): Promise<AiModerationVerdict> {
  // Always check explicit Portuguese profanity/harassment/scam first (< 1ms)
  const localVerdict = detectExplicitViolation(params.message);
  if (localVerdict) {
    return localVerdict;
  }

  const ai = createGeminiClient(MODERATION_TIMEOUT_MS);
  const prompt = `Autor: "${params.channelName.slice(0, 48)}"
Mensagem: "${params.message.slice(0, 280)}"
Marque "hold" se houver:
- ofensas, humilhação, assédio, ataques pessoais ou bullying mesmo disfarçados/irônicos;
- discurso de ódio, preconceito, ameaças ou incentivo a violência/autolesão;
- conteúdo sexual, gore ou golpes/links suspeitos/fraude de votos/spam.
Torcida saudável, elogios, críticas construtivas e gírias leves ("brabo", "amassou", "edit insana", "kk", "salve") = "allow".`;

  const interaction = await withDeadline(
    ai.interactions.create({
      model: GEMINI_FAST_MODEL,
      store: false,
      system_instruction:
        'Moderador rigoroso e justo do chat brasileiro de edits CAMP JP (@JPEdits00). Responda APENAS o JSON do schema com motivo curto em pt-BR.',
      input: prompt,
      generation_config: {
        thinking_level: 'minimal',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['allow', 'hold'] },
            risk: { type: 'string', enum: ['low', 'medium', 'high'] },
            category: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['action', 'risk', 'category', 'reason'],
        },
      },
    }),
    MODERATION_TIMEOUT_MS,
    'Tempo limite atingido na moderação rápida do chat.',
  );

  const parsed = safeParseJsonObject(interaction.output_text) as Partial<AiModerationVerdict>;
  const action = parsed.action === 'hold' ? 'hold' : 'allow';
  const risk =
    parsed.risk === 'high' || parsed.risk === 'medium' || parsed.risk === 'low'
      ? parsed.risk
      : action === 'hold'
        ? 'medium'
        : 'low';
  return {
    action,
    risk,
    category:
      typeof parsed.category === 'string' && parsed.category.trim()
        ? parsed.category.trim().slice(0, 40)
        : action === 'hold'
          ? 'revisao'
          : 'seguro',
    reason:
      typeof parsed.reason === 'string' && parsed.reason.trim()
        ? parsed.reason.trim().slice(0, 200)
        : action === 'hold'
          ? 'Mensagem marcada para revisão do organizador.'
          : 'Conteúdo apropriado.',
  };
}

export async function runAdminAiAssistant(params: {
  prompt: string;
  contextSummary: string;
  history?: AiConversationTurn[];
  mode?: 'fast' | 'deep';
}): Promise<AiAssistResponse> {
  const mode: 'fast' | 'deep' = params.mode === 'deep' ? 'deep' : 'fast';
  const timeoutMs = mode === 'deep' ? ASSISTANT_DEEP_TIMEOUT_MS : ASSISTANT_FAST_TIMEOUT_MS;
  const startedAt = Date.now();
  const ai = createGeminiClient(timeoutMs);

  const historyBlock =
    params.history && params.history.length > 0
      ? `\n\nMemória recente da conversa:\n${params.history
          .map((t) => `${t.role === 'user' ? 'JP' : 'Kroma'}: ${t.text}`)
          .join('\n')}`
      : '';

  const modelInput = `Snapshot ao vivo do CAMP JP:\n${params.contextSummary.slice(0, 14000)}${historyBlock}\n\nPedido atual de JP:\n${params.prompt.slice(0, 1800)}`;

  const systemInstruction = `Você é **Kroma**, a diretora estratégica e inteligência artificial oficial do painel admin do CAMP JP (@JPEdits00).
Você enxerga o campeonato inteiro em tempo real: grupos com votos e %, confrontos do mata-mata, duelos acirrados, participantes sem vídeo, inscrições pendentes, pré-inscrições, avisos ativos, chat recente, punições, fila de retenção e feedbacks.

Capacidades superpoderosas:
- Responda como uma produtora sênior de campeonatos de edits: clara, esperta, estratégica, zero enrolação.
- Entregue sempre **análise prática**: quem lidera com quantos %, quais duelos estão acirrados, o que precisa da atenção de JP agora, ideias de pauta/gancho para live e comunidade.
- Quando JP pedir texto para YouTube/comunidade/live/anúncio, entregue pronto para copiar e publicar com energia natural do @JPEdits00.
- Lembre-se sempre de que no site público **exibimos apenas porcentagem (%)** para proteger o ânimo dos participantes — aqui no painel admin você pode mostrar tanto % quanto números exatos para auditoria de JP.

Formatação obrigatória:
- Português do Brasil natural.
- Use "### " para títulos curtos de seção.
- Use "• " para listas, placares e planos de ação.
- Use **negrito** em nomes, %, diferenças e alertas críticos.
- Deixe uma linha em branco entre blocos.

Campos JSON:
- "reply": resposta principal super bem organizada.
- "suggestedTitle": título curto e inteligente para esta conversa (3 a 5 palavras, ex.: "Placar das Oitavas ao Vivo", "Auditoria de Vídeos Faltando", "Aviso de Abertura da Final").
- "suggestedConfigPatch": preencha só quando houver ajuste de config útil ou pedido.
- "suggestedAnnouncement": preencha quando pedirem aviso/comunicado ao vivo.
- "recommendedTab": overview, ai, voting, groups, knockout, participants, registrations, community, settings, system ou feedback.
- "followUps": 2 ou 3 perguntas inteligentes de continuação (máx. 58 chars cada).
- Nunca invente dados e nunca peça chave de API.`;

  const callPromise = ai.interactions.create({
    model: GEMINI_MODEL,
    store: false,
    system_instruction: systemInstruction,
    input: modelInput,
    generation_config: {
      thinking_level: mode === 'deep' ? 'low' : 'minimal',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          reply: { type: 'string' },
          suggestedTitle: { type: 'string' },
          recommendedTab: { type: 'string' },
          followUps: {
            type: 'array',
            items: { type: 'string' },
          },
          suggestedConfigPatch: {
            type: 'object',
            properties: {
              championshipName: { type: 'string' },
              edition: { type: 'string' },
              minWatchSecondsBeforeVote: { type: 'integer' },
              liveChatOpen: { type: 'boolean' },
              liveChatLocked: { type: 'boolean' },
              liveChatSlowModeSeconds: { type: 'integer' },
              maintenanceMode: { type: 'boolean' },
              maintenanceMessage: { type: 'string' },
              countdownLabel: { type: 'string' },
              registrationOpen: { type: 'boolean' },
              showPartnersCorner: { type: 'boolean' },
              customFooterNote: { type: 'string' },
            },
          },
          suggestedAnnouncement: {
            type: 'object',
            properties: {
              badge: { type: 'string' },
              title: { type: 'string' },
              message: { type: 'string' },
              ctaLabel: { type: 'string' },
              ctaRoute: { type: 'string' },
              pinned: { type: 'boolean' },
            },
          },
        },
        required: ['reply', 'suggestedTitle'],
      },
    },
  });

  const interaction = await withDeadline(
    callPromise,
    timeoutMs,
    'A Kroma demorou mais que o limite do servidor. Tente no modo Rápida ou reformule a pergunta.',
  );

  const raw = safeParseJsonObject(interaction.output_text);
  const recommendedRaw =
    typeof raw['recommendedTab'] === 'string' ? raw['recommendedTab'].trim() : '';
  const titleRaw =
    typeof raw['suggestedTitle'] === 'string' ? raw['suggestedTitle'].trim().slice(0, 56) : '';

  return {
    reply:
      typeof raw['reply'] === 'string' && raw['reply'].trim()
        ? raw['reply'].trim()
        : 'Pronto! Veja os detalhes abaixo.',
    suggestedTitle: titleRaw.length >= 3 ? titleRaw : undefined,
    recommendedTab: VALID_ADMIN_TABS.has(recommendedRaw) ? recommendedRaw : undefined,
    suggestedConfigPatch: sanitizeAiConfigPatch(raw['suggestedConfigPatch']),
    suggestedAnnouncement: sanitizeAiAnnouncement(raw['suggestedAnnouncement']),
    followUps: sanitizeAiFollowUps(raw['followUps']),
    elapsedMs: Date.now() - startedAt,
    mode,
  };
}
