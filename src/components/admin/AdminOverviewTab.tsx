import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clapperboard,
  Clock,
  Database,
  Download,
  Eye,
  EyeOff,
  Film,
  FlaskConical,
  GitBranch,
  KeyRound,
  Lock,
  Megaphone,
  Radio,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trophy,
  UploadCloud,
  UserPlus,
  Users,
  Vote,
  Wand2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { resolveFocusScope } from '../../server/votingFocusRotation';
import type {
  AdminDbCounts,
  AdminSystemStatus,
} from '../../services/adminApiClient';
import {
  applyTiebreakerWinner,
  autoAdvanceBracket,
  createTiebreakerMatchup,
  publishAllMatchupResults,
  saveChampionshipConfig,
  updateVotingFocusConfig,
} from '../../services/championshipService';
import {
  type FirestoreSnapshotSummary,
  downloadJsonBackup,
  exportFirestoreSnapshot,
  exportPostgresBackup,
  runFirestoreMigrationToPostgres,
} from '../../services/firestoreMigrationService';
import type {
  AdminAuditLog,
  ChampionshipConfig,
  Group,
  KnockoutStage,
  LiveAnnouncement,
  Matchup,
  MigrationReport,
  Participant,
  RegistrationRecord,
  VoteRecord,
} from '../../types/championship';
import {
  type DiagnosticAlert,
  buildAdminDiagnostics,
  buildRecentActivityFeed,
  buildUpcomingEvents,
} from '../../utils/adminDiagnostics';
import {
  type SmartNextAction,
  analyzeTournamentState,
} from '../../utils/smartTournament';
import {
  evaluateSeasonalSlotSchedule,
  mergeSeasonalGreetingsConfig,
  resolveActiveSeasonalGreeting,
} from '../../utils/seasonalGreetings';
import { getKnockoutStageLabel, getVotingStatusInfo } from '../../utils/votingRules';
import { AdminReminderCard } from './AdminReminderCard';
import {
  type AdminActionRunner,
  type AdminNavigateFn,
  type AdminStatsSummary,
  formatTimestamp,
} from './adminUtils';

interface AdminOverviewTabProps {
  dbConfigured: boolean;
  dbCounts?: AdminDbCounts;
  systemStatus?: AdminSystemStatus;
  config: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  onConfigConfirmed?: (cfg: ChampionshipConfig) => void;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  votes: VoteRecord[];
  votesByContest?: Record<string, Record<string, number>>;
  auditLogs?: AdminAuditLog[];
  announcements?: LiveAnnouncement[];
  registrations?: RegistrationRecord[];
  stats: AdminStatsSummary;
  registrationsCount: number;
  pendingRegistrationsCount: number;
  preRegistrationsCount: number;
  secretNewYearCount?: number;
  nowMs?: number;
  busyAction?: string | null;
  runAction: AdminActionRunner;
  onFocusOitavas?: () => void;
  onNavigateTab: AdminNavigateFn;
  onDataMigrated: () => Promise<void>;
}

function formatRelativeFromNow(targetMs: number, nowMs: number): string {
  const diffSec = Math.round((targetMs - nowMs) / 1000);
  const absSec = Math.abs(diffSec);
  if (absSec < 45) return diffSec >= 0 ? 'em instantes' : 'agora';
  const absMin = Math.round(absSec / 60);
  if (absMin < 60) return diffSec >= 0 ? `em ${absMin} min` : `há ${absMin} min`;
  const absHrs = Math.round(absMin / 60);
  if (absHrs < 24) return diffSec >= 0 ? `em ${absHrs} h` : `há ${absHrs} h`;
  const absDays = Math.round(absHrs / 24);
  return diffSec >= 0 ? `em ${absDays} d` : `há ${absDays} d`;
}

function formatEventClock(atMs: number): string {
  try {
    return new Date(atMs).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function AdminOverviewTab({
  dbConfigured,
  dbCounts,
  systemStatus,
  config,
  setConfigDraft,
  onConfigConfirmed,
  groups,
  matchups,
  participants,
  votes,
  votesByContest,
  auditLogs = [],
  announcements = [],
  registrations = [],
  stats,
  registrationsCount,
  pendingRegistrationsCount,
  preRegistrationsCount,
  secretNewYearCount = 0,
  nowMs: propNowMs,
  busyAction,
  runAction,
  onFocusOitavas,
  onNavigateTab,
  onDataMigrated,
}: AdminOverviewTabProps) {
  const [fallbackNowMs, setFallbackNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    if (typeof propNowMs === 'number') return;
    const timer = window.setInterval(() => setFallbackNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [propNowMs]);
  const effectiveNowMs = typeof propNowMs === 'number' ? propNowMs : fallbackNowMs;

  const realCount = participants.filter((p) => !p.isDemo).length;
  const publishedGroupsCount = groups.filter((g) => g.resultsPublished).length;
  const focusActive = Boolean(config.votingFocusEnabled ?? config.votingFocusMode);
  const focusScope = resolveFocusScope(config);
  const secretLimit = Math.max(1, Number(config.secretNewYearRegLimit) || 64);
  const teaserOn = Boolean(config.newYearTeaser?.enabled && config.newYearTeaser.level !== 'off');
  const stageCueLive = Boolean(config.liveStageCue?.active);
  const scheduledCuesCount = (config.scheduledStageCues || []).filter((c) => c.enabled).length;
  const isPreRegHidden = Boolean(config.preRegistrationHidden);

  // Merge exact server vote map with recentVotes fallback
  const effectiveVotesByContest = useMemo(() => {
    if (votesByContest && Object.keys(votesByContest).length > 0) return votesByContest;
    const map: Record<string, Record<string, number>> = {};
    for (const v of votes) {
      const cid = String(v.groupId || '');
      if (!cid) continue;
      if (!map[cid]) map[cid] = {};
      map[cid][v.participantId] = (map[cid][v.participantId] || 0) + 1;
    }
    return map;
  }, [votes, votesByContest]);

  const smart = useMemo(
    () =>
      analyzeTournamentState({
        config,
        groups,
        matchups,
        participants,
        votesByContest: effectiveVotesByContest,
        pendingRegistrationsCount,
      }),
    [config, groups, matchups, participants, effectiveVotesByContest, pendingRegistrationsCount],
  );

  // Coarse 30-second bucket keeps diagnostics/upcoming calculations light during 1s UI clock ticks
  const coarseNowMs = Math.floor(effectiveNowMs / 30_000) * 30_000;

  const diagnostics = useMemo(
    () =>
      buildAdminDiagnostics({
        config,
        groups,
        matchups,
        participants,
        votesByContest: effectiveVotesByContest,
        systemStatus,
        smart,
        nowMs: coarseNowMs,
        pendingRegistrationsCount,
      }),
    [
      config,
      groups,
      matchups,
      participants,
      effectiveVotesByContest,
      systemStatus,
      smart,
      coarseNowMs,
      pendingRegistrationsCount,
    ],
  );

  const upcomingEvents = useMemo(
    () =>
      buildUpcomingEvents({
        config,
        groups,
        matchups,
        nowMs: coarseNowMs,
        limit: 6,
      }),
    [config, groups, matchups, coarseNowMs],
  );

  const recentActivity = useMemo(
    () =>
      buildRecentActivityFeed({
        auditLogs,
        registrations,
        announcements,
        votes,
        participants,
        groups,
        matchups,
        limit: 8,
      }),
    [auditLogs, registrations, announcements, votes, participants, groups, matchups],
  );

  const matchupSummary = useMemo(() => {
    const regularMatchups = matchups.filter((m) => m.stage !== 'tiebreaker' && !m.id.startsWith('tb-'));
    const openMatchups = matchups.filter(
      (m) => getVotingStatusInfo(m, coarseNowMs).effectiveStatus === 'open',
    ).length;
    const finishedMatchups = regularMatchups.filter(
      (m) =>
        Boolean(m.winnerId) ||
        getVotingStatusInfo(m, coarseNowMs).effectiveStatus === 'closed',
    ).length;
    const publishedMatchups = regularMatchups.filter((m) => m.resultsPublished).length;
    return {
      totalRegular: regularMatchups.length,
      openMatchups,
      finishedMatchups,
      publishedMatchups,
    };
  }, [matchups, coarseNowMs]);

  const phaseStats = useMemo(() => {
    const participantById = new Map(participants.map((p) => [p.id, p]));
    const votesByContestId = new Map<string, number>();

    for (const [cid, counts] of Object.entries(effectiveVotesByContest)) {
      const sum = Object.values(counts).reduce((acc, n) => acc + (Number(n) || 0), 0);
      votesByContestId.set(cid, sum);
    }

    const findLeader = (contestIds: string[]): { label: string; votes: number } | null => {
      const totals = new Map<string, number>();
      for (const cid of contestIds) {
        const pMap = effectiveVotesByContest[cid];
        if (!pMap) continue;
        for (const [pid, count] of Object.entries(pMap)) {
          totals.set(pid, (totals.get(pid) || 0) + (Number(count) || 0));
        }
      }
      let bestPid = '';
      let bestVotes = 0;
      for (const [pid, count] of totals.entries()) {
        if (count > bestVotes) {
          bestPid = pid;
          bestVotes = count;
        }
      }
      if (!bestPid || bestVotes <= 0) return null;
      return {
        label: participantById.get(bestPid)?.name || bestPid,
        votes: bestVotes,
      };
    };

    const rows = smart.stages.map((st) => {
      const contestIds =
        st.key === 'groups'
          ? groups.map((g) => g.id)
          : matchups.filter((m) => m.stage === st.key).map((m) => m.id);
      const votesCount = contestIds.reduce((sum, id) => sum + (votesByContestId.get(id) || 0), 0);
      const targetTab: 'voting' | 'bracket' =
        st.key === 'groups' || st.key === 'round_of_16' ? 'voting' : 'bracket';
      const targetSub =
        st.key === 'groups' ? 'groups' : st.key === 'round_of_16' ? 'oitavas' : 'knockout';
      const openReal =
        st.key === 'groups'
          ? groups.filter((g) => getVotingStatusInfo(g, coarseNowMs).effectiveStatus === 'open')
              .length
          : matchups.filter(
              (m) =>
                m.stage === st.key &&
                getVotingStatusInfo(m, coarseNowMs).effectiveStatus === 'open',
            ).length;

      return {
        ...st,
        open: openReal,
        votesCount,
        avgVotes: st.total > 0 ? votesCount / st.total : 0,
        leader: findLeader(contestIds),
        targetTab,
        targetSub,
      };
    });

    const maxPhaseVotes = Math.max(1, ...rows.map((r) => r.votesCount));
    const totalOpen = rows.reduce((sum, r) => sum + r.open, 0);
    const totalPublished = rows.reduce((sum, r) => sum + r.published, 0);
    const totalContests = rows.reduce((sum, r) => sum + r.total, 0);
    const peakStage = rows.reduce<(typeof rows)[number] | null>(
      (best, cur) => (!best || cur.votesCount > best.votesCount ? cur : best),
      null,
    );

    return {
      rows: rows.map((r) => ({
        ...r,
        barRatio: r.votesCount / maxPhaseVotes,
      })),
      totalOpen,
      totalPublished,
      totalContests,
      peakStage: peakStage && peakStage.votesCount > 0 ? peakStage : null,
    };
  }, [effectiveVotesByContest, groups, matchups, participants, smart.stages, coarseNowMs]);

  const [scanningFirestore, setScanningFirestore] = useState(false);
  const [migratingPg, setMigratingPg] = useState(false);
  const [exportingPg, setExportingPg] = useState(false);
  const [snapshotSummary, setSnapshotSummary] = useState<FirestoreSnapshotSummary | null>(null);
  const [migrationReport, setMigrationReport] = useState<MigrationReport | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  const handleAutoAdvanceAll = (syncFocus = true) => {
    void runAction(
      'smart-auto-advance',
      async () => {
        const res = await autoAdvanceBracket({ syncFocus });
        if (res.config) {
          if (onConfigConfirmed) onConfigConfirmed(res.config);
          else setConfigDraft(res.config);
        }
      },
      'Chaveamento, histórico de etapas e foco atualizados automaticamente!',
    );
  };

  const handleSyncFocusToActive = () => {
    void runAction(
      'smart-sync-focus',
      async () => {
        const saved = await updateVotingFocusConfig({
          votingFocusEnabled: true,
          votingFocusMode: true,
          votingFocusScope: smart.recommendedFocusScope,
          votingFocusGroupId: smart.recommendedFocusTargetId,
        });
        if (onConfigConfirmed) onConfigConfirmed(saved);
        else setConfigDraft(saved);
      },
      `Foco da Home sincronizado para ${smart.activePhaseLabel}!`,
    );
  };

  const handleExecuteSmartAction = (act: SmartNextAction) => {
    if (act.kind === 'auto_advance') {
      handleAutoAdvanceAll(true);
      return;
    }
    if (
      act.kind === 'apply_tiebreaker' &&
      act.tiebreakerId &&
      act.matchupId &&
      act.winnerId
    ) {
      void runAction(
        act.id,
        async () => {
          await applyTiebreakerWinner({
            tiebreakerId: act.tiebreakerId!,
            sourceMatchupId: act.matchupId!,
            winnerId: act.winnerId!,
          });
        },
        `Vencedor do desempate aplicado e avançado automaticamente!`,
      );
      return;
    }
    if (act.kind === 'create_tiebreaker' && act.participantAId && act.participantBId) {
      void runAction(
        act.id,
        async () => {
          await createTiebreakerMatchup({
            participantAId: act.participantAId!,
            participantBId: act.participantBId!,
            durationMinutes: 5,
            label: act.label,
          });
        },
        `Desempate relâmpago (5 min) criado e aberto no site!`,
      );
      return;
    }
    if (act.kind === 'publish_stage' && act.stage) {
      const targetStage: KnockoutStage = act.stage;
      void runAction(
        act.id,
        async () => {
          await publishAllMatchupResults({ stage: targetStage, publish: true });
        },
        `${getKnockoutStageLabel(targetStage)} publicada (%) com avanço automático!`,
      );
      return;
    }
    if (act.kind === 'sync_focus') {
      handleSyncFocusToActive();
      return;
    }
    if (act.targetTab) {
      onNavigateTab(act.targetTab, act.targetSub);
    }
  };

  const handleScanFirestore = async () => {
    setScanningFirestore(true);
    setMigrationError(null);
    try {
      const snap = await exportFirestoreSnapshot();
      setSnapshotSummary(snap);
    } catch (err) {
      setMigrationError(
        err instanceof Error
          ? err.message
          : 'Não foi possível ler as coleções do Firestore atual.',
      );
    } finally {
      setScanningFirestore(false);
    }
  };

  const handleRunMigration = async () => {
    if (!snapshotSummary) return;
    if (snapshotSummary.collectionErrors.length > 0) {
      setMigrationError(
        `Migração bloqueada: ${snapshotSummary.collectionErrors.length} coleção(ões) retornaram erro de leitura do Firestore.`,
      );
      return;
    }
    setMigratingPg(true);
    setMigrationError(null);
    try {
      const report = await runFirestoreMigrationToPostgres(snapshotSummary.snapshot);
      setMigrationReport(report);
      await onDataMigrated();
    } catch (err) {
      setMigrationError(
        err instanceof Error
          ? err.message
          : 'Erro ao gravar os dados migrados no PostgreSQL.',
      );
    } finally {
      setMigratingPg(false);
    }
  };

  const handleExportPostgresBackup = async () => {
    setExportingPg(true);
    setMigrationError(null);
    try {
      const backup = await exportPostgresBackup();
      downloadJsonBackup('campjp-postgres-backup', backup);
    } catch (err) {
      setMigrationError(
        err instanceof Error ? err.message : 'Erro ao exportar backup do PostgreSQL.',
      );
    } finally {
      setExportingPg(false);
    }
  };

  const handleTogglePreRegistrationVisibility = async () => {
    const nextHidden = !isPreRegHidden;
    await runAction(
      'toggle-pre-reg-hidden',
      async () => {
        const saved = await saveChampionshipConfig({
          ...config,
          preRegistrationHidden: nextHidden,
        });
        setConfigDraft(saved);
      },
      nextHidden
        ? `Pré-Inscrição de Ano Novo OCULTADA do site público. Os ${preRegistrationsCount} registros continuam salvos no banco.`
        : 'Pré-Inscrição de Ano Novo reexibida no site público.',
    );
  };

  const readyToAdvanceTotal =
    smart.pendingAutoAdvances.length + smart.pendingWinnerInferences.length;
  const topSmartActions = smart.recommendedActions.slice(0, 4);

  const criticalDiagnosticsCount = diagnostics.filter((d) => d.severity === 'critical').length;
  const warningDiagnosticsCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const visibleDiagnostics = diagnostics.slice(0, 6);

  const diagnosticCategoryLabel: Record<DiagnosticAlert['category'], string> = {
    inconsistencia: 'Inconsistência',
    configuracao: 'Configuração',
    sincronizacao: 'Sincronização',
    pendencia: 'Pendência',
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* 1. Smart Executive Briefing & Primary Context-Aware Action */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-1">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-400">
            <span className="font-medium text-zinc-200">
              {config.edition || 'Edição Oficial'}
            </span>
            <span aria-hidden="true" className="text-zinc-700">·</span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  smart.activePhase === 'completed'
                    ? 'bg-amber-400'
                    : smart.exactTies.length > 0 || criticalDiagnosticsCount > 0
                      ? 'bg-rose-400'
                      : 'bg-emerald-400'
                }`}
              />
              Fase atual: {smart.activePhaseLabel}
            </span>
            {stageCueLive && (
              <>
                <span aria-hidden="true" className="text-zinc-700">·</span>
                <span className="font-semibold text-emerald-400">Telão no ar</span>
              </>
            )}
            {criticalDiagnosticsCount > 0 && (
              <>
                <span aria-hidden="true" className="text-zinc-700">·</span>
                <span className="font-semibold text-rose-300 font-mono-tabular">
                  {criticalDiagnosticsCount} crítico{criticalDiagnosticsCount === 1 ? '' : 's'}
                </span>
              </>
            )}
          </div>
          <h1 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-white leading-tight">
            {smart.champion
              ? `Campeão: ${smart.champion.name}`
              : config.tournamentFormat === '64_8x8'
                ? 'Operação 64 vagas'
                : 'Central inteligente'}
          </h1>
          <p className="text-xs sm:text-[13px] text-zinc-400">
            Foco na Home:{' '}
            <span
              className={`font-medium ${smart.focusOutOfSync ? 'text-amber-300' : 'text-zinc-200'}`}
            >
              {focusActive
                ? focusScope === 'groups'
                  ? 'Fase de Grupos'
                  : getKnockoutStageLabel(focusScope as KnockoutStage)
                : 'Todos os grupos'}
              {smart.focusOutOfSync ? ' (fora de sincronia)' : ''}
            </span>
            {smart.exactTies.length > 0 && (
              <>
                <span aria-hidden="true" className="mx-2 text-zinc-700">·</span>
                <span className="text-rose-300 font-semibold">
                  {smart.exactTies.length} empate{smart.exactTies.length === 1 ? '' : 's'} pendente
                  {smart.exactTies.length === 1 ? '' : 's'}
                </span>
              </>
            )}
            {smart.activeTiebreakersCount > 0 && (
              <>
                <span aria-hidden="true" className="mx-2 text-zinc-700">·</span>
                <span className="text-emerald-300 font-semibold">
                  {smart.activeTiebreakersCount} desempate
                  {smart.activeTiebreakersCount === 1 ? '' : 's'} ao vivo
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
          {readyToAdvanceTotal > 0 ? (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => handleAutoAdvanceAll(true)}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold whitespace-nowrap disabled:opacity-45 transition-colors shadow-[0_0_24px_-8px_rgba(251,191,36,0.65)]"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>
                {busyAction === 'smart-auto-advance'
                  ? 'Completando…'
                  : `Auto-completar (${readyToAdvanceTotal})`}
              </span>
            </button>
          ) : smart.focusOutOfSync ? (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={handleSyncFocusToActive}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold whitespace-nowrap disabled:opacity-45 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Focar {smart.activePhaseLabel}</span>
            </button>
          ) : onFocusOitavas && smart.activePhase === 'round_of_16' ? (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={onFocusOitavas}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-semibold whitespace-nowrap disabled:opacity-45 transition-colors"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>Focar Oitavas</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => handleAutoAdvanceAll(false)}
              className="min-h-[40px] inline-flex items-center gap-2 px-3.5 rounded-xl border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 font-semibold whitespace-nowrap disabled:opacity-45 transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5 text-amber-400" />
              <span>
                {busyAction === 'smart-auto-advance' ? 'Sincronizando…' : 'Sincronizar fases'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigateTab('broadcast')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border font-medium whitespace-nowrap transition-colors ${
              stageCueLive
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
                : 'border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100'
            }`}
          >
            <Clapperboard className="w-3.5 h-3.5" />
            <span>Telão ({scheduledCuesCount})</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('ai')}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-white/[0.1] bg-white/[0.04] hover:border-amber-400/40 hover:bg-amber-400/[0.08] text-zinc-100 font-medium whitespace-nowrap transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Kroma</span>
          </button>
        </div>
      </section>

      {/* 2. Flat 4-Column Command KPI Strip */}
      <section
        aria-label="Indicadores principais do campeonato"
        className="rounded-2xl border border-white/[0.08] bg-[#0c0e13] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-white/[0.07] overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onNavigateTab('participants', 'registrations')}
          className="p-4 sm:p-5 text-left hover:bg-white/[0.025] transition-colors space-y-1.5"
        >
          <p className="text-xs font-medium text-zinc-400">Participantes</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {realCount.toLocaleString('pt-BR')}
          </p>
          <p className="text-[11px] font-mono-tabular text-zinc-500">
            {pendingRegistrationsCount} pendente{pendingRegistrationsCount === 1 ? '' : 's'} ·{' '}
            {smart.missingVideoCount} sem vídeo
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('voting', 'votes')}
          className="p-4 sm:p-5 text-left hover:bg-white/[0.025] transition-colors space-y-1.5"
        >
          <p className="text-xs font-medium text-zinc-400">Total de votos</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {stats.totalVotes.toLocaleString('pt-BR')}
          </p>
          <p className="text-[11px] font-mono-tabular text-amber-400/90 truncate">
            {stats.topParticipant && stats.topParticipant.votes > 0
              ? `Líder: ${stats.topParticipant.participant.name}`
              : `${publishedGroupsCount}/${groups.length} grupos pub.`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('bracket', 'knockout')}
          className="p-4 sm:p-5 text-left hover:bg-white/[0.025] transition-colors space-y-1.5"
        >
          <p className="text-xs font-medium text-zinc-400">Em andamento</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold tracking-tight text-emerald-400">
            {matchupSummary.openMatchups}
          </p>
          <p className="text-[11px] font-mono-tabular text-zinc-500">
            {phaseStats.totalOpen} etapa{phaseStats.totalOpen === 1 ? '' : 's'} aberta
            {phaseStats.totalOpen === 1 ? '' : 's'} · {readyToAdvanceTotal} pronta
            {readyToAdvanceTotal === 1 ? '' : 's'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('bracket', 'knockout')}
          className="p-4 sm:p-5 text-left hover:bg-white/[0.025] transition-colors space-y-1.5"
        >
          <p className="text-xs font-medium text-zinc-400">Finalizados</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {matchupSummary.finishedMatchups}
            <span className="text-base font-semibold text-zinc-500">
              /{matchupSummary.totalRegular}
            </span>
          </p>
          <p className="text-[11px] font-mono-tabular text-zinc-500">
            {matchupSummary.publishedMatchups} publicado{matchupSummary.publishedMatchups === 1 ? '' : 's'} (%)
          </p>
        </button>
      </section>

      {/* 3. Interactive Visual Tournament Pipeline */}
      <section
        aria-label="Linha de progresso inteligente das fases"
        className="rounded-2xl border border-white/[0.08] bg-[#0c0e13] p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <GitBranch className="w-3.5 h-3.5 text-amber-400" />
            <span className="font-display font-bold text-white">Progresso das Fases</span>
          </div>
          <span className="text-[11px] font-mono-tabular text-zinc-500">
            Clique em uma etapa para abrir direto
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
          {smart.stages.map((st) => {
            const isActive = smart.activePhase === st.key;
            const targetTab: 'voting' | 'bracket' =
              st.key === 'groups' || st.key === 'round_of_16' ? 'voting' : 'bracket';
            const targetSub =
              st.key === 'groups' ? 'groups' : st.key === 'round_of_16' ? 'oitavas' : 'knockout';
            const statusText =
              st.status === 'tie'
                ? `${st.tied} empate${st.tied === 1 ? '' : 's'}`
                : st.status === 'live'
                  ? `${st.open} aberta${st.open === 1 ? '' : 's'}`
                  : st.status === 'completed'
                    ? 'Concluída'
                    : st.status === 'ready'
                      ? `${st.filled}/${st.total} prontos`
                      : 'Aguardando';
            const barColor =
              st.status === 'tie'
                ? 'bg-rose-400'
                : st.status === 'live'
                  ? 'bg-emerald-400'
                  : st.status === 'completed'
                    ? 'bg-amber-400'
                    : 'bg-zinc-600';

            return (
              <button
                key={st.key}
                type="button"
                onClick={() => onNavigateTab(targetTab, targetSub)}
                className={`text-left rounded-xl border p-3 transition-all space-y-2 hover:bg-white/[0.04] ${
                  isActive
                    ? 'border-amber-400/55 bg-amber-400/[0.06]'
                    : st.status === 'tie'
                      ? 'border-rose-500/45 bg-rose-500/[0.05]'
                      : 'border-white/[0.07] bg-white/[0.015]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xs font-bold text-white truncate">
                    {st.shortLabel}
                  </span>
                  <span className="font-mono-tabular text-[11px] font-bold text-zinc-300 shrink-0">
                    {st.decided}/{st.total}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
                  <div
                    style={{
                      transform: `scaleX(${
                        st.completionPct > 0
                          ? Math.max(0.06, st.completionPct / 100)
                          : st.filled > 0
                            ? 0.08
                            : 0
                      })`,
                      transformOrigin: 'left',
                    }}
                    className={`h-full w-full rounded-full transition-transform duration-300 ${barColor}`}
                  />
                </div>
                <div className="flex items-center justify-between gap-1 text-[10.5px]">
                  <span
                    className={`truncate font-medium ${
                      st.status === 'tie'
                        ? 'text-rose-300'
                        : st.status === 'live'
                          ? 'text-emerald-300'
                          : st.status === 'completed'
                            ? 'text-amber-300'
                            : 'text-zinc-500'
                    }`}
                  >
                    {statusText}
                  </span>
                  {st.published > 0 && st.published < st.total && (
                    <span className="font-mono-tabular text-zinc-500 shrink-0">
                      {st.published} pub
                    </span>
                  )}
                </div>
              </button>
            );
          })}

          {/* Champion Slot */}
          <button
            type="button"
            onClick={() => onNavigateTab('bracket', 'knockout')}
            className={`text-left rounded-xl border p-3 transition-all space-y-2 hover:bg-white/[0.04] ${
              smart.champion
                ? 'border-amber-400/65 bg-amber-400/[0.1]'
                : 'border-white/[0.07] bg-white/[0.015]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-xs font-bold text-white truncate">Campeão</span>
              <Trophy
                className={`w-3.5 h-3.5 shrink-0 ${smart.champion ? 'text-amber-400' : 'text-zinc-600'}`}
              />
            </div>
            <p
              className={`text-xs font-bold truncate ${smart.champion ? 'text-amber-200' : 'text-zinc-500'}`}
            >
              {smart.champion ? smart.champion.name : 'A definir'}
            </p>
            <p className="text-[10.5px] text-zinc-500">
              {smart.champion ? 'Coroado na Final' : 'Aguardando Grande Final'}
            </p>
          </button>
        </div>
      </section>

      {/* 4. Smart "O que fazer agora" + Diagnostics & System Health */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-7 rounded-2xl border border-white/[0.08] bg-[#0c0e13] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Wand2 className="w-4 h-4 text-amber-400 shrink-0" />
              <div>
                <h2 className="font-display text-sm sm:text-base font-bold text-white">
                  O que fazer agora
                </h2>
                <p className="text-[11px] text-zinc-500">
                  Sugestões calculadas sobre votos e duelos reais — nada crítico roda sem seu clique
                </p>
              </div>
            </div>
            {smart.recommendedActions.length > 0 && (
              <span className="font-mono-tabular text-xs font-semibold text-amber-300 shrink-0">
                {smart.recommendedActions.length} aç{smart.recommendedActions.length === 1 ? 'ão' : 'ões'}
              </span>
            )}
          </div>

          {topSmartActions.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-emerald-400/85 mx-auto" />
              <p className="font-display text-sm font-bold text-white">
                Tudo sincronizado e em dia
              </p>
              <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                Nenhuma vaga travada, nenhum empate pendente e todas as etapas encerradas estão
                organizadas.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {topSmartActions.map((act) => {
                const iconClass =
                  act.tone === 'rose'
                    ? 'text-rose-400 bg-rose-500/12 border-rose-500/30'
                    : act.tone === 'emerald'
                      ? 'text-emerald-400 bg-emerald-500/12 border-emerald-500/30'
                      : act.tone === 'amber'
                        ? 'text-amber-300 bg-amber-400/12 border-amber-400/30'
                        : 'text-zinc-300 bg-white/[0.05] border-white/[0.1]';
                const btnClass =
                  act.tone === 'rose'
                    ? 'bg-rose-500 hover:bg-rose-400 text-white'
                    : act.tone === 'emerald'
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-zinc-950'
                      : act.tone === 'amber'
                        ? 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
                        : 'border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.09] text-zinc-100';

                return (
                  <div
                    key={act.id}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center shrink-0 mt-0.5 ${iconClass}`}
                      >
                        {act.kind === 'create_tiebreaker' || act.kind === 'apply_tiebreaker' ? (
                          <Scale className="w-4 h-4" />
                        ) : act.kind === 'auto_advance' ? (
                          <Wand2 className="w-4 h-4" />
                        ) : act.kind === 'publish_stage' ? (
                          <Eye className="w-4 h-4" />
                        ) : (
                          <ArrowRight className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs sm:text-[13px] font-bold text-white leading-snug">
                          {act.title}
                        </p>
                        <p className="text-[11.5px] text-zinc-400 leading-relaxed">
                          {act.description}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => handleExecuteSmartAction(act)}
                      className={`min-h-[38px] px-3.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors disabled:opacity-45 ${btnClass}`}
                    >
                      {busyAction === act.id ||
                      (act.kind === 'auto_advance' && busyAction === 'smart-auto-advance')
                        ? 'Executando…'
                        : act.ctaLabel}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Operational Diagnostics & Integrity Alerts */}
        <section className="xl:col-span-5 rounded-2xl border border-white/[0.08] bg-[#0c0e13] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldAlert
                className={`w-4 h-4 shrink-0 ${
                  criticalDiagnosticsCount > 0
                    ? 'text-rose-400'
                    : warningDiagnosticsCount > 0
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              />
              <div>
                <h2 className="font-display text-sm sm:text-base font-bold text-white">
                  Diagnóstico &amp; Saúde
                </h2>
                <p className="text-[11px] text-zinc-500">
                  Inconsistências, configurações e sincronização em tempo real
                </p>
              </div>
            </div>
            <span
              className={`font-mono-tabular text-[11px] font-semibold shrink-0 ${
                criticalDiagnosticsCount > 0
                  ? 'text-rose-300'
                  : warningDiagnosticsCount > 0
                    ? 'text-amber-300'
                    : 'text-emerald-400'
              }`}
            >
              {diagnostics.length === 0 ? 'OK' : `${diagnostics.length} alerta${diagnostics.length === 1 ? '' : 's'}`}
            </span>
          </div>

          {visibleDiagnostics.length === 0 ? (
            <div className="p-7 text-center space-y-2">
              <ShieldCheck className="w-7 h-7 text-emerald-400/85 mx-auto" />
              <p className="font-display text-sm font-bold text-white">Integridade verificada</p>
              <p className="text-xs text-zinc-500 max-w-xs mx-auto">
                Sem inconsistências nos confrontos, configurações completas e foco sincronizado.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {visibleDiagnostics.map((alert) => {
                const dotColor =
                  alert.severity === 'critical'
                    ? 'bg-rose-400'
                    : alert.severity === 'warning'
                      ? 'bg-amber-400'
                      : 'bg-sky-400';
                const labelColor =
                  alert.severity === 'critical'
                    ? 'text-rose-300'
                    : alert.severity === 'warning'
                      ? 'text-amber-300'
                      : 'text-sky-300';
                return (
                  <button
                    key={alert.id}
                    type="button"
                    onClick={() => onNavigateTab(alert.targetTab, alert.targetSub)}
                    className="w-full px-5 py-3.5 text-left hover:bg-white/[0.025] transition-colors flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${dotColor}`} />
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-semibold text-zinc-100 leading-snug">
                          {alert.title}
                        </p>
                        <p className="text-[11px] text-zinc-400 leading-relaxed">
                          {alert.description}
                        </p>
                        <span className={`text-[10.5px] font-medium block pt-0.5 ${labelColor}`}>
                          {diagnosticCategoryLabel[alert.category]}
                        </span>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-zinc-600 shrink-0 mt-1" />
                  </button>
                );
              })}
              {diagnostics.length > visibleDiagnostics.length && (
                <div className="px-5 py-2.5 text-[11px] font-mono-tabular text-zinc-500">
                  + {diagnostics.length - visibleDiagnostics.length} alerta(s) adicional(is) — peça auditoria à Kroma
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* 4b. Upcoming Scheduled Events + Recent Activity Feed */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-5 rounded-2xl border border-white/[0.08] bg-[#0c0e13] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="w-4 h-4 text-zinc-400 shrink-0" />
              <h2 className="font-display text-sm sm:text-base font-bold text-white">
                Próximos eventos
              </h2>
            </div>
            <span className="font-mono-tabular text-[11px] text-zinc-500">
              {upcomingEvents.length}
            </span>
          </div>

          {upcomingEvents.length === 0 ? (
            <div className="p-7 text-center space-y-1.5">
              <CalendarClock className="w-6 h-6 text-zinc-600 mx-auto" />
              <p className="text-xs font-medium text-zinc-300">Nenhum evento agendado</p>
              <p className="text-[11px] text-zinc-500">
                Agende aberturas, fechamentos ou telões programados nas abas operacionais.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {upcomingEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onNavigateTab(ev.targetTab, ev.targetSub)}
                  className="w-full px-5 py-3.5 text-left hover:bg-white/[0.025] transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-zinc-100 truncate">{ev.label}</p>
                    <p className="text-[11px] text-zinc-500 truncate">
                      {ev.sublabel} · {formatEventClock(ev.atMs)}
                    </p>
                  </div>
                  <span className="font-mono-tabular text-[11px] font-semibold text-amber-300 whitespace-nowrap shrink-0">
                    {formatRelativeFromNow(ev.atMs, coarseNowMs)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="xl:col-span-7 rounded-2xl border border-white/[0.08] bg-[#0c0e13] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Activity className="w-4 h-4 text-zinc-400 shrink-0" />
              <h2 className="font-display text-sm sm:text-base font-bold text-white">
                Atividade recente
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('settings', 'sistema')}
              className="text-xs font-medium text-zinc-400 hover:text-amber-300 transition-colors whitespace-nowrap"
            >
              Ver auditoria
            </button>
          </div>

          {recentActivity.length === 0 ? (
            <div className="p-7 text-center space-y-1.5">
              <Activity className="w-6 h-6 text-zinc-600 mx-auto" />
              <p className="text-xs font-medium text-zinc-300">Sem registros recentes</p>
              <p className="text-[11px] text-zinc-500">
                Ações administrativas, votos, inscrições e avisos aparecem aqui automaticamente.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {recentActivity.map((item) => {
                const Icon =
                  item.kind === 'vote'
                    ? Vote
                    : item.kind === 'registration'
                      ? UserPlus
                      : item.kind === 'announcement'
                        ? Megaphone
                        : ShieldCheck;
                const iconTone =
                  item.kind === 'vote'
                    ? 'text-emerald-400'
                    : item.kind === 'registration'
                      ? 'text-sky-400'
                      : item.kind === 'announcement'
                        ? 'text-amber-400'
                        : 'text-zinc-300';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigateTab(item.targetTab, item.targetSub)}
                    className="w-full px-5 py-3 text-left hover:bg-white/[0.025] transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${iconTone}`} />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-zinc-100 truncate">{item.title}</p>
                        <p className="text-[11px] text-zinc-500 truncate">{item.detail}</p>
                      </div>
                    </div>
                    <span className="font-mono-tabular text-[11px] text-zinc-500 whitespace-nowrap shrink-0">
                      {formatRelativeFromNow(item.timestampMs, coarseNowMs)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 4. Asymmetric Operational Grid: Phase Ledger + Quick Shortcuts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-8 rounded-2xl border border-white/[0.08] bg-[#0c0e13] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm sm:text-base font-bold text-white">
                Desempenho por fase
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Participação real por etapa direta do banco PostgreSQL
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono-tabular text-zinc-400">
              <span>
                <strong className="text-zinc-200">{phaseStats.totalPublished}</strong>/
                {phaseStats.totalContests} publicadas
              </span>
              {phaseStats.peakStage && (
                <span className="text-amber-400 hidden sm:inline">
                  Pico: {phaseStats.peakStage.shortLabel}
                </span>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[540px]">
              <thead className="border-b border-white/[0.06] text-[11px] text-zinc-500 bg-white/[0.015]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Etapa</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Volume</th>
                  <th className="px-3 py-2.5 font-medium text-right">Votos</th>
                  <th className="px-3 py-2.5 font-medium text-right">Média</th>
                  <th className="px-5 py-2.5 font-medium text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {phaseStats.rows.map((row) => {
                  const isPeak = phaseStats.peakStage?.key === row.key;
                  return (
                    <tr key={row.key} className="hover:bg-white/[0.025] transition-colors">
                      <td className="px-5 py-3">
                        <div className="min-w-0">
                          <span className="font-semibold text-zinc-100 block truncate">
                            {row.label}
                          </span>
                          <span className="text-[11px] text-zinc-500 block truncate">
                            {row.leader
                              ? `Líder: ${row.leader.label}`
                              : `${row.filled}/${row.total} preenchida${row.total === 1 ? '' : 's'}`}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {row.tied > 0 ? (
                          <span className="text-rose-300 font-semibold font-mono-tabular">
                            {row.tied} empate{row.tied === 1 ? '' : 's'}
                          </span>
                        ) : row.open > 0 ? (
                          <span className="text-emerald-400 font-medium font-mono-tabular">
                            {row.open} aberta{row.open === 1 ? '' : 's'}
                          </span>
                        ) : row.scheduled > 0 ? (
                          <span className="text-amber-300 font-medium font-mono-tabular">
                            {row.scheduled} agend.
                          </span>
                        ) : (
                          <span className="text-zinc-500 font-mono-tabular">
                            {row.decided}/{row.total} dec.
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 w-36">
                        <div className="h-1.5 w-full bg-white/[0.06] rounded-full overflow-hidden">
                          <div
                            style={{
                              transform: `scaleX(${row.votesCount > 0 ? Math.max(0.04, row.barRatio) : 0})`,
                              transformOrigin: 'left',
                            }}
                            className={`h-full w-full rounded-full transition-transform duration-300 ${
                              isPeak ? 'bg-amber-400' : 'bg-zinc-400/80'
                            }`}
                          />
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono-tabular font-semibold text-white whitespace-nowrap">
                        {row.votesCount}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-tabular text-zinc-400 whitespace-nowrap">
                        {row.avgVotes.toFixed(1)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onNavigateTab(row.targetTab, row.targetSub)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-amber-300 transition-colors"
                        >
                          <span>Abrir</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="xl:col-span-4 rounded-2xl border border-white/[0.08] bg-[#0c0e13] overflow-hidden text-xs">
          <div className="px-5 py-4 border-b border-white/[0.07]">
            <h2 className="font-display text-sm sm:text-base font-bold text-white">
              Atalhos rápidos
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">Ações frequentes do organizador</p>
          </div>

          <div className="divide-y divide-white/[0.06]">
            <div className="px-5 py-3.5 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-zinc-100">Pré-inscrição Ano Novo</p>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  {preRegistrationsCount} salva(s) ·{' '}
                  <span className={isPreRegHidden ? 'text-emerald-400' : 'text-amber-300'}>
                    {isPreRegHidden ? 'Oculta no site' : 'Visível no site'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleTogglePreRegistrationVisibility()}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-lg font-semibold shrink-0 transition-colors disabled:opacity-45 ${
                  isPreRegHidden
                    ? 'border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200'
                    : 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
                }`}
              >
                {isPreRegHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>
                  {busyAction === 'toggle-pre-reg-hidden'
                    ? 'Salvando…'
                    : isPreRegHidden
                      ? 'Exibir'
                      : 'Ocultar'}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab('participants', 'videos_oitavas')}
              className="w-full px-5 py-3.5 hover:bg-white/[0.03] flex items-center justify-between gap-3 text-left transition-colors"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Film className="w-4 h-4 text-zinc-400 shrink-0" />
                <span className="min-w-0">
                  <span className="font-medium text-zinc-100 block truncate">
                    Edits por Fase
                  </span>
                  <span className="text-[11px] font-mono-tabular text-zinc-500 block">
                    {smart.missingVideoCount} sem vídeo
                  </span>
                </span>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('participants', 'registrations')}
              className="w-full px-5 py-3.5 hover:bg-white/[0.03] flex items-center justify-between gap-3 text-left transition-colors"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Users className="w-4 h-4 text-zinc-400 shrink-0" />
                <span className="min-w-0">
                  <span className="font-medium text-zinc-100 block truncate">Inscrições</span>
                  <span className="text-[11px] font-mono-tabular text-zinc-500 block">
                    {pendingRegistrationsCount} pendentes · {registrationsCount} totais
                  </span>
                </span>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('voting', 'tools')}
              className="w-full px-5 py-3.5 hover:bg-white/[0.03] flex items-center justify-between gap-3 text-left transition-colors"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <FlaskConical className="w-4 h-4 text-zinc-400 shrink-0" />
                <span className="min-w-0">
                  <span className="font-medium text-zinc-100 block truncate">Simulador 5s</span>
                  <span className="text-[11px] text-zinc-500 block">
                    Testar votação e cronômetro
                  </span>
                </span>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('kroma-hq')}
              className="w-full px-5 py-3.5 hover:bg-white/[0.03] flex items-center justify-between gap-3 text-left transition-colors"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="min-w-0">
                  <span className="font-medium text-zinc-100 block truncate">Kroma HQ</span>
                  <span className="text-[11px] text-zinc-500 block">
                    Cota, memórias, logs e permissões
                  </span>
                </span>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('themes')}
              className="w-full px-5 py-3.5 hover:bg-white/[0.03] flex items-center justify-between gap-3 text-left transition-colors"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <BarChart2 className="w-4 h-4 text-zinc-400 shrink-0" />
                <span className="min-w-0">
                  <span className="font-medium text-zinc-100 block truncate">Estúdio de Temas</span>
                  <span className="text-[11px] text-zinc-500 block">
                    Criar e gerenciar temas do site
                  </span>
                </span>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
            </button>
          </div>
        </section>
      </div>

      {/* 5. Secondary 2-Column Operational Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-7 rounded-2xl border border-white/[0.08] bg-[#0c0e13] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm sm:text-base font-bold text-white">
                Votos por grupo
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Distribuição acumulada na fase de grupos
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('voting', 'votes')}
              className="text-xs font-medium text-zinc-400 hover:text-amber-300 inline-flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <span>Ver votos</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="p-5 space-y-3">
            {groups.map((g) => {
              const count = stats.votesByGroup.get(g.id) || 0;
              const ratio = count / Math.max(1, stats.maxGroupVotes);
              return (
                <div key={g.id} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <span className="col-span-3 sm:col-span-2 font-medium text-zinc-300 truncate">
                    {g.name}
                  </span>
                  <div className="col-span-7 sm:col-span-8 h-1.5 bg-white/[0.06] rounded-full overflow-hidden">
                    <div
                      style={{
                        transform: `scaleX(${count > 0 ? Math.max(0.03, ratio) : 0})`,
                        transformOrigin: 'left',
                      }}
                      className="h-full w-full rounded-full bg-amber-400/90 transition-transform duration-300"
                    />
                  </div>
                  <span className="col-span-2 text-right font-mono-tabular font-semibold text-zinc-200">
                    {count}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-2xl border border-white/[0.08] bg-[#0c0e13] overflow-hidden text-xs">
          <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarClock className="w-4 h-4 text-zinc-400 shrink-0" />
              <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
                Ano Novo, Festas &amp; 64 Vagas
              </h2>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              Protegido
            </span>
          </div>

          {(() => {
            const greetings = mergeSeasonalGreetingsConfig(config.seasonalGreetings);
            const activeHoliday = resolveActiveSeasonalGreeting(greetings, effectiveNowMs);
            const xmasState = evaluateSeasonalSlotSchedule(greetings.christmas, effectiveNowMs);
            const nyState = evaluateSeasonalSlotSchedule(greetings.newYear, effectiveNowMs);
            const scheduledHolidayCount = [xmasState, nyState].filter(
              (s) => s === 'active' || s === 'scheduled',
            ).length;
            return (
              <div className="divide-y divide-white/[0.06]">
                <div className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-zinc-100">Estrutura 64 vagas (8×8)</p>
                    <p className="text-[11px] text-zinc-500">
                      Edição atual intacta até ativação manual
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      config.tournamentFormat === '64_8x8' || config.prep64Staged
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                    }`}
                  >
                    {config.tournamentFormat === '64_8x8'
                      ? 'Ativa'
                      : config.prep64Staged
                        ? 'Pré-aquecida'
                        : 'Pronta'}
                  </span>
                </div>

                <div className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-zinc-100">Mensagens Natal &amp; Ano Novo</p>
                    <p className="text-[11px] text-zinc-500">
                      Banners automáticos com data e horário
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      activeHoliday
                        ? 'text-emerald-400'
                        : scheduledHolidayCount > 0
                          ? 'text-amber-300'
                          : 'text-zinc-500'
                    }`}
                  >
                    {activeHoliday
                      ? `${activeHoliday.kind === 'christmas' ? 'Natal' : 'Ano Novo'} no ar`
                      : scheduledHolidayCount > 0
                        ? `${scheduledHolidayCount} agendada(s)`
                        : 'Opcional'}
                  </span>
                </div>

                <div className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-zinc-100">Spoilers na página inicial</p>
                    <p className="text-[11px] text-zinc-500">Sem vazar 64 vagas ou 16-avos</p>
                  </div>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      teaserOn ? 'text-emerald-400' : 'text-zinc-500'
                    }`}
                  >
                    {teaserOn ? 'Ativo' : 'Pausado'}
                  </span>
                </div>

                <div className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-zinc-100">Convite privado</p>
                    <p className="text-[11px] font-mono-tabular text-zinc-500">
                      {secretNewYearCount}/{secretLimit} vagas usadas
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      config.secretNewYearRegEnabled ? 'text-emerald-400' : 'text-zinc-400'
                    }`}
                  >
                    {config.secretNewYearRegEnabled ? 'Aberto' : 'Seguro'}
                  </span>
                </div>
              </div>
            );
          })()}

          <div className="p-4 border-t border-white/[0.06] grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('broadcast')}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-semibold whitespace-nowrap transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Festas</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('settings', 'estrutura')}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 font-medium whitespace-nowrap transition-colors"
            >
              <Radio className="w-3.5 h-3.5 text-emerald-400" />
              <span>Prep 64</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('participants', 'registrations')}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 font-medium whitespace-nowrap transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 text-amber-400" />
              <span>Link 64</span>
            </button>
          </div>
        </section>
      </div>

      {/* 6. Collapsible Recent Votes Log */}
      <details className="rounded-2xl border border-white/[0.08] bg-[#0c0e13] group overflow-hidden text-xs">
        <summary className="px-5 py-4 flex items-center justify-between gap-3 cursor-pointer select-none hover:bg-white/[0.025] transition-colors">
          <div className="flex items-center gap-2.5 min-w-0">
            <Lock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="font-display text-sm font-semibold text-white">
              Registro recente de votações
            </span>
            <span className="font-mono-tabular text-[11px] text-zinc-500">
              {stats.totalVotes} {stats.totalVotes === 1 ? 'voto' : 'votos'}
            </span>
          </div>
          <ChevronDown className="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180 shrink-0" />
        </summary>
        <div className="border-t border-white/[0.07]">
          {votes.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-500">
              Nenhum voto registrado no banco até o momento.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.06] text-[11px] text-zinc-500 bg-white/[0.015]">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Grupo / Confronto</th>
                    <th className="px-5 py-2.5 font-medium">Participante</th>
                    <th className="px-5 py-2.5 font-medium">Identificador</th>
                    <th className="px-5 py-2.5 font-medium text-right">Data / Hora</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {votes.slice(0, 15).map((v) => {
                    const part = participants.find((p) => p.id === v.participantId);
                    const grp = groups.find((g) => g.id === v.groupId);
                    const mat = matchups.find((m) => m.id === v.groupId);
                    return (
                      <tr key={v.id} className="hover:bg-white/[0.02]">
                        <td className="px-5 py-3 text-zinc-200">
                          {grp?.name || mat?.label || v.groupId.toUpperCase()}
                        </td>
                        <td className="px-5 py-3 text-zinc-200">{part?.name || v.participantId}</td>
                        <td className="px-5 py-3 font-mono-tabular text-zinc-500">
                          {String(v.voterId || '').slice(0, 12)}…
                        </td>
                        <td className="px-5 py-3 font-mono-tabular text-zinc-400 text-right">
                          {formatTimestamp(v.updatedAt || v.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </details>

      {/* 7. Collapsible Diagnostics, Backup & Migration */}
      <details
        open={!dbConfigured}
        className="rounded-2xl border border-white/[0.08] bg-[#0c0e13] group overflow-hidden text-xs"
      >
        <summary className="px-5 py-4 flex items-center justify-between gap-3 cursor-pointer select-none hover:bg-white/[0.025] transition-colors">
          <div className="flex items-center gap-2.5 min-w-0">
            <Database className="w-4 h-4 text-zinc-400 shrink-0" />
            <span className="font-display text-sm font-semibold text-white">
              Banco de dados, backup e migração
            </span>
            <span
              className={`font-mono-tabular text-[11px] ${
                dbConfigured ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {dbConfigured ? 'PostgreSQL ativo' : 'DATABASE_URL pendente'}
            </span>
          </div>
          <ChevronDown className="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180 shrink-0" />
        </summary>

        <div className="p-5 border-t border-white/[0.07] space-y-5">
          {!dbConfigured ? (
            <div className="border border-amber-500/40 bg-amber-950/20 p-4 rounded-lg space-y-1.5">
              <div className="flex items-center gap-2 text-amber-300 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>PostgreSQL pendente (DATABASE_URL)</span>
              </div>
              <p className="text-zinc-300 leading-relaxed">
                Adicione{' '}
                <code className="px-1 bg-zinc-900 rounded text-amber-300">DATABASE_URL</code> nas
                variáveis de ambiente para habilitar salvamento completo.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-emerald-500/30 bg-emerald-950/15 px-4 py-3 rounded-lg">
              <div className="flex items-center gap-2 text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>PostgreSQL operacional e pronto para produção.</span>
              </div>
              <button
                type="button"
                disabled={exportingPg}
                onClick={() => void handleExportPostgresBackup()}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 border border-emerald-500/40 hover:border-emerald-400 text-emerald-200 rounded-lg shrink-0 disabled:opacity-50 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exportingPg ? 'Gerando…' : 'Baixar backup (.json)'}</span>
              </button>
            </div>
          )}

          {systemStatus && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {[
                {
                  label: 'Neon PostgreSQL',
                  ok: systemStatus.dbConfigured,
                  detail: systemStatus.dbConfigured
                    ? 'Conectado via DATABASE_URL'
                    : 'DATABASE_URL ausente',
                },
                {
                  label: 'Firebase Admin / Auth',
                  ok: systemStatus.firebaseServiceAccountConfigured,
                  detail: systemStatus.firebaseServiceAccountConfigured
                    ? `Projeto ${systemStatus.firebaseProjectId}`
                    : 'FIREBASE_SERVICE_ACCOUNT_JSON ausente',
                },
                {
                  label: 'Votação HMAC',
                  ok: systemStatus.hmacSecretConfigured,
                  detail: systemStatus.hmacSecretConfigured
                    ? 'VOTING_HMAC_SECRET configurada'
                    : 'Chave efêmera (defina no ambiente)',
                },
                {
                  label: 'Domínio & E-mail',
                  ok: systemStatus.appUrlConfigured && Boolean(systemStatus.emailProviderConfigured),
                  detail: `${systemStatus.appUrlConfigured ? 'APP_URL OK' : 'APP_URL pendente'} · ${
                    systemStatus.emailProviderConfigured
                      ? `E-mail: ${systemStatus.emailProvider}`
                      : 'E-mail pendente'
                  }`,
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="px-3.5 py-2.5 rounded-lg border border-white/[0.07] bg-white/[0.02]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-200">{item.label}</span>
                    <span
                      className={`text-[11px] font-medium ${
                        item.ok ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {item.ok ? 'Pronto' : 'Atenção'}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-500 mt-1 truncate" title={item.detail}>
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          )}

          {dbCounts && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px] font-mono-tabular">
              {[
                { label: 'Votos', value: dbCounts.votes },
                { label: 'Participantes', value: dbCounts.participants },
                { label: 'Grupos', value: dbCounts.groups },
                { label: 'Confrontos', value: dbCounts.matchups },
                { label: 'Inscrições', value: dbCounts.registrations },
                { label: 'Pré-Inscrições', value: dbCounts.preRegistrations },
                { label: 'Banco Canais', value: dbCounts.channelRegistry },
                { label: 'Anúncios', value: dbCounts.announcements },
                { label: 'Msgs Chat', value: dbCounts.chatMessages },
                { label: 'Contas Chat', value: dbCounts.chatUsers },
                { label: 'Admins', value: dbCounts.admins },
                { label: 'Audit Logs', value: dbCounts.auditLogs },
              ].map((entry) => (
                <div
                  key={entry.label}
                  className="px-3 py-2 rounded-lg border border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2"
                >
                  <span className="text-zinc-500 truncate">{entry.label}</span>
                  <span className="text-zinc-100 font-semibold">{entry.value}</span>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-white/[0.07] pt-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-semibold text-white">
                  Migração verificada (Firestore → PostgreSQL)
                </h4>
                <p className="text-zinc-500 mt-0.5">
                  Leia coleções antigas do Firestore com segurança ou baixe um snapshot completo.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={scanningFirestore}
                  onClick={() => void handleScanFirestore()}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-lg disabled:opacity-45 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanningFirestore ? 'animate-spin' : ''}`} />
                  <span>{scanningFirestore ? 'Lendo…' : '1. Ler Firestore'}</span>
                </button>
                {snapshotSummary && (
                  <>
                    <button
                      type="button"
                      onClick={() => downloadJsonBackup('campjp-firestore-backup', snapshotSummary)}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 border border-white/[0.12] text-zinc-200 rounded-lg hover:bg-white/[0.05] transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>2. Backup JSON</span>
                    </button>
                    <button
                      type="button"
                      disabled={
                        !dbConfigured || migratingPg || snapshotSummary.collectionErrors.length > 0
                      }
                      onClick={() => void handleRunMigration()}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-lg disabled:opacity-45 transition-colors"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>{migratingPg ? 'Migrando…' : '3. Migrar'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {migrationError && (
              <div className="border border-red-500/40 bg-red-950/25 px-3 py-2 rounded-lg text-red-200">
                {migrationError}
              </div>
            )}

            {snapshotSummary && (
              <div className="bg-white/[0.02] border border-white/[0.08] p-3 rounded-lg text-[11px] font-mono-tabular text-amber-300">
                Snapshot ({formatTimestamp(snapshotSummary.exportedAt)}):{' '}
                {snapshotSummary.counts.participants} participantes · {snapshotSummary.counts.votes}{' '}
                votos · {snapshotSummary.counts.registrations} inscrições ·{' '}
                {snapshotSummary.counts.liveChatMessages} msgs chat
              </div>
            )}

            {migrationReport && (
              <div className="bg-emerald-950/20 border border-emerald-500/35 p-3 rounded-lg text-emerald-100 text-[11px] font-mono-tabular">
                Migração concluída: {migrationReport.counts.participants} participantes ·{' '}
                {migrationReport.counts.votesInserted} votos inseridos ·{' '}
                {migrationReport.counts.votesExistingSkipped} preservados.
              </div>
            )}
          </div>
        </div>
      </details>

      <AdminReminderCard />
    </div>
  );
}
