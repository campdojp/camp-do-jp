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

const MODERATION_TIMEOUT_MS = 4000;
const ASSISTANT_FAST_TIMEOUT_MS = 18000;
const ASSISTANT_DEEP_TIMEOUT_MS = 22000;

export class GeminiTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeminiTimeoutError';
  }
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env['GEMINI_API_KEY']?.trim());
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
    .slice(-6);
}

export async function moderateChatMessageWithAi(params: {
  channelName: string;
  message: string;
}): Promise<AiModerationVerdict> {
  const ai = createGeminiClient(MODERATION_TIMEOUT_MS);
  const prompt = `Autor: "${params.channelName.slice(0, 48)}"
Mensagem: "${params.message.slice(0, 280)}"
Marque "hold" APENAS se houver: ódio/racismo/homofobia/assédio/ameaça, sexo explícito/gore/violência, golpes/phishing/spam abusivo/fraude de voto, ou xingamento pesado contra outro participante.
Torcida, risadas, gírias leves ("brabo", "amassou", "edit insana", "kk", "salve") e opiniões respeitosas = "allow".`;

  const interaction = await withDeadline(
    ai.interactions.create({
      model: GEMINI_FAST_MODEL,
      store: false,
      system_instruction:
        'Moderador ultrarrápido do chat brasileiro de edits CAMP JP (@JPEdits00). Responda APENAS o JSON do schema com motivo curto em pt-BR.',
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

  const modelInput = `Snapshot ao vivo do CAMP JP:\n${params.contextSummary.slice(0, 12000)}${historyBlock}\n\nPedido atual de JP:\n${params.prompt.slice(0, 1500)}`;

  const systemInstruction = `Você é **Kroma**, a inteligência artificial oficial do painel admin do CAMP JP (@JPEdits00).
Você lê o campeonato inteiro em tempo real (grupos, votos, %, duelos do mata-mata, pendências, inscrições, avisos, chat, punições e feedbacks).

Como responder (OBRIGATÓRIO):
- Português do Brasil, inteligente, ágil e parceira — vá direto ao ponto, sem enrolar.
- Organize sempre com:
  • Títulos curtos "### " quando houver mais de um bloco
  • Itens com "• " para listas, placares e pendências
  • **Negrito** em nomes, placares, diferenças e alertas
  • Uma linha em branco entre seções
- Use SOMENTE números e nomes reais do snapshot. Se algo não estiver lá, avise.
- Aponte insights úteis pro organizador (ex.: duelos apertados, participantes sem vídeo, mensagens retidas, feedbacks urgentes, sugestões práticas para live).
- Quando fizer sentido, preencha:
  • "suggestedConfigPatch": apenas os campos realmente pedidos ou recomendados
  • "suggestedAnnouncement": pronto para publicar se pedirem aviso/anúncio
  • "recommendedTab": overview, ai, voting, groups, knockout, participants, registrations, community, settings, system ou feedback
  • "followUps": 2 ou 3 próximas perguntas curtas e inteligentes (máx. 60 chars cada) baseadas na resposta.
- Nunca peça chave de API e nunca invente dados.`;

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
        required: ['reply'],
      },
    },
  });

  const interaction = await withDeadline(
    callPromise,
    timeoutMs,
    'A Kroma demorou mais que o normal para responder. Tente no modo Rápida ou envie uma pergunta mais direta.',
  );

  const raw = safeParseJsonObject(interaction.output_text);
  const recommendedRaw =
    typeof raw['recommendedTab'] === 'string' ? raw['recommendedTab'].trim() : '';

  return {
    reply:
      typeof raw['reply'] === 'string' && raw['reply'].trim()
        ? raw['reply'].trim()
        : 'Pronto! Veja os detalhes abaixo.',
    recommendedTab: VALID_ADMIN_TABS.has(recommendedRaw) ? recommendedRaw : undefined,
    suggestedConfigPatch: sanitizeAiConfigPatch(raw['suggestedConfigPatch']),
    suggestedAnnouncement: sanitizeAiAnnouncement(raw['suggestedAnnouncement']),
    followUps: sanitizeAiFollowUps(raw['followUps']),
    elapsedMs: Date.now() - startedAt,
    mode,
  };
}
