import {
  AlertTriangle,
  ArrowUpRight,
  Brain,
  CheckCircle2,
  Clock,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  adminAction,
  clearKromaErrors,
  fetchKromaHqSnapshot,
  pingKroma,
} from '../../services/adminApiClient';
import type {
  ChampionshipConfig,
  KromaHqSnapshot,
  KromaMemoryItem,
  KromaPermissions,
} from '../../types/championship';
import { useKroma } from './KromaContext';
import { KromaMark } from './KromaMark';
import type { AdminActionRunner, AdminNavigateFn } from './adminUtils';

interface KromaHqViewProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  busyAction: string | null;
  runAction: AdminActionRunner;
  onNavigate: AdminNavigateFn;
}

const DEFAULT_PERMS: KromaPermissions = {
  readLiveVotes: true,
  suggestConfigPatches: true,
  draftAnnouncements: true,
  createThemes: true,
  autoModerateChat: true,
  editRegulations: true,
};

const PERMISSION_ITEMS: Array<{
  key: keyof KromaPermissions;
  title: string;
  desc: string;
}> = [
  {
    key: 'readLiveVotes',
    title: 'Ler placares e votos em tempo real',
    desc: 'Permite analisar resultados de grupos, mata-mata e duelos acirrados.',
  },
  {
    key: 'suggestConfigPatches',
    title: 'Sugerir ajustes de configuração',
    desc: 'Exibe cartões de confirmação para chat, manutenção, espera de voto e mais.',
  },
  {
    key: 'draftAnnouncements',
    title: 'Redigir avisos ao vivo',
    desc: 'Autoriza rascunhos de comunicados oficiais prontos para publicação.',
  },
  {
    key: 'createThemes',
    title: 'Criar paletas de temas customizados',
    desc: 'Libera o gerador de temas e atmosferas visuais na conversa.',
  },
  {
    key: 'autoModerateChat',
    title: 'Moderar o chat automaticamente',
    desc: 'Mantém a revisão da Kroma sobre mensagens suspeitas junto ao filtro local.',
  },
  {
    key: 'editRegulations',
    title: 'Auxiliar no regulamento oficial',
    desc: 'Permite revisar e propor textos claros para as regras do campeonato.',
  },
];

const MEMORY_CATEGORY_LABELS: Record<KromaMemoryItem['category'], string> = {
  preferencia: 'Preferência',
  regra: 'Regra',
  live: 'Live',
  estilo: 'Estilo',
  geral: 'Geral',
};

const ACTION_TYPE_LABELS: Record<string, string> = {
  pergunta: 'Conversa',
  moderacao: 'Moderação',
  tema: 'Tema',
  memoria: 'Memória',
  config: 'Configuração',
  anuncio: 'Anúncio',
  ping: 'Diagnóstico',
};

function formatShortTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusMeta(status?: KromaHqSnapshot['status']): { label: string; color: string } {
  switch (status) {
    case 'online':
      return { label: 'Operando normalmente', color: 'text-emerald-400' };
    case 'degraded':
      return { label: 'Instabilidade recente', color: 'text-amber-300' };
    case 'quota_limited':
      return { label: 'Limite de uso atingido', color: 'text-red-300' };
    case 'unconfigured':
      return { label: 'Chave da IA ausente', color: 'text-zinc-400' };
    default:
      return { label: 'Carregando', color: 'text-zinc-400' };
  }
}

export function KromaHqView({
  configDraft,
  setConfigDraft,
  busyAction,
  runAction,
  onNavigate,
}: KromaHqViewProps) {
  const { loadAiData } = useKroma();
  const [snapshot, setSnapshot] = useState<KromaHqSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [pingResult, setPingResult] = useState<{
    ok: boolean;
    model: string;
    elapsedMs: number;
    message: string;
  } | null>(null);
  const [pinging, setPinging] = useState(false);

  const [memoryText, setMemoryText] = useState('');
  const [memoryCategory, setMemoryCategory] =
    useState<KromaMemoryItem['category']>('preferencia');

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchKromaHqSnapshot();
      setSnapshot(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível carregar o Kroma HQ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const handlePing = async () => {
    setPinging(true);
    setPingResult(null);
    try {
      const res = await pingKroma();
      setPingResult(res);
      await Promise.all([loadSnapshot(), loadAiData()]);
    } catch (err) {
      setPingResult({
        ok: false,
        model: snapshot?.primaryModel || 'gemini-helium',
        elapsedMs: 0,
        message: err instanceof Error ? err.message : 'Falha ao testar conexão com a Kroma.',
      });
    } finally {
      setPinging(false);
    }
  };

  const handleClearErrors = async () => {
    await runAction(
      'kroma-clear-errors',
      async () => {
        await clearKromaErrors();
        await loadSnapshot();
      },
      'Log de erros limpo.',
    );
  };

  const currentMemories: KromaMemoryItem[] =
    configDraft.kromaMemories || snapshot?.memories || [];

  const currentPerms: KromaPermissions = {
    ...DEFAULT_PERMS,
    ...(snapshot?.permissions || {}),
    ...(configDraft.kromaPermissions || {}),
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = memoryText.trim().slice(0, 240);
    if (!clean) return;
    const item: KromaMemoryItem = {
      id: `mem_${Date.now()}`,
      text: clean,
      category: memoryCategory,
      createdAt: new Date().toISOString(),
    };
    const nextMemories = [item, ...currentMemories].slice(0, 60);
    const ok = await runAction(
      'kroma-add-memory',
      async () => {
        await adminAction('save-config', { config: { kromaMemories: nextMemories } });
        setConfigDraft((prev) => ({ ...prev, kromaMemories: nextMemories }));
        setMemoryText('');
        await loadSnapshot();
      },
      'Memória salva.',
    );
    if (!ok) return;
  };

  const handleDeleteMemory = async (id: string) => {
    const nextMemories = currentMemories.filter((m) => m.id !== id);
    await runAction(
      `kroma-del-mem-${id}`,
      async () => {
        await adminAction('save-config', { config: { kromaMemories: nextMemories } });
        setConfigDraft((prev) => ({ ...prev, kromaMemories: nextMemories }));
        await loadSnapshot();
      },
      'Memória removida.',
    );
  };

  const handleTogglePermission = async (key: keyof KromaPermissions) => {
    const nextPerms: KromaPermissions = {
      ...currentPerms,
      [key]: !currentPerms[key],
    };
    await runAction(
      `kroma-perm-${key}`,
      async () => {
        await adminAction('save-config', { config: { kromaPermissions: nextPerms } });
        setConfigDraft((prev) => ({ ...prev, kromaPermissions: nextPerms }));
        await loadSnapshot();
      },
      nextPerms[key] ? 'Permissão liberada.' : 'Permissão restrita.',
    );
  };

  const statusMeta = getStatusMeta(snapshot?.status);
  const markState =
    snapshot?.status === 'online'
      ? 'idle'
      : snapshot?.status === 'degraded'
        ? 'degraded'
        : snapshot?.status === 'quota_limited'
          ? 'quota'
          : snapshot?.status === 'unconfigured'
            ? 'unconfigured'
            : 'thinking';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8 text-zinc-100">
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-white/[0.07]">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="pt-0.5">
            <KromaMark size={32} state={markState} />
          </div>
          <div className="space-y-1 min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Kroma HQ
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400">
              <span className={statusMeta.color}>{statusMeta.label}</span>
              {snapshot && (
                <>
                  <span className="text-zinc-600 mx-1.5">·</span>
                  <span className="font-mono-tabular text-zinc-400">
                    {snapshot.primaryModel}
                  </span>
                  <span className="text-zinc-600 mx-1.5">·</span>
                  <span>Filtro local {snapshot.localFilterActive ? 'ativo' : 'inativo'}</span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handlePing()}
            disabled={pinging}
            className="min-h-[38px] px-3.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Zap className={`w-3.5 h-3.5 ${pinging ? 'animate-pulse' : ''}`} />
            <span>{pinging ? 'Testando…' : 'Testar conexão'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadSnapshot()}
            disabled={loading}
            className="min-h-[38px] px-3 rounded-lg border border-white/[0.1] hover:border-white/[0.24] text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('ai')}
            className="min-h-[38px] px-3 rounded-lg border border-white/[0.1] hover:border-amber-400/40 text-xs font-medium text-zinc-200 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>Abrir conversa</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-amber-400" />
          </button>
        </div>
      </header>

      {errorMsg && (
        <div className="rounded-xl border border-red-500/30 bg-[#140d0f] px-4 py-3 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {pingResult && (
        <div
          className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
            pingResult.ok
              ? 'border-emerald-500/30 bg-[#0d1513] text-emerald-200'
              : 'border-red-500/30 bg-[#140d0f] text-red-200'
          }`}
        >
          <span>{pingResult.message}</span>
          <span className="font-mono-tabular text-zinc-400">
            {pingResult.model}
            {pingResult.elapsedMs > 0 ? ` · ${(pingResult.elapsedMs / 1000).toFixed(1)}s` : ''}
          </span>
        </div>
      )}

      {/* Key operational figures (flat hairline ledger — no box soup) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border-y border-white/[0.07]">
        {[
          {
            label: 'Chamadas hoje',
            value: snapshot ? `${snapshot.usage.callsToday}` : '—',
            sub: snapshot ? `de ${snapshot.usage.softDailyLimit} (${snapshot.usage.quotaPctDay}%)` : '',
          },
          {
            label: 'Último minuto',
            value: snapshot ? `${snapshot.usage.callsLastMinute}` : '—',
            sub: snapshot ? `limite ${snapshot.usage.softMinuteLimit}/min` : '',
          },
          {
            label: 'Latência média',
            value: snapshot
              ? snapshot.usage.avgLatencyMs > 0
                ? `${(snapshot.usage.avgLatencyMs / 1000).toFixed(1)}s`
                : '—'
              : '—',
            sub: snapshot ? `falhas: ${snapshot.usage.failedCount}` : '',
          },
          {
            label: 'Fila de retenção',
            value: snapshot ? `${snapshot.pendingModerationCount}` : '—',
            sub: snapshot
              ? snapshot.pendingModerationCount === 0
                ? 'tudo revisado'
                : 'aguardando decisão'
              : '',
          },
        ].map((metric, i) => (
          <div
            key={metric.label}
            className={`py-5 px-4 ${
              i % 2 === 1 ? 'border-l border-white/[0.07]' : ''
            } ${i >= 2 ? 'border-t lg:border-t-0 lg:border-l border-white/[0.07]' : ''}`}
          >
            <p className="text-xs text-zinc-500">{metric.label}</p>
            <p className="font-mono-tabular text-2xl sm:text-[28px] font-semibold text-white mt-1 leading-tight">
              {metric.value}
            </p>
            {metric.sub && (
              <p className="font-mono-tabular text-[11px] text-zinc-500 mt-1">{metric.sub}</p>
            )}
          </div>
        ))}
      </section>

      {/* Main grid: Memories & Permissions */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8">
        {/* Memories */}
        <section className="xl:col-span-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Brain className="w-4 h-4 text-amber-400" />
              <span>Memórias salvas</span>
            </h2>
            <span className="font-mono-tabular text-xs text-zinc-500">
              {currentMemories.length}
            </span>
          </div>

          <form
            onSubmit={(e) => void handleAddMemory(e)}
            className="rounded-xl border border-white/[0.08] bg-[#0e1118] p-3.5 space-y-2.5"
          >
            <input
              type="text"
              value={memoryText}
              onChange={(e) => setMemoryText(e.target.value)}
              maxLength={240}
              placeholder="Nova preferência, regra ou estilo de live…"
              className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
              <select
                value={memoryCategory}
                onChange={(e) =>
                  setMemoryCategory(e.target.value as KromaMemoryItem['category'])
                }
                aria-label="Categoria da memória"
                className="h-8 px-2 rounded-md bg-white/[0.05] text-xs text-zinc-200 focus:outline-none"
              >
                {Object.entries(MEMORY_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k} className="bg-[#0e1118]">
                    {label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!memoryText.trim() || Boolean(busyAction)}
                className="h-8 px-3 rounded-md bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-zinc-950 text-xs font-bold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar</span>
              </button>
            </div>
          </form>

          {currentMemories.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4">
              Nenhuma memória salva ainda. Adicione regras ou preferências que a Kroma deve
              seguir em toda conversa.
            </p>
          ) : (
            <ul className="divide-y divide-white/[0.06] max-h-[320px] overflow-y-auto overscroll-contain pr-1">
              {currentMemories.map((m) => (
                <li key={m.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[11px] text-zinc-500">
                      {MEMORY_CATEGORY_LABELS[m.category] || m.category}
                    </p>
                    <p className="text-xs text-zinc-200 leading-relaxed break-words">{m.text}</p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleDeleteMemory(m.id)}
                    aria-label="Excluir memória"
                    className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-zinc-500 hover:text-red-300 hover:bg-white/[0.05] shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Permissions */}
        <section className="xl:col-span-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-400" />
              <span>Permissões concedidas</span>
            </h2>
            <span className="font-mono-tabular text-xs text-zinc-500">
              {Object.values(currentPerms).filter(Boolean).length}/6 ativas
            </span>
          </div>

          <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
            {PERMISSION_ITEMS.map((item) => {
              const enabled = Boolean(currentPerms[item.key]);
              return (
                <div key={item.key} className="py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-medium text-zinc-100">{item.title}</p>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleTogglePermission(item.key)}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                      enabled ? 'bg-amber-400 justify-end' : 'bg-white/[0.14] justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-zinc-950" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Logs row */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8 pt-4 border-t border-white/[0.07]">
        {/* Recent actions */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-400" />
              <span>Histórico de ações</span>
            </h2>
            <span className="font-mono-tabular text-xs text-zinc-500">
              {snapshot?.recentActions.length ?? 0}
            </span>
          </div>

          {!snapshot || snapshot.recentActions.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6">Nenhuma ação registrada nesta sessão.</p>
          ) : (
            <ul className="divide-y divide-white/[0.05] max-h-[320px] overflow-y-auto overscroll-contain pr-1">
              {snapshot.recentActions.map((act) => (
                <li key={act.id} className="py-2.5 space-y-0.5">
                  <div className="flex items-baseline justify-between gap-2 text-[11px]">
                    <span className="text-amber-300/90 font-medium">
                      {ACTION_TYPE_LABELS[act.kind] || act.kind}
                    </span>
                    <span className="font-mono-tabular text-zinc-500">
                      {formatShortTime(act.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-zinc-100">{act.summary}</p>
                  {act.detail && (
                    <p className="text-[11px] text-zinc-400 leading-relaxed break-words">
                      {act.detail}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Moderation */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              <span>Ocorrências de moderação</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('ai')}
              className="text-[11px] font-medium text-amber-400 hover:text-amber-300 inline-flex items-center gap-0.5"
            >
              <span>Fila ({snapshot?.pendingModerationCount ?? 0})</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>

          {!snapshot || snapshot.recentModeration.length === 0 ? (
            <div className="py-6 flex items-center gap-2.5 text-xs text-zinc-400">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Nenhuma ocorrência retida no momento.</span>
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.05] max-h-[320px] overflow-y-auto overscroll-contain pr-1">
              {snapshot.recentModeration.map((q) => (
                <li key={q.id} className="py-2.5 space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-[11px]">
                    <span className="font-medium text-white truncate">{q.channelName}</span>
                    <span
                      className={`font-mono-tabular ${
                        q.aiRisk === 'high'
                          ? 'text-red-300'
                          : q.aiRisk === 'medium'
                            ? 'text-amber-300'
                            : 'text-zinc-400'
                      }`}
                    >
                      {q.status === 'pending' ? 'Pendente' : q.status}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300 line-clamp-2">&ldquo;{q.message}&rdquo;</p>
                  <p className="text-[11px] text-zinc-500">{q.aiCategory}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Errors */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400" />
              <span>Erros recentes</span>
            </h2>
            {snapshot && snapshot.recentErrors.length > 0 && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleClearErrors()}
                className="text-[11px] text-zinc-400 hover:text-white"
              >
                Limpar
              </button>
            )}
          </div>

          {!snapshot || snapshot.recentErrors.length === 0 ? (
            <div className="py-6 flex items-center gap-2.5 text-xs text-zinc-400">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Nenhum erro registrado.</span>
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.05] max-h-[320px] overflow-y-auto overscroll-contain pr-1">
              {snapshot.recentErrors.map((err) => (
                <li key={err.id} className="py-2.5 space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-[11px]">
                    <span className="font-mono-tabular text-red-300 font-medium">
                      {err.code || 'ERRO'}
                      {err.statusCode ? ` · HTTP ${err.statusCode}` : ''}
                    </span>
                    <span className="font-mono-tabular text-zinc-500">
                      {formatShortTime(err.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-200 leading-relaxed break-words">{err.message}</p>
                  {err.model && (
                    <p className="font-mono-tabular text-[11px] text-zinc-500">{err.model}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Footer link to Themes Studio */}
      <footer className="pt-5 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Palette className="w-4 h-4 text-amber-400 shrink-0" />
          <p className="text-xs text-zinc-300">
            Estúdio de Temas — crie paletas com a Kroma, edite cores ao vivo ou oculte temas
            antigos.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('themes')}
          className="min-h-[38px] px-3.5 rounded-lg border border-white/[0.1] hover:border-amber-400/40 text-xs font-medium text-zinc-100 inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <span>Gerenciar Temas</span>
          <ArrowUpRight className="w-3.5 h-3.5 text-amber-400" />
        </button>
      </footer>
    </div>
  );
}
