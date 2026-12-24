import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  MessageSquare,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdminApiError,
  evaluateKromaDisqualification,
  fetchKromaDqDossier,
} from '../../services/adminApiClient';
import type {
  DqBrowserCollisionCluster,
  DqDossierReport,
  DqEditorCandidateAssessment,
  KromaDqVerdict,
  KromaOperatorProfile,
} from '../../types/championship';
import { KromaMark } from './KromaMark';
import { KromaMarkdown } from './KromaMarkdown';

interface KromaDqViewProps {
  profile: KromaOperatorProfile;
  onAskInChat: (prompt: string) => void;
}

const SCOPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'Todo o campeonato' },
  { value: 'quarterfinals', label: 'Quartas de Final' },
  { value: 'round_of_16', label: 'Oitavas de Final' },
  { value: 'semifinals', label: 'Semifinais' },
  { value: 'final', label: 'Final' },
  { value: 'groups', label: 'Fase de Grupos' },
];

const VERDICT_META: Record<
  KromaDqVerdict['verdictLevel'],
  {
    label: string;
    borderClass: string;
    badgeClass: string;
    icon: typeof ShieldCheck;
  }
> = {
  critico_desclassificar: {
    label: 'Crítico — Indício forte de manipulação',
    borderClass: 'border-red-500/40 bg-red-500/[0.06]',
    badgeClass: 'bg-red-500/20 text-red-200 border border-red-500/40',
    icon: ShieldAlert,
  },
  revisar_anular_duplicados: {
    label: 'Revisar — Anular duplicados / checar autoria',
    borderClass: 'border-amber-400/40 bg-amber-400/[0.06]',
    badgeClass: 'bg-amber-400/20 text-amber-200 border border-amber-400/40',
    icon: AlertTriangle,
  },
  inconclusivo_nao_punir: {
    label: 'Inconclusivo — Não punir sem prova extra',
    borderClass: 'border-sky-400/35 bg-sky-400/[0.05]',
    badgeClass: 'bg-sky-400/15 text-sky-200 border border-sky-400/30',
    icon: Scale,
  },
  limpo: {
    label: 'Limpo — Sem evidência de fraude',
    borderClass: 'border-emerald-400/35 bg-emerald-400/[0.05]',
    badgeClass: 'bg-emerald-400/15 text-emerald-200 border border-emerald-400/30',
    icon: ShieldCheck,
  },
};

function formatDateTimeShort(iso: string): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function RiskBadge({ risk }: { risk: DqBrowserCollisionCluster['falsePositiveRisk'] }) {
  if (risk === 'baixo') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-red-500/15 text-red-200 border border-red-500/30 whitespace-nowrap">
        Falso positivo baixo (mesmo dispositivo provável)
      </span>
    );
  }
  if (risk === 'medio') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-400/15 text-amber-200 border border-amber-400/30 whitespace-nowrap">
        Falso positivo médio
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-500/15 text-emerald-200 border border-emerald-500/30 whitespace-nowrap">
      Falso positivo alto (possível Wi-Fi / CGNAT)
    </span>
  );
}

function SuspicionBadge({ level }: { level: DqEditorCandidateAssessment['suspicionLevel'] }) {
  const styles: Record<DqEditorCandidateAssessment['suspicionLevel'], string> = {
    critico: 'bg-red-500/20 text-red-200 border-red-500/35',
    suspeito: 'bg-amber-400/15 text-amber-200 border-amber-400/35',
    atencao: 'bg-sky-400/15 text-sky-200 border-sky-400/30',
    limpo: 'bg-white/[0.04] text-zinc-400 border-white/[0.08]',
  };
  const labels: Record<DqEditorCandidateAssessment['suspicionLevel'], string> = {
    critico: 'Crítico',
    suspeito: 'Suspeito',
    atencao: 'Atenção',
    limpo: 'Normal',
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border whitespace-nowrap ${styles[level]}`}
    >
      {labels[level]}
    </span>
  );
}

export function KromaDqView({ profile, onAskInChat }: KromaDqViewProps) {
  const [scope, setScope] = useState<string>('quarterfinals');
  const [participantId, setParticipantId] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [dossier, setDossier] = useState<DqDossierReport | null>(null);
  const [knownParticipants, setKnownParticipants] = useState<Array<{ id: string; name: string }>>([]);
  const [loadingDossier, setLoadingDossier] = useState<boolean>(true);
  const [dossierError, setDossierError] = useState<string | null>(null);

  const [verdict, setVerdict] = useState<KromaDqVerdict | null>(null);
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const [expandedIps, setExpandedIps] = useState<Record<string, boolean>>({});
  const evalAbortRef = useRef<AbortController | null>(null);

  const loadDossier = useCallback(
    async (targetScope: string, targetParticipantId: string) => {
      setLoadingDossier(true);
      setDossierError(null);
      try {
        const res = await fetchKromaDqDossier({
          scope: targetScope,
          participantId: targetParticipantId,
        });
        setDossier(res);
        setKnownParticipants((prev) => {
          const map = new Map<string, string>();
          for (const p of prev) map.set(p.id, p.name);
          for (const item of res.editorAssessments) {
            map.set(item.participantId, item.participantName);
          }
          return Array.from(map.entries())
            .map(([id, name]) => ({ id, name }))
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao carregar dossiê forense.';
        setDossierError(msg);
      } finally {
        setLoadingDossier(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadDossier(scope, participantId);
  }, [loadDossier, scope, participantId]);

  useEffect(() => {
    return () => {
      evalAbortRef.current?.abort();
    };
  }, []);

  const contestDropdownOptions = useMemo(() => {
    const base = [...SCOPE_OPTIONS];
    const extra = dossier?.forensics.contestOptions || [];
    for (const c of extra) {
      if (!base.some((b) => b.value === c.id)) {
        base.push({ value: c.id, label: c.label });
      }
    }
    return base;
  }, [dossier?.forensics.contestOptions]);

  const selectedFocusLabel = useMemo(() => {
    const scopeLabel =
      contestDropdownOptions.find((o) => o.value === scope)?.label || scope;
    if (!participantId) return scopeLabel;
    const editorName =
      knownParticipants.find((p) => p.id === participantId)?.name || participantId;
    return `${editorName} (${scopeLabel})`;
  }, [contestDropdownOptions, scope, participantId, knownParticipants]);

  const handleEvaluateWithKroma = async (overrideParticipantId?: string) => {
    const effectiveParticipantId =
      typeof overrideParticipantId === 'string' ? overrideParticipantId : participantId;
    if (typeof overrideParticipantId === 'string' && overrideParticipantId !== participantId) {
      setParticipantId(overrideParticipantId);
    }

    evalAbortRef.current?.abort();
    const controller = new AbortController();
    evalAbortRef.current = controller;

    setEvaluating(true);
    setEvalError(null);
    try {
      const editorName = effectiveParticipantId
        ? knownParticipants.find((p) => p.id === effectiveParticipantId)?.name ||
          effectiveParticipantId
        : '';
      const scopeLabel =
        contestDropdownOptions.find((o) => o.value === scope)?.label || scope;
      const focusLabel = editorName ? `${editorName} (${scopeLabel})` : scopeLabel;

      const result = await evaluateKromaDisqualification({
        scope,
        participantId: effectiveParticipantId,
        focusLabel,
        notes,
        profile,
        signal: controller.signal,
      });
      setDossier(result.dossier);
      setVerdict(result.verdict);
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 499) {
        return;
      }
      setEvalError(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar o parecer de desclassificação agora.',
      );
    } finally {
      if (evalAbortRef.current === controller) {
        evalAbortRef.current = null;
        setEvaluating(false);
      }
    }
  };

  const handleCancelEvaluation = () => {
    evalAbortRef.current?.abort();
    evalAbortRef.current = null;
    setEvaluating(false);
  };

  const handleOpenInChat = (promptText: string) => {
    onAskInChat(promptText);
  };

  const sameOsClustersCount =
    dossier?.browserCollisionClusters.filter((c) => c.sameOsDifferentBrowser).length ?? 0;

  return (
    <div className="max-w-4xl mx-auto w-full px-4 sm:px-6 py-7 space-y-6">
      {/* Header & Controls */}
      <header className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-amber-400 shrink-0" />
              <h2 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight">
                Avaliação de Desclassificação
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-2xl">
              Cruza IPs, sistema operacional e trocas de navegador no mesmo dispositivo, além de
              vínculos com o chat ao vivo para identificar quem pode estar por trás — sempre com
              proteção contra falso positivo.
            </p>
          </div>

          <button
            type="button"
            disabled={loadingDossier}
            onClick={() => void loadDossier(scope, participantId)}
            className="min-h-[36px] px-3 rounded-lg border border-white/[0.08] hover:border-white/[0.18] bg-[#0e1118] text-xs text-zinc-300 hover:text-white inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingDossier ? 'animate-spin' : ''}`} />
            <span>Atualizar dossiê</span>
          </button>
        </div>

        {/* Filters + Action Bar */}
        <div className="rounded-xl border border-white/[0.08] bg-[#0e1118] p-3.5 sm:p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="block text-[11px] font-medium text-zinc-400">
                Fase ou confronto
              </span>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#090b10] border border-white/[0.08] focus:border-amber-400/60 focus:outline-none text-xs text-zinc-100"
              >
                {contestDropdownOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="block text-[11px] font-medium text-zinc-400">
                Focar em editor (opcional)
              </span>
              <select
                value={participantId}
                onChange={(e) => setParticipantId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#090b10] border border-white/[0.08] focus:border-amber-400/60 focus:outline-none text-xs text-zinc-100"
              >
                <option value="">Todos os editores do recorte</option>
                {knownParticipants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={320}
              placeholder="Observação opcional (ex.: Tavin puxou votos rápido; checar se é fã ou navegador trocado)"
              className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#090b10] border border-white/[0.08] focus:border-amber-400/60 focus:outline-none text-xs text-zinc-100 placeholder:text-zinc-500"
            />
            {evaluating ? (
              <button
                type="button"
                onClick={handleCancelEvaluation}
                className="min-h-[40px] px-4 rounded-lg border border-red-500/40 bg-red-500/15 hover:bg-red-500/25 text-xs font-semibold text-red-200 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancelar análise</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={loadingDossier || !dossier}
                onClick={() => void handleEvaluateWithKroma()}
                className="min-h-[40px] px-4 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Avaliar com a Kroma</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Snapshot Summary Counters */}
      {dossier && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl border border-white/[0.07] bg-[#0b0e14] p-3">
            <p className="text-[11px] text-zinc-500">Votos no banco</p>
            <p className="font-mono-tabular text-lg font-semibold text-white mt-0.5">
              {dossier.totalVotesInDb}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-[#0b0e14] p-3">
            <p className="text-[11px] text-zinc-500">Votos com IP salvo</p>
            <p className="font-mono-tabular text-lg font-semibold text-amber-300 mt-0.5">
              {dossier.votesWithIpCount}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-[#0b0e14] p-3">
            <p className="text-[11px] text-zinc-500">IPs repetidos</p>
            <p className="font-mono-tabular text-lg font-semibold text-white mt-0.5">
              {dossier.browserCollisionClusters.length}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-[#0b0e14] p-3">
            <p className="text-[11px] text-zinc-500">Mesmo SO + outro nav.</p>
            <p
              className={`font-mono-tabular text-lg font-semibold mt-0.5 ${
                sameOsClustersCount > 0 ? 'text-red-300' : 'text-emerald-300'
              }`}
            >
              {sameOsClustersCount}
            </p>
          </div>
        </div>
      )}

      {/* Honest Legacy Data Notice */}
      {dossier && dossier.legacyVotesWithoutIpCount > 0 && (
        <div className="rounded-xl border border-amber-400/25 bg-amber-400/[0.05] px-4 py-3 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-100/90 leading-relaxed">
            <strong className="font-semibold text-amber-200">
              Transparência de base ({dossier.legacyVotesWithoutIpCount} voto(s) sem IP histórico):
            </strong>{' '}
            {dossier.votesWithIpCount === 0
              ? 'todos os votos gravados até agora aconteceram antes da ativação do log de IP. Novos votos já registram IP, prefixo /24, navegador/SO e UUID do chat — não puna ninguém por ausência de IP antigo.'
              : `${dossier.legacyVotesWithoutIpCount} voto(s) são anteriores à captura de IP e não entram em colisões multi-navegador para evitar acusações injustas.`}
          </p>
        </div>
      )}

      {/* Error States */}
      {dossierError && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {dossierError}
        </div>
      )}
      {evalError && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {evalError}
        </div>
      )}

      {/* Evaluating Loader */}
      {evaluating && (
        <div className="rounded-xl border border-amber-400/30 bg-[#0e1118] px-4 py-5 flex items-center gap-3.5">
          <KromaMark size={26} state="thinking" />
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-white">
              Kroma analisando IPs, navegadores e vínculos de identidade…
            </p>
            <p className="text-[11px] text-zinc-400">
              Verificando {selectedFocusLabel} com checagem obrigatória contra falsos positivos.
            </p>
          </div>
        </div>
      )}

      {/* Kroma AI Verdict */}
      {verdict && !evaluating && (() => {
        const meta = VERDICT_META[verdict.verdictLevel];
        const Icon = meta.icon;
        return (
          <section className={`rounded-xl border p-4 sm:p-5 space-y-4 ${meta.borderClass}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Icon className="w-5 h-5 text-white shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${meta.badgeClass}`}>
                      {meta.label}
                    </span>
                    <span className="font-mono-tabular text-[11px] text-zinc-300">
                      Confiança {verdict.confidencePct}% · {verdict.modelUsed} ·{' '}
                      {(verdict.elapsedMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-white leading-snug">
                    {verdict.headline}
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  handleOpenInChat(
                    `Quero aprofundar o parecer de desclassificação de ${verdict.focusLabel}. Resumo da sua avaliação: "${verdict.headline}". Detalhe os próximos passos sem injustiça.`,
                  )
                }
                className="min-h-[34px] px-3 rounded-lg border border-white/[0.14] hover:border-amber-400/50 bg-[#090b10] text-xs text-zinc-200 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5 text-amber-400" />
                <span>Discutir no chat</span>
              </button>
            </div>

            <div className="pt-2 border-t border-white/[0.08]">
              <KromaMarkdown text={verdict.summaryMarkdown} />
            </div>

            {verdict.suspectBreakdown.length > 0 && (
              <div className="space-y-2.5 pt-2 border-t border-white/[0.08]">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Casos analisados pela Kroma ({verdict.suspectBreakdown.length})
                </p>
                <div className="grid grid-cols-1 gap-2.5">
                  {verdict.suspectBreakdown.map((item, idx) => (
                    <div
                      key={`${item.label}-${idx}`}
                      className="rounded-lg border border-white/[0.08] bg-[#090b10]/90 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-white">{item.label}</p>
                        <span className="text-[11px] text-amber-300 font-medium">
                          Possível editor: {item.suspectedEditor}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        <span className="text-zinc-500">Padrão IP/Navegador: </span>
                        {item.browserPattern}
                      </p>
                      <p className="text-xs text-zinc-200 leading-relaxed">
                        <span className="text-zinc-500">Parecer: </span>
                        {item.verdict}
                      </p>
                      <p className="text-[11px] text-emerald-300/90 leading-relaxed">
                        <span className="font-semibold">Proteção anti-erro: </span>
                        {item.falsePositiveWarning}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        );
      })()}

      {/* Deterministic Cluster List: Same IP + Same Device / Different Browsers */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Colisões de IP e navegador no mesmo dispositivo
            </h3>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Detecta quando o mesmo IP vota usando navegadores diferentes (ex.: Chrome + Edge no
              mesmo Windows/Android) e cruza com identidades do chat.
            </p>
          </div>
          {dossier && (
            <span className="font-mono-tabular text-[11px] text-zinc-500 shrink-0">
              {dossier.browserCollisionClusters.length} IP(s)
            </span>
          )}
        </div>

        {loadingDossier && !dossier ? (
          <div className="rounded-xl border border-white/[0.06] bg-[#0b0e14] px-4 py-8 text-center text-xs text-zinc-400">
            Carregando IPs, impressões de navegador e histórico do chat…
          </div>
        ) : !dossier || dossier.browserCollisionClusters.length === 0 ? (
          <div className="rounded-xl border border-white/[0.06] bg-[#0b0e14] px-4 py-6 text-xs text-zinc-400 flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              Nenhuma colisão de IP repetido ou troca de navegador registrada neste recorte.
            </span>
          </div>
        ) : (
          <div className="space-y-3">
            {dossier.browserCollisionClusters.map((cluster) => {
              const isExpanded = Boolean(expandedIps[cluster.ip]);
              return (
                <article
                  key={cluster.ip}
                  className={`rounded-xl border p-4 space-y-3 ${
                    cluster.sameOsDifferentBrowser && cluster.sameContestDuplicates > 0
                      ? 'border-red-500/35 bg-[#120b0e]'
                      : 'border-white/[0.08] bg-[#0b0e14]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-tabular text-xs font-semibold text-white">
                          {cluster.ip}
                        </span>
                        <span className="font-mono-tabular text-[11px] text-zinc-500">
                          {cluster.ipPrefix}
                        </span>
                        {cluster.sameOsDifferentBrowser && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-400/15 text-amber-200 border border-amber-400/35">
                            <Cpu className="w-3 h-3" />
                            <span>
                              Mesmo SO + navegadores diferentes
                              {cluster.sameOsVersionMatch ? ' (mesma versão)' : ''}
                            </span>
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        {cluster.totalVotes} voto(s) · {cluster.distinctVoterIds} cookie(s) ·{' '}
                        {cluster.sameContestDuplicates} duplicata(s) no mesmo confronto · SO:{' '}
                        {cluster.osDetected.join(', ') || '—'} · Nav:{' '}
                        {cluster.browsersDetected.join(', ') || '—'}
                      </p>
                    </div>
                    <RiskBadge risk={cluster.falsePositiveRisk} />
                  </div>

                  {/* Who might this person be? */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <div className="rounded-lg border border-white/[0.07] bg-[#080a0f] p-2.5 space-y-1">
                      <p className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-amber-400" />
                        <span>Quem essa pessoa pode ser</span>
                      </p>
                      {cluster.possibleEditorMatch ? (
                        <p className="text-xs text-white leading-relaxed">
                          <strong className="text-amber-300">
                            {cluster.possibleEditorMatch.participantName}
                          </strong>{' '}
                          — {cluster.possibleEditorMatch.matchReason}
                        </p>
                      ) : cluster.suspectedBeneficiary ? (
                        <p className="text-xs text-zinc-200 leading-relaxed">
                          Beneficia{' '}
                          <strong className="text-white">
                            {cluster.suspectedBeneficiary.participantName}
                          </strong>{' '}
                          ({cluster.suspectedBeneficiary.votesForBeneficiary}/{cluster.totalVotes}{' '}
                          votos, {cluster.suspectedBeneficiary.concentrationPct}%), mas sem vínculo
                          direto de nome no chat.
                        </p>
                      ) : (
                        <p className="text-xs text-zinc-400">
                          Sem concentração clara em um único editor.
                        </p>
                      )}
                      {cluster.linkedChatIdentities.length > 0 && (
                        <p className="text-[11px] text-sky-300 pt-0.5">
                          Perfis de chat neste IP:{' '}
                          {cluster.linkedChatIdentities
                            .map((c) => {
                              const prev =
                                c.previousNames.length > 0
                                  ? ` (antes: ${c.previousNames.slice(0, 2).join(', ')})`
                                  : '';
                              const part = c.matchedParticipantName
                                ? ` -> competidor ${c.matchedParticipantName}`
                                : '';
                              return `${c.currentName || c.userUuid}${prev}${part}`;
                            })
                            .join(' | ')}
                        </p>
                      )}
                    </div>

                    <div className="rounded-lg border border-white/[0.07] bg-[#080a0f] p-2.5 space-y-1">
                      <p className="text-[11px] font-medium text-zinc-400">
                        Análise anti-falso positivo
                      </p>
                      <ul className="space-y-1 text-[11px] text-zinc-300 leading-relaxed">
                        {cluster.falsePositiveReasons.map((reason, idx) => (
                          <li key={idx}>• {reason}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Expandable Raw Vote Trail */}
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIps((prev) => ({
                          ...prev,
                          [cluster.ip]: !prev[cluster.ip],
                        }))
                      }
                      className="text-[11px] text-zinc-400 hover:text-white inline-flex items-center gap-1"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          <span>Ocultar votos individuais ({cluster.votes.length})</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          <span>Ver {cluster.votes.length} voto(s) deste IP</span>
                        </>
                      )}
                    </button>

                    <span className="font-mono-tabular text-[10px] text-zinc-500">
                      {formatDateTimeShort(cluster.firstSeenAt)} →{' '}
                      {formatDateTimeShort(cluster.lastSeenAt)}
                    </span>
                  </div>

                  {isExpanded && (
                    <div className="overflow-x-auto rounded-lg border border-white/[0.06] bg-[#07080b]">
                      <table className="w-full text-left text-[11px]">
                        <thead>
                          <tr className="border-b border-white/[0.06] text-zinc-500">
                            <th className="py-1.5 px-2.5 font-medium">Quando</th>
                            <th className="py-1.5 px-2.5 font-medium">Confronto</th>
                            <th className="py-1.5 px-2.5 font-medium">Editor</th>
                            <th className="py-1.5 px-2.5 font-medium">SO / Navegador</th>
                            <th className="py-1.5 px-2.5 font-medium">Cookie / UUID</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05] text-zinc-300">
                          {cluster.votes.map((v, vIdx) => (
                            <tr key={`${v.voterIdShort}-${v.contestId}-${vIdx}`}>
                              <td className="py-1.5 px-2.5 font-mono-tabular whitespace-nowrap text-zinc-400">
                                {formatDateTimeShort(v.updatedAt)}
                              </td>
                              <td className="py-1.5 px-2.5 whitespace-nowrap">{v.contestLabel}</td>
                              <td className="py-1.5 px-2.5 font-medium text-white whitespace-nowrap">
                                {v.participantName}
                              </td>
                              <td className="py-1.5 px-2.5 whitespace-nowrap">
                                {v.osLabel} ·{' '}
                                <span className="text-amber-300">{v.browserFamily}</span>
                              </td>
                              <td className="py-1.5 px-2.5 font-mono-tabular text-zinc-400 whitespace-nowrap">
                                {v.voterIdShort}
                                {v.userUuid ? ` · ${v.userUuid.slice(0, 8)}` : ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Per-Editor Risk & Fairness Safeguards */}
      {dossier && dossier.editorAssessments.length > 0 && (
        <section className="space-y-3 pt-2 border-t border-white/[0.06]">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Painel por editor e salvaguardas anti-injustiça
              </h3>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Resume sinais estatísticos e mostra por que um competidor NÃO deve ser punido sem
                prova técnica consistente.
              </p>
            </div>
            <span className="font-mono-tabular text-[11px] text-zinc-500 shrink-0">
              {dossier.editorAssessments.length} competidor(es)
            </span>
          </div>

          <div className="space-y-2.5">
            {dossier.editorAssessments.map((ed) => (
              <div
                key={`${ed.contestId}-${ed.participantId}`}
                className="rounded-xl border border-white/[0.07] bg-[#0b0e14] p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold text-white">{ed.participantName}</span>
                    <span className="text-[11px] text-zinc-500">{ed.contestLabel}</span>
                    <SuspicionBadge level={ed.suspicionLevel} />
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular text-xs text-zinc-300">
                      {ed.totalVotes} voto(s) · {ed.sharePct}%
                    </span>
                    <button
                      type="button"
                      disabled={evaluating}
                      onClick={() => void handleEvaluateWithKroma(ed.participantId)}
                      className="min-h-[30px] px-2.5 rounded-lg border border-white/[0.1] hover:border-amber-400/50 text-[11px] font-medium text-zinc-200 hover:text-white transition-colors disabled:opacity-45 whitespace-nowrap"
                    >
                      Avaliar só este
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono-tabular text-[11px] text-zinc-400">
                  <span>Com IP: {ed.votesWithIp}</span>
                  <span>Multi-navegador: {ed.multiBrowserCollisionVotes}</span>
                  <span>IP dup. no duelo: {ed.sameContestDuplicateIpVotes}</span>
                  <span>Isolados: {ed.isolatedVotesPct}%</span>
                  <span>Pico 60s: {ed.peak60sVotes}</span>
                  <span>Chat UUIDs: {ed.linkedChatUserVotes}</span>
                </div>

                {ed.evidenceSummary.length > 0 && (
                  <p className="text-xs text-amber-200/90 leading-relaxed">
                    <span className="text-zinc-500 font-medium">Sinais: </span>
                    {ed.evidenceSummary.join(' · ')}
                  </p>
                )}

                <p className="text-[11px] text-emerald-300/90 leading-relaxed">
                  <span className="font-semibold">Salvaguarda: </span>
                  {ed.fairnessProtections.join(' ')}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
