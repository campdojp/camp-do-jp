import { GoogleGenAI } from '@google/genai';
import type {
  AiAssistResponse,
  AiConfigPatch,
  AiModerationVerdict,
  AiSuggestedAnnouncement,
} from '../types/championship.js';

export const GEMINI_MODEL = 'gemini-helium';

export function isGeminiConfigured(): boolean {
  return Boolean(process.env['GEMINI_API_KEY']?.trim());
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY não configurada no servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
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
  if (typeof obj['minWatchSecondsBeforeVote'] === 'number' && Number.isFinite(obj['minWatchSecondsBeforeVote'])) {
    patch.minWatchSecondsBeforeVote = Math.max(0, Math.min(120, Math.round(obj['minWatchSecondsBeforeVote'])));
  }
  if (typeof obj['liveChatOpen'] === 'boolean') {
    patch.liveChatOpen = obj['liveChatOpen'];
  }
  if (typeof obj['liveChatLocked'] === 'boolean') {
    patch.liveChatLocked = obj['liveChatLocked'];
  }
  if (typeof obj['liveChatSlowModeSeconds'] === 'number' && Number.isFinite(obj['liveChatSlowModeSeconds'])) {
    patch.liveChatSlowModeSeconds = Math.max(0, Math.min(120, Math.round(obj['liveChatSlowModeSeconds'])));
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
  const badge = typeof obj['badge'] === 'string' && obj['badge'].trim()
    ? obj['badge'].trim().slice(0, 24)
    : 'Aviso Oficial';
  const ctaLabel = typeof obj['ctaLabel'] === 'string' && obj['ctaLabel'].trim()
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

export async function moderateChatMessageWithAi(params: {
  channelName: string;
  message: string;
}): Promise<AiModerationVerdict> {
  const ai = createGeminiClient();
  const prompt = `Analise esta mensagem do chat ao vivo do campeonato de edits no YouTube "CAMP JP" (@JPEdits00).
Autor/Canal: "${params.channelName.slice(0, 48)}"
Mensagem: "${params.message.slice(0, 280)}"

Classifique como "hold" (reter para avaliação do organizador) APENAS se houver:
- ofensas graves, discurso de ódio, racismo, homofobia, assédio ou ameaças;
- conteúdo sexual explícito, gore ou incentivo a violência/autolesão;
- golpes, links suspeitos, phishing, divulgação spam abusiva ou fraude de votos;
- palavrões pesados direcionados a outros participantes/canais.

Torcida saudável, elogios, críticas respeitosas sobre edits, risadas, gírias leves de internet/YouTube (ex.: "brabo", "amassou", "edit insana", "kk") DEVEM ser "allow".`;

  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL,
    store: false,
    system_instruction:
      'Você é um moderador rápido e justo de chat brasileiro de campeonato de edição de vídeos (YouTube). Responda sempre em JSON válido no schema solicitado, com motivo curto e objetivo em português do Brasil.',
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
  });

  const text = interaction.output_text || '';
  const parsed = JSON.parse(text) as Partial<AiModerationVerdict>;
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
    category: typeof parsed.category === 'string' && parsed.category.trim()
      ? parsed.category.trim().slice(0, 40)
      : action === 'hold'
        ? 'revisao'
        : 'seguro',
    reason: typeof parsed.reason === 'string' && parsed.reason.trim()
      ? parsed.reason.trim().slice(0, 200)
      : action === 'hold'
        ? 'Mensagem marcada para revisão do organizador.'
        : 'Conteúdo apropriado.',
  };
}

export async function runAdminAiAssistant(params: {
  prompt: string;
  contextSummary: string;
}): Promise<AiAssistResponse> {
  const ai = createGeminiClient();
  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL,
    store: false,
    system_instruction: `Você é **Kroma**, a inteligência artificial oficial e copiloto do painel administrativo do CAMP JP (campeonato de edits no YouTube do @JPEdits00).
Você tem acesso de leitura completo ao campeonato em tempo real: configurações, grupos com ranking e votos por participante, confrontos do mata-mata (com placar, diferença, status e horários), todos os participantes (e se estão com vídeo), inscrições, pré-inscrições, avisos ativos, mensagens recentes do chat público, cargos, punições ativas, fila de retenção e feedbacks recentes.

Regras de organização das respostas (OBRIGATÓRIO):
- Responda em português do Brasil, tom inteligente, parceiro e direto (sem enrolação).
- Organize SEMPRE a resposta para ser fácil e gostosa de ler:
  • Use títulos curtos com "### " quando houver mais de um assunto.
  • Use listas com "• " para separar duelos, grupos, pendências ou passos.
  • Destaque nomes, números e status importantes com **negrito**.
  • Deixe uma linha em branco entre blocos.
- Cite sempre números e nomes REAIS do snapshot. Se algo não existir no snapshot, diga claramente.
- Você pode propor ajustes seguros em "suggestedConfigPatch" (só os campos necessários), redigir avisos prontos em "suggestedAnnouncement" e apontar a aba ideal em "recommendedTab" (overview, ai, voting, groups, knockout, participants, registrations, community, settings, system, feedback).
- Nunca peça chaves de API e nunca invente dados.`,
    input: `Snapshot completo ao vivo do CAMP JP:\n${params.contextSummary.slice(0, 22000)}\n\nMensagem do organizador:\n${params.prompt.slice(0, 1500)}`,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          reply: { type: 'string' },
          recommendedTab: { type: 'string' },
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

  const raw = JSON.parse(interaction.output_text || '{}') as Record<string, unknown>;
  const recommendedRaw = typeof raw['recommendedTab'] === 'string' ? raw['recommendedTab'].trim() : '';
  return {
    reply: typeof raw['reply'] === 'string' && raw['reply'].trim()
      ? raw['reply'].trim()
      : 'Pronto! Veja a sugestão abaixo.',
    recommendedTab: VALID_ADMIN_TABS.has(recommendedRaw) ? recommendedRaw : undefined,
    suggestedConfigPatch: sanitizeAiConfigPatch(raw['suggestedConfigPatch']),
    suggestedAnnouncement: sanitizeAiAnnouncement(raw['suggestedAnnouncement']),
  };
}
