import {
  AlertTriangle,
  ArrowRight,
  BarChart2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clapperboard,
  Database,
  Download,
  Eye,
  EyeOff,
  Film,
  FlaskConical,
  GitBranch,
  KeyRound,
  Lock,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { resolveFocusScope } from '../../server/votingFocusRotation';
import { getVotingStatusInfo } from '../../utils/votingRules';
import type {
  AdminDbCounts,
  AdminSystemStatus,
} from '../../services/adminApiClient';
import {
  type FirestoreSnapshotSummary,
  downloadJsonBackup,
  exportFirestoreSnapshot,
  exportPostgresBackup,
  runFirestoreMigrationToPostgres,
} from '../../services/firestoreMigrationService';
import type {
  ChampionshipConfig,
  Group,
  Matchup,
  MigrationReport,
  Participant,
  VoteRecord,
} from '../../types/championship';
import { saveChampionshipConfig } from '../../services/championshipService';
import {
  type AdminActionRunner,
  type AdminNavigateFn,
  type AdminStatsSummary,
  formatTimestamp,
} from './adminUtils';
import { AdminReminderCard } from './AdminReminderCard';

interface AdminOverviewTabProps {
  dbConfigured: boolean;
  dbCounts?: AdminDbCounts;
  systemStatus?: AdminSystemStatus;
  config: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  votes: VoteRecord[];
  stats: AdminStatsSummary;
  registrationsCount: number;
  pendingRegistrationsCount: number;
  preRegistrationsCount: number;
  secretNewYearCount?: number;
  busyAction?: string | null;
  runAction: AdminActionRunner;
  onFocusOitavas?: () => void;
  onNavigateTab: AdminNavigateFn;
  onDataMigrated: () => Promise<void>;
}

export function AdminOverviewTab({
  dbConfigured,
  dbCounts,
  systemStatus,
  config,
  setConfigDraft,
  groups,
  matchups,
  participants,
  votes,
  stats,
  registrationsCount,
  pendingRegistrationsCount,
  preRegistrationsCount,
  secretNewYearCount = 0,
  busyAction,
  runAction,
  onFocusOitavas,
  onNavigateTab,
  onDataMigrated,
}: AdminOverviewTabProps) {
  const realCount = participants.filter((p) => !p.isDemo).length;
  const missingVideosCount = participants.filter((p) => !p.isDemo && !p.youtubeUrl?.trim()).length;
  const publishedGroupsCount = groups.filter((g) => g.resultsPublished).length;

  const r16Matchups = matchups.filter((m) => m.stage === 'round_of_16');
  const r16FilledCount = r16Matchups.filter(
    (m) => Boolean(m.participantAId && m.participantBId),
  ).length;
  const r16OpenCount = r16Matchups.filter((m) => m.votingStatus === 'open').length;

  const focusActive = Boolean(config.votingFocusEnabled ?? config.votingFocusMode);
  const focusScope = resolveFocusScope(config);
  const secretLimit = Math.max(1, Number(config.secretNewYearRegLimit) || 64);
  const teaserOn = Boolean(config.newYearTeaser?.enabled && config.newYearTeaser.level !== 'off');
  const stageCueLive = Boolean(config.liveStageCue?.active);
  const scheduledCuesCount = (config.scheduledStageCues || []).filter((c) => c.enabled).length;
  const isPreRegHidden = Boolean(config.preRegistrationHidden);

  const phaseStats = useMemo(() => {
    const nowMs = Date.now();
    const participantById = new Map(participants.map((p) => [p.id, p]));
    const votesByContestId = new Map<string, number>();
    const votesByContestAndParticipant = new Map<string, Map<string, number>>();

    for (const v of votes) {
      const cid = String(v.groupId || '');
      votesByContestId.set(cid, (votesByContestId.get(cid) || 0) + 1);
      if (!votesByContestAndParticipant.has(cid)) {
        votesByContestAndParticipant.set(cid, new Map());
      }
      const pMap = votesByContestAndParticipant.get(cid)!;
      pMap.set(v.participantId, (pMap.get(v.participantId) || 0) + 1);
    }

    const findLeader = (contestIds: string[]): { label: string; votes: number } | null => {
      const totals = new Map<string, number>();
      for (const cid of contestIds) {
        const pMap = votesByContestAndParticipant.get(cid);
        if (!pMap) continue;
        for (const [pid, count] of pMap.entries()) {
          totals.set(pid, (totals.get(pid) || 0) + count);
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

    const groupIds = groups.map((g) => g.id);
    const groupVotes = groupIds.reduce((sum, id) => sum + (votesByContestId.get(id) || 0), 0);
    const groupStatuses = groups.map((g) => getVotingStatusInfo(g, nowMs).effectiveStatus);

    const buildStageRow = (
      key: 'groups' | 'round_of_32' | 'round_of_16' | 'quarterfinals' | 'semifinals' | 'final',
      label: string,
      shortLabel: string,
      contestsTotal: number,
      votesCount: number,
      openCount: number,
      scheduledCount: number,
      closedCount: number,
      publishedCount: number,
      filledCount: number,
      leader: { label: string; votes: number } | null,
      targetTab: 'voting' | 'bracket',
      targetSub: string,
    ) => ({
      key,
      label,
      shortLabel,
      contestsTotal,
      votesCount,
      openCount,
      scheduledCount,
      closedCount,
      publishedCount,
      filledCount,
      avgVotes: contestsTotal > 0 ? votesCount / contestsTotal : 0,
      leader,
      targetTab,
      targetSub,
    });

    const rows = [
      buildStageRow(
        'groups',
        'Fase de Grupos',
        'Grupos',
        groups.length,
        groupVotes,
        groupStatuses.filter((s) => s === 'open').length,
        groupStatuses.filter((s) => s === 'scheduled').length,
        groupStatuses.filter((s) => s === 'closed').length,
        groups.filter((g) => g.resultsPublished).length,
        groups.filter((g) => participants.some((p) => p.groupId === g.id && !p.isDemo)).length,
        findLeader(groupIds),
        'voting',
        'groups',
      ),
    ];

    const stageDefs: Array<{
      stage: 'round_of_32' | 'round_of_16' | 'quarterfinals' | 'semifinals' | 'final';
      label: string;
      shortLabel: string;
      targetTab: 'voting' | 'bracket';
      targetSub: string;
    }> = [
      {
        stage: 'round_of_32',
        label: '16-avos de Final',
        shortLabel: '16-avos',
        targetTab: 'bracket',
        targetSub: 'knockout',
      },
      {
        stage: 'round_of_16',
        label: 'Oitavas de Final',
        shortLabel: 'Oitavas',
        targetTab: 'voting',
        targetSub: 'oitavas',
      },
      {
        stage: 'quarterfinals',
        label: 'Quartas de Final',
        shortLabel: 'Quartas',
        targetTab: 'bracket',
        targetSub: 'knockout',
      },
      {
        stage: 'semifinals',
        label: 'Semifinais',
        shortLabel: 'Semis',
        targetTab: 'bracket',
        targetSub: 'knockout',
      },
      {
        stage: 'final',
        label: 'Grande Final',
        shortLabel: 'Final',
        targetTab: 'bracket',
        targetSub: 'knockout',
      },
    ];

    for (const def of stageDefs) {
      const stageMatchups = matchups.filter((m) => m.stage === def.stage);
      if (def.stage === 'round_of_32' && config.tournamentFormat !== '64_8x8' && stageMatchups.length === 0) {
        continue;
      }
      const ids = stageMatchups.map((m) => m.id);
      const stageVotes = ids.reduce((sum, id) => sum + (votesByContestId.get(id) || 0), 0);
      const statuses = stageMatchups.map((m) => getVotingStatusInfo(m, nowMs).effectiveStatus);
      const filled = stageMatchups.filter((m) => Boolean(m.participantAId && m.participantBId)).length;

      rows.push(
        buildStageRow(
          def.stage,
          def.label,
          def.shortLabel,
          stageMatchups.length,
          stageVotes,
          statuses.filter((s) => s === 'open').length,
          statuses.filter((s) => s === 'scheduled').length,
          statuses.filter((s) => s === 'closed').length,
          stageMatchups.filter((m) => m.resultsPublished).length,
          filled,
          findLeader(ids),
          def.targetTab,
          def.targetSub,
        ),
      );
    }

    const totalPhaseVotes = rows.reduce((sum, r) => sum + r.votesCount, 0);
    const maxPhaseVotes = Math.max(1, ...rows.map((r) => r.votesCount));
    const totalOpen = rows.reduce((sum, r) => sum + r.openCount, 0);
    const totalPublished = rows.reduce((sum, r) => sum + r.publishedCount, 0);
    const totalContests = rows.reduce((sum, r) => sum + r.contestsTotal, 0);
    const peakStage = rows.reduce<(typeof rows)[number] | null>(
      (best, cur) => (!best || cur.votesCount > best.votesCount ? cur : best),
      null,
    );

    return {
      rows: rows.map((r) => ({
        ...r,
        sharePct: totalPhaseVotes > 0 ? (r.votesCount / totalPhaseVotes) * 100 : 0,
        barRatio: r.votesCount / maxPhaseVotes,
      })),
      totalPhaseVotes,
      totalOpen,
      totalPublished,
      totalContests,
      peakStage: peakStage && peakStage.votesCount > 0 ? peakStage : null,
    };
  }, [config.tournamentFormat, groups, matchups, participants, votes]);

  const [scanningFirestore, setScanningFirestore] = useState(false);
  const [migratingPg, setMigratingPg] = useState(false);
  const [exportingPg, setExportingPg] = useState(false);
  const [snapshotSummary, setSnapshotSummary] = useState<FirestoreSnapshotSummary | null>(null);
  const [migrationReport, setMigrationReport] = useState<MigrationReport | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);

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

  return (
    <div className="space-y-6">
      {/* 1. Clean Typographic Briefing & Primary Live Actions */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-1">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="font-medium text-zinc-400">
              {config.edition || 'Edição Oficial'}
            </span>
            {stageCueLive && (
              <>
                <span aria-hidden="true" className="text-zinc-700">·</span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Telão no ar
                </span>
              </>
            )}
          </div>
          <h1 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-white leading-tight">
            {config.tournamentFormat === '64_8x8'
              ? 'Operação 64 vagas'
              : 'Central do campeonato'}
          </h1>
          <p className="text-xs sm:text-[13px] text-zinc-400">
            Foco na Home:{' '}
            <span className="text-zinc-200 font-medium">
              {focusActive
                ? `${focusScope === 'round_of_16' ? 'Oitavas' : focusScope === 'groups' ? 'Grupos' : focusScope} (${(config.votingFocusGroupId || 'a').toUpperCase()})`
                : 'Todos os grupos'}
            </span>
            <span aria-hidden="true" className="mx-2 text-zinc-700">·</span>
            Oitavas:{' '}
            <span className="font-mono-tabular text-zinc-200 font-medium">
              {r16FilledCount}/8 preenchidas
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
          <button
            type="button"
            onClick={() => onNavigateTab('participants', 'videos_oitavas')}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 font-medium whitespace-nowrap transition-colors"
          >
            <Film className="w-3.5 h-3.5 text-zinc-400" />
            <span>Edits Oitavas</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('broadcast')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-lg border font-medium whitespace-nowrap transition-colors ${
              stageCueLive
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
                : 'border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100'
            }`}
          >
            <Clapperboard className="w-3.5 h-3.5" />
            <span>Telão ({scheduledCuesCount})</span>
          </button>

          {onFocusOitavas && (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={onFocusOitavas}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-semibold whitespace-nowrap disabled:opacity-45 transition-colors"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>
                {focusActive && focusScope === 'round_of_16'
                  ? 'Foco Oitavas ativo'
                  : 'Focar Oitavas'}
              </span>
            </button>
          )}
        </div>
      </section>

      {/* 2. Unified Single-Elevation 4-Column KPI Ledger */}
      <section
        aria-label="Indicadores principais"
        className="rounded-xl border border-white/[0.07] bg-[#0c0e13] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.07] overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onNavigateTab('voting', 'votes')}
          className="p-4 sm:p-5 text-left hover:bg-white/[0.02] transition-colors space-y-1.5"
        >
          <p className="text-xs font-medium text-zinc-400">Votos auditados</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {stats.totalVotes.toLocaleString('pt-BR')}
          </p>
          <p className="text-[11px] font-mono-tabular text-zinc-500">
            {publishedGroupsCount}/{groups.length} chaves publicadas
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('bracket', 'knockout')}
          className="p-4 sm:p-5 text-left hover:bg-white/[0.02] transition-colors space-y-1.5 border-l border-white/[0.07] lg:border-l-0"
        >
          <p className="text-xs font-medium text-zinc-400">Duelos abertos</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold tracking-tight text-emerald-400">
            {phaseStats.totalOpen}
          </p>
          <p className="text-[11px] font-mono-tabular text-zinc-500">
            {r16OpenCount} nas Oitavas · {r16FilledCount}/8 montadas
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('participants', 'registrations')}
          className="p-4 sm:p-5 text-left hover:bg-white/[0.02] transition-colors space-y-1.5"
        >
          <p className="text-xs font-medium text-zinc-400">Pendências</p>
          <p
            className={`font-mono-tabular text-2xl sm:text-3xl font-extrabold tracking-tight ${
              pendingRegistrationsCount + missingVideosCount > 0 ? 'text-amber-400' : 'text-white'
            }`}
          >
            {pendingRegistrationsCount + missingVideosCount}
          </p>
          <p className="text-[11px] font-mono-tabular text-zinc-500">
            {pendingRegistrationsCount} inscr. · {missingVideosCount} sem vídeo
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('voting', 'votes')}
          className="p-4 sm:p-5 text-left hover:bg-white/[0.02] transition-colors space-y-1.5 border-l border-white/[0.07] lg:border-l-0"
        >
          <p className="text-xs font-medium text-zinc-400">Líder geral</p>
          <p className="font-display text-lg sm:text-xl font-bold text-white truncate pt-0.5">
            {stats.topParticipant && stats.topParticipant.votes > 0
              ? stats.topParticipant.participant.name
              : 'Sem votos ainda'}
          </p>
          <p className="text-[11px] font-mono-tabular text-amber-400">
            {stats.topParticipant ? `${stats.topParticipant.votes} votos` : `${realCount} competidores`}
          </p>
        </button>
      </section>

      {/* 3. Main Asymmetric Bento Workspace (8 / 4) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: High-Density Phase Ledger Table */}
        <section className="xl:col-span-8 rounded-xl border border-white/[0.07] bg-[#0c0e13] overflow-hidden">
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
                <strong className="text-zinc-200">{phaseStats.totalPublished}</strong>/{phaseStats.totalContests} publicadas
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
                    <tr
                      key={row.key}
                      className="hover:bg-white/[0.025] transition-colors"
                    >
                      <td className="px-5 py-3">
                        <div className="min-w-0">
                          <span className="font-semibold text-zinc-100 block truncate">
                            {row.label}
                          </span>
                          <span className="text-[11px] text-zinc-500 block truncate">
                            {row.leader
                              ? `Líder: ${row.leader.label}`
                              : `${row.filledCount}/${row.contestsTotal} preenchida${row.contestsTotal === 1 ? '' : 's'}`}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {row.openCount > 0 ? (
                          <span className="text-emerald-400 font-medium font-mono-tabular">
                            {row.openCount} aberta{row.openCount === 1 ? '' : 's'}
                          </span>
                        ) : row.scheduledCount > 0 ? (
                          <span className="text-amber-300 font-medium font-mono-tabular">
                            {row.scheduledCount} agend.
                          </span>
                        ) : (
                          <span className="text-zinc-500 font-mono-tabular">
                            {row.closedCount} encerr.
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

        {/* Right: Quick Controls & Priorities Rail */}
        <section className="xl:col-span-4 rounded-xl border border-white/[0.07] bg-[#0c0e13] overflow-hidden text-xs">
          <div className="px-5 py-4 border-b border-white/[0.07]">
            <h2 className="font-display text-sm sm:text-base font-bold text-white">
              Prioridades e atalhos
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Ações frequentes do organizador
            </p>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {/* 1-Click Pre-Registration Visibility Toggle */}
            <div className="px-5 py-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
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
            </div>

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

      {/* 4. Secondary 2-Column Operational Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Group Vote Distribution */}
        <section className="lg:col-span-7 rounded-xl border border-white/[0.07] bg-[#0c0e13] overflow-hidden">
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

        {/* Right: Travel & Secret New Year Readiness */}
        <section className="lg:col-span-5 rounded-xl border border-white/[0.07] bg-[#0c0e13] overflow-hidden text-xs">
          <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarClock className="w-4 h-4 text-zinc-400 shrink-0" />
              <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
                Ano Novo &amp; Sigilo
              </h2>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              Protegido
            </span>
          </div>

          <div className="divide-y divide-white/[0.06]">
            <div className="px-5 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-zinc-100">Estrutura 64 vagas (8×8)</p>
                <p className="text-[11px] text-zinc-500">Oculta até ativação manual</p>
              </div>
              <span className="text-[11px] font-medium text-amber-300 shrink-0">
                {config.tournamentFormat === '64_8x8' ? 'Ativa' : 'Pronta'}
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

          <div className="p-4 border-t border-white/[0.06] grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('settings', 'inscricoes')}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-semibold whitespace-nowrap transition-colors"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Spoilers</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('participants', 'registrations')}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 font-medium whitespace-nowrap transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 text-amber-400" />
              <span>Link 64</span>
            </button>
          </div>
        </section>
      </div>

      {/* 5. Collapsible Recent Votes Log */}
      <details className="rounded-xl border border-white/[0.07] bg-[#0c0e13] group overflow-hidden text-xs">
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

      {/* 6. Collapsible Diagnostics, Backup & Migration */}
      <details
        open={!dbConfigured}
        className="rounded-xl border border-white/[0.07] bg-[#0c0e13] group overflow-hidden text-xs"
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
                Adicione <code className="px-1 bg-zinc-900 rounded text-amber-300">DATABASE_URL</code>{' '}
                nas variáveis de ambiente para habilitar salvamento completo.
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
                  detail: systemStatus.dbConfigured ? 'Conectado via DATABASE_URL' : 'DATABASE_URL ausente',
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
