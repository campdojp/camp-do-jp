import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Loader2,
  Megaphone,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  askAdminAiAssistant,
  fetchAdminAiQueue,
  fetchAdminAiStatus,
  resolveAdminAiQueue,
} from '../../services/adminApiClient';
import { createLiveAnnouncement } from '../../services/communityService';
import type {
  AiAssistResponse,
  AiConfigPatch,
  AiSuggestedAnnouncement,
  ChampionshipConfig,
  ChatModerationQueueItem,
} from '../../types/championship';
import type { AdminActionRunner, AdminNavigateFn } from './adminUtils';

interface AdminAiAssistantTabProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  busyAction: string | null;
  runAction: AdminActionRunner;
  onNavigate: AdminNavigateFn;
  onPendingCountChange?: (count: number) => void;
}

interface ChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  response?: AiAssistResponse;
  appliedPatch?: boolean;
  publishedAnn?: boolean;
  isError?: boolean;
}

const STARTER_PROMPTS = [
  'Coloque o chat em modo lento de 10 segundos para evitar spam.',
  'Crie um aviso animado dizendo que as votações do Mata-Mata abriram!',
  'Aumente o tempo mínimo para assistir antes de votar para 20 segundos.',
  'Me dê um resumo rápido do que preciso ajustar agora no painel.',
];

const PATCH_LABELS: Record<keyof AiConfigPatch, string> = {
  championshipName: 'Nome do campeonato',
  edition: 'Edição',
  minWatchSecondsBeforeVote: 'Espera antes de votar (s)',
  liveChatOpen: 'Chat aberto',
  liveChatLocked: 'Chat somente leitura',
  liveChatSlowModeSeconds: 'Modo lento (s)',
  maintenanceMode: 'Modo manutenção',
  maintenanceMessage: 'Aviso de manutenção',
  countdownLabel: 'Texto do cronômetro',
  registrationOpen: 'Inscrições abertas',
  showPartnersCorner: 'Mostrar parceiros',
  customFooterNote: 'Nota do rodapé',
};

function formatPatchValue(val: unknown): string {
  if (typeof val === 'boolean') return val ? 'Ativado' : 'Desativado';
  return String(val);
}

export function AdminAiAssistantTab({
  setConfigDraft,
  busyAction,
  runAction,
  onNavigate,
  onPendingCountChange,
}: AdminAiAssistantTabProps) {
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [aiModel, setAiModel] = useState('gemini-helium');
  const [queueItems, setQueueItems] = useState<ChatModerationQueueItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [queueFilter, setQueueFilter] = useState<'pending' | 'all'>('pending');
  const [loadingQueue, setLoadingQueue] = useState(false);

  const [promptInput, setPromptInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [messages, setMessages] = useState<ChatEntry[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Sou o assistente IA do CAMP JP. Posso sugerir ajustes de configuração com aplicação em 1 clique, escrever avisos ao vivo e te ajudar a moderar o chat.',
    },
  ]);

  const loadAiData = useCallback(async () => {
    setLoadingQueue(true);
    try {
      const [status, queue] = await Promise.all([fetchAdminAiStatus(), fetchAdminAiQueue()]);
      setAiConfigured(status.configured);
      setAiModel(status.model);
      setQueueItems(queue.items);
      setPendingCount(queue.pendingCount);
      onPendingCountChange?.(queue.pendingCount);
    } catch {
      setAiConfigured(false);
    } finally {
      setLoadingQueue(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    void loadAiData();
  }, [loadAiData]);

  const handleAsk = async (rawText?: string) => {
    const prompt = (rawText ?? promptInput).trim();
    if (!prompt || asking) return;
    setPromptInput('');
    const userMsg: ChatEntry = { id: `u_${Date.now()}`, role: 'user', text: prompt };
    setMessages((prev) => [...prev, userMsg]);
    setAsking(true);
    try {
      const res = await askAdminAiAssistant(prompt);
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          response: res,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Não foi possível consultar a IA agora.',
          isError: true,
        },
      ]);
    } finally {
      setAsking(false);
    }
  };

  const handleApplyPatch = async (entryId: string, patch: AiConfigPatch) => {
    await runAction(
      `ai-patch-${entryId}`,
      async () => {
        setConfigDraft((prev) => ({
          ...prev,
          ...patch,
          updatedAt: new Date().toISOString(),
        }));
      },
      'Ajuste sugerido pela IA aplicado ao rascunho (salvamento automático ativo)!',
    );
    setMessages((prev) => prev.map((m) => (m.id === entryId ? { ...m, appliedPatch: true } : m)));
  };

  const handlePublishAnnouncement = async (entryId: string, ann: AiSuggestedAnnouncement) => {
    const ok = await runAction(
      `ai-ann-${entryId}`,
      async () => {
        await createLiveAnnouncement({
          badge: ann.badge,
          title: ann.title,
          message: ann.message,
          ctaLabel: ann.ctaLabel,
          ctaRoute: ann.ctaRoute,
          pinned: Boolean(ann.pinned),
          authorName: 'JP Edits (@JPEdits00)',
        });
      },
      'Aviso criado pela IA publicado ao vivo!',
    );
    if (ok) {
      setMessages((prev) => prev.map((m) => (m.id === entryId ? { ...m, publishedAnn: true } : m)));
    }
  };

  const handleResolveQueue = async (
    item: ChatModerationQueueItem,
    decision: 'approve' | 'reject' | 'mute',
    durationMinutes?: number,
  ) => {
    const label =
      decision === 'approve'
        ? `Mensagem de ${item.channelName} aprovada e publicada no chat!`
        : decision === 'mute'
          ? `${item.channelName} mutado (${durationMinutes ? `${durationMinutes}m` : 'permanente'}).`
          : `Mensagem de ${item.channelName} descartada.`;

    const ok = await runAction(
      `ai-q-${item.id}-${decision}`,
      async () => {
        await resolveAdminAiQueue({
          itemId: item.id,
          decision,
          durationMinutes,
          reason: item.aiReason,
        });
      },
      label,
    );
    if (ok) {
      await loadAiData();
    }
  };

  const visibleQueue =
    queueFilter === 'pending' ? queueItems.filter((i) => i.status === 'pending') : queueItems;

  return (
    <div className="space-y-6">
      {/* Top Status Card */}
      <div className="studio-panel-accent p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-amber-400/15 border border-amber-400/45 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-amber-300" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-extrabold text-white">
                Central IA &amp; Moderação
              </h2>
              <span
                className={`text-[10px] font-mono-tabular font-bold px-2 py-0.5 rounded-full border ${
                  aiConfigured
                    ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300'
                    : 'border-amber-500/45 bg-amber-500/12 text-amber-200'
                }`}
              >
                {aiConfigured === null
                  ? 'Verificando...'
                  : aiConfigured
                    ? `Online · ${aiModel}`
                    : 'Aguardando GEMINI_API_KEY no servidor'}
              </span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Mensagens suspeitas do chat são retidas automaticamente para você aprovar, descartar
              ou mutar. Use o assistente abaixo para configurar o site com linguagem natural.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loadingQueue}
          onClick={() => void loadAiData()}
          className="min-h-[42px] px-3.5 rounded-xl border border-zinc-800 bg-[#0b0b0e] hover:border-amber-400/50 text-xs font-semibold text-zinc-200 inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingQueue ? 'animate-spin' : ''}`} />
          <span>Atualizar fila</span>
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Held Chat Moderation Queue */}
        <section className="xl:col-span-6 studio-panel rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 py-3.5 border-b border-zinc-800/80 bg-[#0d0d12] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Fila de Retenção IA</span>
              {pendingCount > 0 && (
                <span className="font-mono-tabular text-[10px] px-1.5 py-0.5 rounded-full bg-amber-400 text-zinc-950 font-extrabold">
                  {pendingCount}
                </span>
              )}
            </div>
            <div className="inline-flex items-center p-0.5 rounded-lg border border-zinc-800 bg-[#08080a] text-[11px]">
              <button
                type="button"
                onClick={() => setQueueFilter('pending')}
                className={`min-h-[28px] px-2.5 rounded-md font-semibold transition-colors ${
                  queueFilter === 'pending'
                    ? 'bg-amber-400 text-zinc-950'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Pendentes ({pendingCount})
              </button>
              <button
                type="button"
                onClick={() => setQueueFilter('all')}
                className={`min-h-[28px] px-2.5 rounded-md font-semibold transition-colors ${
                  queueFilter === 'all'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Histórico ({queueItems.length})
              </button>
            </div>
          </div>

          <div className="divide-y divide-zinc-800/75 max-h-[520px] overflow-y-auto">
            {visibleQueue.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <CheckCircle2 className="w-7 h-7 text-emerald-400/70 mx-auto" />
                <p className="text-sm font-semibold text-zinc-200">
                  {queueFilter === 'pending'
                    ? 'Nenhuma mensagem retida agora!'
                    : 'Histórico de retenção vazio.'}
                </p>
                <p className="text-xs text-zinc-500">
                  Quando a IA detectar ofensa, golpe ou spam no chat, ela aparece aqui antes de ir
                  ao ar.
                </p>
              </div>
            ) : (
              visibleQueue.map((item) => {
                const riskClass =
                  item.aiRisk === 'high'
                    ? 'border-red-500/50 bg-red-500/12 text-red-200'
                    : item.aiRisk === 'medium'
                      ? 'border-amber-400/50 bg-amber-400/12 text-amber-200'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-300';
                const statusLabel =
                  item.status === 'approved'
                    ? 'Aprovada'
                    : item.status === 'muted'
                      ? 'Mutado'
                      : item.status === 'rejected'
                        ? 'Descartada'
                        : 'Pendente';
                return (
                  <article key={item.id} className="p-4 space-y-3 bg-[#0a0a0f]">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-bold text-white">{item.channelName}</span>
                        <span className="text-zinc-500 mx-1.5">·</span>
                        <span className="font-mono-tabular text-[11px] text-zinc-400">
                          {item.aiCategory}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] font-mono-tabular font-bold px-2 py-0.5 rounded-full border uppercase ${riskClass}`}
                      >
                        Risco {item.aiRisk === 'high' ? 'alto' : item.aiRisk === 'low' ? 'baixo' : 'médio'}
                      </span>
                    </div>

                    <p className="text-sm text-zinc-100 bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 leading-relaxed break-words">
                      &ldquo;{item.message}&rdquo;
                    </p>

                    <p className="text-[11px] text-amber-200/90 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>IA: {item.aiReason}</span>
                    </p>

                    {item.status === 'pending' ? (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleResolveQueue(item, 'approve')}
                          className="min-h-[38px] px-3 rounded-xl bg-emerald-500/18 hover:bg-emerald-500/28 border border-emerald-500/45 text-emerald-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Aprovar</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleResolveQueue(item, 'reject')}
                          className="min-h-[38px] px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Descartar</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleResolveQueue(item, 'mute', 60)}
                          className="min-h-[38px] px-3 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/45 text-red-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <VolumeX className="w-3.5 h-3.5" />
                          <span>Mutar 1h</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleResolveQueue(item, 'mute')}
                          className="min-h-[38px] px-3 rounded-xl bg-red-950/60 hover:bg-red-900/50 border border-red-800 text-red-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <span>Perm.</span>
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] font-mono-tabular text-zinc-500">
                        {statusLabel} por {item.reviewedBy || 'admin'}
                      </p>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* Admin Configuration Assistant */}
        <section className="xl:col-span-6 studio-panel rounded-2xl overflow-hidden flex flex-col max-h-[600px]">
          <div className="px-4 py-3.5 border-b border-zinc-800/80 bg-[#0d0d12] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Bot className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Assistente de Configuração IA</span>
            </div>
            <span className="text-[10px] font-mono-tabular text-zinc-400">
              Aplica só quando você confirmar
            </span>
          </div>

          <div className="flex-1 min-h-[260px] overflow-y-auto p-4 space-y-3 bg-[#09090d]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed space-y-2.5 ${
                    msg.role === 'user'
                      ? 'bg-amber-400 text-zinc-950 font-semibold'
                      : msg.isError
                        ? 'bg-red-950/50 border border-red-800/60 text-red-100'
                        : 'bg-zinc-900/95 border border-zinc-800 text-zinc-100'
                  }`}
                >
                  <p className="whitespace-pre-line">{msg.text}</p>

                  {msg.response?.suggestedConfigPatch && (
                    <div className="rounded-xl border border-amber-400/40 bg-zinc-950/90 p-3 space-y-2">
                      <p className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5" />
                        <span>Ajuste sugerido</span>
                      </p>
                      <div className="space-y-1 text-[11px]">
                        {Object.entries(msg.response.suggestedConfigPatch).map(([k, v]) => (
                          <div key={k} className="flex items-center justify-between gap-2">
                            <span className="text-zinc-400">
                              {PATCH_LABELS[k as keyof AiConfigPatch] || k}
                            </span>
                            <span className="font-mono-tabular text-white font-semibold">
                              {formatPatchValue(v)}
                            </span>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(msg.appliedPatch) || Boolean(busyAction)}
                        onClick={() =>
                          void handleApplyPatch(msg.id, msg.response!.suggestedConfigPatch!)
                        }
                        className="w-full min-h-[36px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-600/30 disabled:text-emerald-200 text-zinc-950 text-xs font-extrabold transition-colors"
                      >
                        {msg.appliedPatch ? 'Ajuste aplicado!' : 'Aplicar configuração'}
                      </button>
                    </div>
                  )}

                  {msg.response?.suggestedAnnouncement && (
                    <div className="rounded-xl border border-amber-400/40 bg-zinc-950/90 p-3 space-y-2">
                      <p className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
                        <Megaphone className="w-3.5 h-3.5" />
                        <span>Rascunho de aviso ao vivo</span>
                      </p>
                      <div className="space-y-1 text-[11px]">
                        <p className="font-bold text-white">
                          [{msg.response.suggestedAnnouncement.badge}]{' '}
                          {msg.response.suggestedAnnouncement.title}
                        </p>
                        <p className="text-zinc-300">{msg.response.suggestedAnnouncement.message}</p>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(msg.publishedAnn) || Boolean(busyAction)}
                        onClick={() =>
                          void handlePublishAnnouncement(
                            msg.id,
                            msg.response!.suggestedAnnouncement!,
                          )
                        }
                        className="w-full min-h-[36px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-600/30 disabled:text-emerald-200 text-zinc-950 text-xs font-extrabold transition-colors"
                      >
                        {msg.publishedAnn ? 'Publicado ao vivo!' : 'Publicar aviso agora'}
                      </button>
                    </div>
                  )}

                  {msg.response?.recommendedTab && (
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate(
                          msg.response!.recommendedTab === 'knockout'
                            ? 'bracket'
                            : msg.response!.recommendedTab === 'feedback'
                              ? 'community'
                              : (msg.response!.recommendedTab as Parameters<AdminNavigateFn>[0]),
                          msg.response!.recommendedTab === 'feedback' ? 'feedback' : undefined,
                        )
                      }
                      className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-2"
                    >
                      Abrir aba recomendada →
                    </button>
                  )}
                </div>
              </div>
            ))}
            {asking && (
              <div className="flex justify-start">
                <div className="rounded-2xl bg-zinc-900 border border-zinc-800 px-3.5 py-2.5 text-xs text-zinc-300 inline-flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin" />
                  <span>Pensando...</span>
                </div>
              </div>
            )}
          </div>

          {/* Starter quick chips */}
          <div className="px-3 py-2 border-t border-zinc-800/80 bg-[#0b0b10] flex gap-1.5 overflow-x-auto">
            {STARTER_PROMPTS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={asking}
                onClick={() => void handleAsk(chip)}
                className="shrink-0 min-h-[30px] px-2.5 rounded-full border border-zinc-800 bg-zinc-950 hover:border-amber-400/50 text-[11px] text-zinc-300 hover:text-white transition-colors whitespace-nowrap"
              >
                {chip.length > 34 ? `${chip.slice(0, 34)}…` : chip}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk();
            }}
            className="p-3 border-t border-zinc-800/80 bg-[#0d0d12] flex items-center gap-2"
          >
            <input
              type="text"
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              placeholder="Ex: ativa modo lento 10s e faz um aviso da semifinal..."
              className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-zinc-800 bg-zinc-950 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={asking || !promptInput.trim()}
              aria-label="Enviar pedido para IA"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 inline-flex items-center justify-center transition-colors shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
