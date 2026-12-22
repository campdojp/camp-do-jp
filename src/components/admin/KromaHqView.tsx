import {
  Activity,
  AlertOctagon,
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
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';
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
import { KromaMark } from './KromaMark';
import type { AdminActionRunner, AdminNavigateFn } from './adminUtils';
import { useKroma } from './KromaContext';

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
    desc: 'Permite que a Kroma analise resultados de grupos, mata-mata e duelos acirrados.',
  },
  {
    key: 'suggestConfigPatches',
    title: 'Sugerir ajustes de configuração',
    desc: 'Exibe cartões de 1 clique para alterar chat, manutenção, espera de voto e mais.',
  },
  {
    key: 'draftAnnouncements',
    title: 'Redigir e propor avisos ao vivo',
    desc: 'Autoriza a Kroma a criar comunicados oficiais prontos para publicação imediata.',
  },
  {
    key: 'createThemes',
    title: 'Criar paletas de temas customizados',
    desc: 'Libera o gerador de temas com IA e o cartão de salvar/aplicar tema na conversa.',
  },
  {
    key: 'autoModerateChat',
    title: 'Moderar o chat ao vivo automaticamente',
    desc: 'Mantém a análise da Kroma sobre mensagens suspeitas junto ao filtro local.',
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
  const [memoryCategory, setMemoryCategory] = useState<KromaMemoryItem['category']>('preferencia');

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
      'Log de erros da Kroma limpo!',
    );
  };

  const currentMemories: KromaMemoryItem[] =
    snapshot?.memories && snapshot.memories.length >= 0
      ? configDraft.kromaMemories || snapshot.memories
      : configDraft.kromaMemories || [];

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
      'Memória salva na mente da Kroma!',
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
      nextPerms[key] ? 'Permissão liberada para a Kroma.' : 'Permissão restrita.',
    );
  };

  const statusMeta = (() => {
    const s = snapshot?.status || 'online';
    if (s === 'unconfigured') {
      return {
        label: 'Sem chave API',
        dot: 'bg-zinc-500',
        text: 'text-zinc-300',
        border: 'border-zinc-700',
        desc: 'Configure GEMINI_API_KEY no servidor para ativar a Kroma. O filtro local segue ativo.',
      };
    }
    if (s === 'quota_limited') {
      return {
        label: 'Limite atingido',
        dot: 'bg-red-500 animate-pulse',
        text: 'text-red-300',
        border: 'border-red-500/45',
        desc: 'O limite de uso da API Gemini foi atingido agora. Aguarde a janela reiniciar ou reduza chamadas.',
      };
    }
    if (s === 'degraded') {
      return {
        label: 'Oscilando',
        dot: 'bg-amber-400 animate-pulse',
        text: 'text-amber-300',
        border: 'border-amber-400/45',
        desc: 'Houve erro recente nos últimos 5 minutos. O fallback automático está preparado.',
      };
    }
    return {
      label: 'Operacional',
      dot: 'bg-emerald-400',
      text: 'text-emerald-300',
      border: 'border-emerald-500/35',
      desc: 'Motor principal e fallback prontos para responder perguntas e moderar o chat.',
    };
  })();

  const usage = snapshot?.usage;
  const dayPct = usage?.quotaPctDay ?? 0;
  const minPct = usage
    ? Math.min(100, Math.round((usage.callsLastMinute / Math.max(1, usage.softMinuteLimit)) * 100))
    : 0;
  const successRate = usage
    ? (() => {
        const total = usage.succeededCount + usage.failedCount;
        if (total === 0) return 100;
        return Math.round((usage.succeededCount / total) * 100);
      })()
    : 100;

  return (
    <div className="space-y-6">
      {/* Header Command Hero */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 sm:p-6"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl border border-amber-400/30 bg-amber-400/10 flex items-center justify-center shrink-0">
              <KromaMark size={28} spinning={pinging} />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                  KROMA HQ
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${statusMeta.border} ${statusMeta.text}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
                  <span>{statusMeta.label}</span>
                </span>
              </div>
              <p className="text-sm text-zinc-400 leading-relaxed max-w-2xl">
                Central de operações da inteligência artificial do CAMP JP: saúde da conexão,
                limite da API, memórias, permissões, moderação e histórico real.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={pinging}
              onClick={() => void handlePing()}
              className="min-h-[42px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-zinc-950 text-xs font-bold inline-flex items-center gap-2 transition-colors"
            >
              <Zap className="w-4 h-4" />
              <span>{pinging ? 'Testando…' : 'Testar Kroma agora'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('ai')}
              className="min-h-[42px] px-4 rounded-xl border border-zinc-700 hover:border-amber-400/50 bg-[#12121a] text-zinc-100 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Abrir Chat</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadSnapshot()}
              aria-label="Atualizar Kroma HQ"
              className="w-[42px] h-[42px] rounded-xl border border-zinc-800 hover:border-zinc-600 bg-[#12121a] text-zinc-300 hover:text-white inline-flex items-center justify-center transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Live Quota Warning Banner */}
        {usage && (usage.quotaExhausted || usage.quotaWarning) && (
          <div
            role="alert"
            className={`mt-5 rounded-xl border px-4 py-3 flex items-start gap-3 text-xs leading-relaxed ${
              usage.quotaExhausted
                ? 'border-red-500/45 bg-red-950/35 text-red-100'
                : 'border-amber-400/45 bg-amber-950/25 text-amber-100'
            }`}
          >
            <AlertOctagon
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                usage.quotaExhausted ? 'text-red-400' : 'text-amber-400'
              }`}
            />
            <div className="space-y-0.5">
              <p className="font-bold">
                {usage.quotaExhausted
                  ? 'Limite da Kroma atingido agora'
                  : 'Atenção: uso da Kroma acima de 80%'}
              </p>
              <p className="opacity-90">
                {usage.quotaExhausted
                  ? 'A API Gemini retornou limite ou atingiu a faixa de proteção desta janela. O filtro local do chat continua protegendo o evento normalmente.'
                  : `Você já usou ${usage.callsToday}/${usage.softDailyLimit} chamadas hoje (${dayPct}%) e ${usage.callsLastMinute}/${usage.softMinuteLimit} no último minuto.`}
              </p>
            </div>
          </div>
        )}

        {/* Live Ping Result */}
        {pingResult && (
          <div
            className={`mt-4 rounded-xl border px-4 py-2.5 flex items-center justify-between gap-3 text-xs ${
              pingResult.ok
                ? 'border-emerald-500/35 bg-emerald-950/25 text-emerald-100'
                : 'border-red-500/40 bg-red-950/25 text-red-100'
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              {pingResult.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              )}
              <span className="truncate">{pingResult.message}</span>
            </span>
            {pingResult.elapsedMs > 0 && (
              <span className="font-mono-tabular font-bold shrink-0">
                {(pingResult.elapsedMs / 1000).toFixed(2)}s
              </span>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="mt-4 rounded-xl border border-red-500/40 bg-red-950/25 px-4 py-3 text-xs text-red-200">
            {errorMsg}
          </div>
        )}
      </motion.section>

      {/* Row 1: Estado da IA + Uso da API Gemini */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* 1. Estado da IA */}
        <section className="xl:col-span-5 rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-amber-400" />
              <span>Estado da IA</span>
            </h3>
            <span className="font-mono-tabular text-[11px] text-zinc-500">Tempo real</span>
          </div>

          <p className="text-xs text-zinc-400 leading-relaxed">{statusMeta.desc}</p>

          <dl className="divide-y divide-zinc-800/80 text-xs">
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-400">Chave Gemini (servidor)</dt>
              <dd className="font-mono-tabular font-semibold text-white">
                {snapshot?.configured ? 'Conectada' : 'Ausente'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-400">Motor principal</dt>
              <dd className="font-mono-tabular font-semibold text-amber-300">
                {snapshot?.primaryModel || 'gemini-helium'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-400">Motor de reserva (fallback)</dt>
              <dd className="font-mono-tabular text-zinc-200">
                {snapshot?.fallbackModel || 'gemini-3.5-flash-lite'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-400">Último modelo usado</dt>
              <dd className="font-mono-tabular text-zinc-200">
                {snapshot?.lastModelUsed || '—'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-400">Filtro local de palavrões</dt>
              <dd className="font-semibold text-emerald-300">Sempre ativo</dd>
            </div>
          </dl>
        </section>

        {/* 2. Uso da API Gemini */}
        <section className="xl:col-span-7 rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              <span>Uso da API Gemini & Limite</span>
            </h3>
            <span className="font-mono-tabular text-[11px] text-zinc-500">
              {usage?.dayKey || 'Hoje'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-zinc-800/80 bg-[#0e0e15] p-3.5 space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-zinc-400">Cota diária estimada</span>
                <span className="font-mono-tabular text-sm font-bold text-white">
                  {usage?.callsToday ?? 0} / {usage?.softDailyLimit ?? 1500}
                </span>
              </div>
              <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  style={{ width: `${Math.max(dayPct, dayPct > 0 ? 4 : 0)}%` }}
                  className={`h-full transition-all duration-300 ${
                    dayPct >= 95
                      ? 'bg-red-500'
                      : dayPct >= 80
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                  }`}
                />
              </div>
              <p className="font-mono-tabular text-[11px] text-zinc-500">
                {dayPct}% usado · contador em memória desta instância do servidor
              </p>
            </div>

            <div className="rounded-xl border border-zinc-800/80 bg-[#0e0e15] p-3.5 space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-zinc-400">Ritmo no último minuto</span>
                <span className="font-mono-tabular text-sm font-bold text-white">
                  {usage?.callsLastMinute ?? 0} / {usage?.softMinuteLimit ?? 15}
                </span>
              </div>
              <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  style={{ width: `${Math.max(minPct, minPct > 0 ? 6 : 0)}%` }}
                  className={`h-full transition-all duration-300 ${
                    minPct >= 95
                      ? 'bg-red-500'
                      : minPct >= 80
                        ? 'bg-amber-400'
                        : 'bg-sky-400'
                  }`}
                />
              </div>
              <p className="font-mono-tabular text-[11px] text-zinc-500">
                Faixa segura contra erro 429
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div className="rounded-xl border border-zinc-800/75 bg-[#0e0e15] py-3 px-2">
              <p className="font-mono-tabular text-lg font-extrabold text-white">
                {successRate}%
              </p>
              <p className="text-[11px] text-zinc-400 mt-0.5">Taxa de sucesso</p>
            </div>
            <div className="rounded-xl border border-zinc-800/75 bg-[#0e0e15] py-3 px-2">
              <p className="font-mono-tabular text-lg font-extrabold text-white">
                {usage?.avgLatencyMs ? `${(usage.avgLatencyMs / 1000).toFixed(1)}s` : '—'}
              </p>
              <p className="text-[11px] text-zinc-400 mt-0.5">Tempo médio</p>
            </div>
            <div className="rounded-xl border border-zinc-800/75 bg-[#0e0e15] py-3 px-2">
              <p
                className={`font-mono-tabular text-lg font-extrabold ${
                  (usage?.rateLimitedCount ?? 0) > 0 ? 'text-red-400' : 'text-zinc-200'
                }`}
              >
                {usage?.rateLimitedCount ?? 0}
              </p>
              <p className="text-[11px] text-zinc-400 mt-0.5">Bloqueios 429</p>
            </div>
            <div className="rounded-xl border border-zinc-800/75 bg-[#0e0e15] py-3 px-2">
              <p className="font-mono-tabular text-lg font-extrabold text-amber-300">
                {usage?.fallbackCount ?? 0}
              </p>
              <p className="text-[11px] text-zinc-400 mt-0.5">Uso de reserva</p>
            </div>
          </div>

          {usage?.lastQuotaErrorAt && (
            <p className="text-[11px] font-mono-tabular text-red-300">
              Último alerta de limite: {formatShortTime(usage.lastQuotaErrorAt)}
            </p>
          )}
        </section>
      </div>

      {/* Row 2: Memórias armazenadas + Permissões concedidas */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* 5. Memórias armazenadas */}
        <section className="xl:col-span-6 rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Brain className="w-4 h-4 text-amber-400" />
              <span>Memórias armazenadas</span>
            </h3>
            <span className="font-mono-tabular text-[11px] text-zinc-500">
              {currentMemories.length} salvas
            </span>
          </div>

          <form onSubmit={(e) => void handleAddMemory(e)} className="space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={memoryCategory}
                onChange={(e) => setMemoryCategory(e.target.value as KromaMemoryItem['category'])}
                className="min-h-[40px] rounded-xl border border-zinc-700/80 bg-[#12121a] px-3 text-xs text-zinc-200 focus:outline-none focus:border-amber-400"
              >
                {Object.entries(MEMORY_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={memoryText}
                onChange={(e) => setMemoryText(e.target.value)}
                maxLength={240}
                placeholder="Ex.: Nas lives prefiro avisos curtos e empolgados..."
                className="flex-1 min-h-[40px] rounded-xl border border-zinc-700/80 bg-[#12121a] px-3.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={!memoryText.trim() || Boolean(busyAction)}
                className="min-h-[40px] px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Salvar</span>
              </button>
            </div>
          </form>

          {currentMemories.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6 text-center">
              Nenhuma memória ainda. Ensine preferências, regras ou estilo de live para a Kroma lembrar sempre.
            </p>
          ) : (
            <ul className="space-y-2 max-h-[300px] overflow-y-auto overscroll-contain pr-1">
              {currentMemories.map((m) => (
                <li
                  key={m.id}
                  className="rounded-xl border border-zinc-800/80 bg-[#0e0e15] px-3.5 py-2.5 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                      {MEMORY_CATEGORY_LABELS[m.category] || m.category}
                    </span>
                    <p className="text-xs text-zinc-200 leading-relaxed break-words">{m.text}</p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleDeleteMemory(m.id)}
                    aria-label="Excluir memória"
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-red-300 hover:bg-zinc-800 transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 7. Permissões concedidas */}
        <section className="xl:col-span-6 rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-400" />
              <span>Permissões concedidas</span>
            </h3>
            <span className="font-mono-tabular text-[11px] text-zinc-500">
              {Object.values(currentPerms).filter(Boolean).length}/6 ativas
            </span>
          </div>

          <div className="divide-y divide-zinc-800/80">
            {PERMISSION_ITEMS.map((item) => {
              const enabled = Boolean(currentPerms[item.key]);
              return (
                <div
                  key={item.key}
                  className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-zinc-100">{item.title}</p>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleTogglePermission(item.key)}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                      enabled ? 'bg-amber-400 justify-end' : 'bg-zinc-700 justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-zinc-950 shadow-sm" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Row 3: Histórico de ações + Ocorrências de moderação + Erros recentes */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* 3. Histórico de ações */}
        <section className="rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-400" />
              <span>Histórico de ações</span>
            </h3>
            <span className="font-mono-tabular text-[11px] text-zinc-500">
              {snapshot?.recentActions.length ?? 0}
            </span>
          </div>

          {!snapshot || snapshot.recentActions.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6 text-center">
              Nenhuma ação registrada nesta sessão ainda.
            </p>
          ) : (
            <ul className="space-y-2 max-h-[320px] overflow-y-auto overscroll-contain pr-1">
              {snapshot.recentActions.map((act) => (
                <li
                  key={act.id}
                  className="rounded-xl border border-zinc-800/75 bg-[#0e0e15] px-3 py-2.5 space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="font-semibold text-amber-300 uppercase tracking-wider">
                      {ACTION_TYPE_LABELS[act.kind] || act.kind}
                    </span>
                    <span className="font-mono-tabular text-zinc-500">
                      {formatShortTime(act.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-zinc-100">{act.summary}</p>
                  {act.detail && (
                    <p className="text-[11px] text-zinc-400 leading-relaxed break-words">
                      {act.detail}
                    </p>
                  )}
                  {(act.model || act.elapsedMs) && (
                    <p className="font-mono-tabular text-[10px] text-zinc-500 pt-0.5">
                      {[act.model, act.elapsedMs ? `${(act.elapsedMs / 1000).toFixed(1)}s` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 4. Ocorrências de moderação */}
        <section className="rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              <span>Ocorrências de moderação</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('ai')}
              className="text-[11px] font-semibold text-amber-400 hover:text-amber-300 inline-flex items-center gap-0.5"
            >
              <span>Fila ({snapshot?.pendingModerationCount ?? 0})</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>

          {!snapshot || snapshot.recentModeration.length === 0 ? (
            <div className="py-8 text-center space-y-1.5">
              <ShieldCheck className="w-7 h-7 text-emerald-400/80 mx-auto" />
              <p className="text-xs text-zinc-400">Nenhuma ocorrência retida no momento.</p>
            </div>
          ) : (
            <ul className="space-y-2 max-h-[320px] overflow-y-auto overscroll-contain pr-1">
              {snapshot.recentModeration.map((q) => (
                <li
                  key={q.id}
                  className="rounded-xl border border-zinc-800/75 bg-[#0e0e15] px-3 py-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-white truncate">{q.channelName}</span>
                    <span
                      className={`font-mono-tabular font-semibold ${
                        q.aiRisk === 'high'
                          ? 'text-red-400'
                          : q.aiRisk === 'medium'
                            ? 'text-amber-400'
                            : 'text-zinc-400'
                      }`}
                    >
                      {q.status === 'pending' ? 'Pendente' : q.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-300 line-clamp-2">&ldquo;{q.message}&rdquo;</p>
                  <p className="text-[10px] text-zinc-500">{q.aiCategory}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 6. Erros recentes */}
        <section className="rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400" />
              <span>Erros recentes</span>
            </h3>
            {snapshot && snapshot.recentErrors.length > 0 && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleClearErrors()}
                className="text-[11px] font-semibold text-zinc-400 hover:text-white transition-colors"
              >
                Limpar erros
              </button>
            )}
          </div>

          {!snapshot || snapshot.recentErrors.length === 0 ? (
            <div className="py-8 text-center space-y-1.5">
              <CheckCircle2 className="w-7 h-7 text-emerald-400/80 mx-auto" />
              <p className="text-xs text-zinc-400">Nenhum erro registrado. Tudo fluindo bem.</p>
            </div>
          ) : (
            <ul className="space-y-2 max-h-[320px] overflow-y-auto overscroll-contain pr-1">
              {snapshot.recentErrors.map((err) => (
                <li
                  key={err.id}
                  className="rounded-xl border border-red-900/50 bg-red-950/20 px-3 py-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="font-mono-tabular font-bold text-red-300">
                      {err.code || 'ERRO'} {err.statusCode ? `· HTTP ${err.statusCode}` : ''}
                    </span>
                    <span className="font-mono-tabular text-zinc-500">
                      {formatShortTime(err.createdAt)}
                    </span>
                  </div>
                  <p className="text-[11px] text-red-100 leading-relaxed break-words">
                    {err.message}
                  </p>
                  {err.model && (
                    <p className="font-mono-tabular text-[10px] text-zinc-500">
                      Modelo: {err.model}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Quick Link to Theme Studio */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#0b0b10] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Palette className="w-5 h-5 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-white">Estúdio de Temas com a Kroma</p>
            <p className="text-[11px] text-zinc-400">
              Peça uma paleta nova, edite cores ao vivo ou oculte temas antigos no site inteiro.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('themes')}
          className="min-h-[38px] px-3.5 rounded-xl border border-zinc-700 hover:border-amber-400/50 bg-[#12121a] text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
        >
          <span>Gerenciar Temas</span>
          <ArrowUpRight className="w-3.5 h-3.5 text-amber-400" />
        </button>
      </section>
    </div>
  );
}
