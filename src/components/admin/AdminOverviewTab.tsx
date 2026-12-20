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
  ExternalLink,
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
  Trophy,
  UploadCloud,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useRouter } from '../../context/RouterContext';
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
  const { navigate } = useRouter();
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
    <div className="space-y-5">
      {/* 1. Executive Header + Fast Live Actions */}
      <section className="studio-panel-accent rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular text-amber-400">
              <BarChart2 className="w-4 h-4 shrink-0" />
              <span>VISÃO GERAL · CABINE DE DIREÇÃO</span>
              {stageCueLive && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-emerald-400 font-semibold">TELÃO NO AR</span>
                </>
              )}
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
              {config.tournamentFormat === '64_8x8'
                ? 'Modo 64 Vagas · 16-avos até a Final'
                : 'Oitavas de Final & Temporada em Andamento'}
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Foco na Home:{' '}
              <strong className="text-zinc-200">
                {focusActive
                  ? `${focusScope === 'round_of_16' ? 'Oitavas' : focusScope === 'groups' ? 'Grupos' : focusScope} (${(config.votingFocusGroupId || 'a').toUpperCase()})`
                  : 'Todos os grupos'}
              </strong>{' '}
              · Duelos das Oitavas:{' '}
              <strong className="text-zinc-200 font-mono-tabular">
                {r16FilledCount}/8 preenchidos ({r16OpenCount} abertos)
              </strong>
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 text-xs shrink-0">
            <button
              type="button"
              onClick={() => onNavigateTab('participants', 'videos_oitavas')}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-lg whitespace-nowrap transition-colors shadow-[0_8px_22px_-10px_rgba(251,191,36,0.65)]"
            >
              <Film className="w-3.5 h-3.5 shrink-0" />
              <span>Edits das Oitavas</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('broadcast')}
              className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 font-semibold rounded-lg border whitespace-nowrap transition-colors ${
                stageCueLive
                  ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-200 hover:bg-emerald-400/25'
                  : 'border-amber-400/50 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20'
              }`}
            >
              <Clapperboard className="w-3.5 h-3.5 shrink-0" />
              <span>Telão &amp; Anúncios ({scheduledCuesCount})</span>
            </button>

            {onFocusOitavas && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onFocusOitavas}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-lg whitespace-nowrap disabled:opacity-45 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {focusActive && focusScope === 'round_of_16'
                    ? 'Foco Oitavas ATIVO'
                    : 'Focar Oitavas'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigateTab('voting', 'oitavas')}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 bg-[#121216] rounded-lg whitespace-nowrap transition-colors"
            >
              <GitBranch className="w-3.5 h-3.5 shrink-0" />
              <span>Gerenciar Oitavas</span>
            </button>
          </div>
        </div>

        {/* Clean Actionable Priority Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-zinc-800/80 text-xs">
          <button
            type="button"
            onClick={() => onNavigateTab('participants', 'registrations')}
            className="p-3.5 rounded-lg border border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/50 text-left flex items-center justify-between gap-2 transition-colors"
          >
            <div className="min-w-0">
              <p className="text-[11px] text-zinc-400">Inscrições Pendentes</p>
              <p className="font-mono-tabular font-bold text-white mt-0.5">
                {pendingRegistrationsCount} pendentes · {registrationsCount} totais
              </p>
            </div>
            <Users className="w-4 h-4 text-amber-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('participants', 'videos_oitavas')}
            className="p-3 rounded-sm border border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/50 text-left flex items-center justify-between gap-2 transition-colors"
          >
            <div className="min-w-0">
              <p className="text-[11px] text-zinc-400">Vídeos &amp; Edits das Oitavas</p>
              <p className="font-mono-tabular font-bold text-white mt-0.5">
                {missingVideosCount === 0
                  ? 'Revisar trocar / manter'
                  : `${missingVideosCount} sem vídeo base`}
              </p>
            </div>
            <Film className="w-4 h-4 text-amber-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('voting', 'tools')}
            className="p-3 rounded-sm border border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/50 text-left flex items-center justify-between gap-2 transition-colors"
          >
            <div className="min-w-0">
              <p className="text-[11px] text-zinc-400">Simulador &amp; Testes</p>
              <p className="font-semibold text-amber-300 mt-0.5 truncate">
                Testar votação 5s &amp; conferir
              </p>
            </div>
            <FlaskConical className="w-4 h-4 text-amber-400 shrink-0" />
          </button>
        </div>
      </section>

      {/* 2. Prominent 1-Click Pre-Registration Visibility Guard (Preserves DB) */}
      <section
        className={`rounded-xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
          isPreRegHidden
            ? 'border-emerald-500/40 bg-emerald-500/[0.06]'
            : 'border-amber-500/45 bg-amber-500/[0.08] shadow-[0_0_26px_-16px_rgba(251,191,36,0.5)]'
        }`}
      >
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 font-semibold text-white">
            {isPreRegHidden ? (
              <EyeOff className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Eye className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span>
              {isPreRegHidden
                ? 'Pré-Inscrição de Ano Novo oculta do público'
                : 'Pré-Inscrição de Ano Novo visível no site público'}
            </span>
          </div>
          <p className="text-zinc-300 leading-relaxed">
            <strong className="font-mono-tabular text-white">{preRegistrationsCount}</strong>{' '}
            pessoa(s) pré-inscrita(s) seguem salvas com segurança no PostgreSQL — ocultar apenas remove os botões e abas públicas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => void handleTogglePreRegistrationVisibility()}
            className={`min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-sm font-bold whitespace-nowrap transition-colors disabled:opacity-45 ${
              isPreRegHidden
                ? 'border border-zinc-700 bg-[#121216] hover:border-amber-400/60 text-zinc-100'
                : 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
            }`}
          >
            {isPreRegHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>
              {busyAction === 'toggle-pre-reg-hidden'
                ? 'Salvando...'
                : isPreRegHidden
                  ? 'Exibir no Site Público'
                  : 'Ocultar do Site Público'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 rounded-sm border border-zinc-700 bg-[#0b0b0e] hover:border-zinc-500 text-zinc-200 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Ver Site</span>
          </button>
        </div>
      </section>

      {/* 3. Primary KPI Table Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 studio-panel rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80 overflow-hidden">
        <div className="p-4 sm:p-5">
          <p className="text-xs text-zinc-400">Votos Auditados</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-bold text-white mt-1.5">
            {stats.totalVotes}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {publishedGroupsCount}/{groups.length} chaves publicadas
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-zinc-400">Competidores Ativos</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-bold text-white mt-1.5">
            {realCount}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {participants.length} totais ({Math.max(0, participants.length - realCount)} demos)
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-zinc-400">Mais Votado</p>
          <p className="text-sm sm:text-base font-bold text-white mt-2 truncate">
            {stats.topParticipant && stats.topParticipant.votes > 0
              ? stats.topParticipant.participant.name
              : 'Sem votos ainda'}
          </p>
          <p className="font-mono-tabular text-xs text-amber-400 mt-0.5">
            {stats.topParticipant ? `${stats.topParticipant.votes} votos` : '0 votos'}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-zinc-400">Fila Ano Novo / Secreta</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-bold text-white mt-1.5">
            {preRegistrationsCount}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {secretNewYearCount}/{secretLimit} convites secretos
          </p>
        </div>
      </div>

      {/* 3.5. Estatísticas Reais por Fase (100% ao vivo do PostgreSQL) */}
      <section className="studio-panel rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono-tabular text-amber-400">
              <Trophy className="w-4 h-4 shrink-0" />
              <span>DESEMPENHO DO CAMPEONATO</span>
            </div>
            <h3 className="font-display text-lg sm:text-xl font-bold text-white">
              Estatísticas por Fase
            </h3>
            <p className="text-xs text-zinc-400">
              Totais de votos, médias por disputa, status ao vivo e destaque de cada etapa — direto do banco.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-tabular shrink-0">
            <span className="text-zinc-300">
              <strong className="text-amber-400">{phaseStats.totalOpen}</strong> abertas
            </span>
            <span className="text-zinc-600">·</span>
            <span className="text-zinc-300">
              <strong className="text-emerald-400">{phaseStats.totalPublished}</strong>/{phaseStats.totalContests} publicadas
            </span>
            {phaseStats.peakStage && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="text-amber-300">
                  Pico: {phaseStats.peakStage.shortLabel} ({phaseStats.peakStage.votesCount})
                </span>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {phaseStats.rows.map((row) => {
            const isPeak = phaseStats.peakStage?.key === row.key;
            return (
              <div
                key={row.key}
                className={`rounded-lg border p-4 flex flex-col justify-between gap-3 transition-colors ${
                  isPeak
                    ? 'border-amber-400/50 bg-amber-400/[0.06] shadow-[0_0_24px_-14px_rgba(251,191,36,0.55)]'
                    : row.openCount > 0
                      ? 'border-emerald-500/35 bg-emerald-500/[0.04]'
                      : 'border-zinc-800/85 bg-[#0b0b0e]/90'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-display text-sm font-bold text-white truncate">
                        {row.label}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-zinc-400 mt-0.5">
                        {row.filledCount}/{row.contestsTotal} preenchida{row.contestsTotal === 1 ? '' : 's'} ·{' '}
                        {row.openCount > 0 ? (
                          <span className="text-emerald-400 font-semibold">{row.openCount} aberta{row.openCount === 1 ? '' : 's'}</span>
                        ) : row.scheduledCount > 0 ? (
                          <span className="text-amber-300">{row.scheduledCount} agendada{row.scheduledCount === 1 ? '' : 's'}</span>
                        ) : (
                          <span>{row.closedCount} encerrada{row.closedCount === 1 ? '' : 's'}</span>
                        )}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono-tabular text-xl font-extrabold text-white leading-none">
                        {row.votesCount}
                      </p>
                      <p className="font-mono-tabular text-[10px] text-amber-400 mt-1">
                        {row.votesCount > 0 ? `${row.sharePct.toFixed(0)}% do total` : 'sem votos'}
                      </p>
                    </div>
                  </div>

                  {/* Proportional Glowing Bar */}
                  <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                    <div
                      style={{
                        transform: `scaleX(${row.votesCount > 0 ? Math.max(0.03, row.barRatio) : 0})`,
                        transformOrigin: 'left',
                      }}
                      className={`h-full w-full rounded-full transition-transform duration-500 ${
                        isPeak
                          ? 'bg-gradient-to-r from-amber-500 to-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.6)]'
                          : 'bg-amber-400/85'
                      }`}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/70 text-[11px]">
                  <div className="min-w-0">
                    <p className="text-zinc-400 truncate">
                      Média:{' '}
                      <strong className="font-mono-tabular text-zinc-200">
                        {row.avgVotes.toFixed(1)}
                      </strong>{' '}
                      votos/disputa
                    </p>
                    <p className="text-zinc-500 truncate">
                      {row.leader ? (
                        <>
                          Líder: <span className="text-amber-300 font-semibold">{row.leader.label}</span> ({row.leader.votes})
                        </>
                      ) : (
                        `${row.publishedCount}/${row.contestsTotal} publicada${row.contestsTotal === 1 ? '' : 's'}`
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab(row.targetTab, row.targetSub)}
                    className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-zinc-700/80 hover:border-amber-400/60 bg-[#121216] text-zinc-200 hover:text-amber-300 font-medium shrink-0 transition-colors"
                  >
                    <span>Abrir</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Balanced 2-Column Executive Grid: Group Activity + Travel & Secret New Year Prep */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Participation by Group */}
        <section className="lg:col-span-7 studio-panel rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
            <div>
              <h3 className="font-display text-base sm:text-lg font-bold text-white">
                Movimento de Votos por Grupo
              </h3>
              <p className="text-xs text-zinc-400">
                Apuração em tempo real direto do banco PostgreSQL
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('voting', 'votes')}
              className="text-xs font-medium text-amber-400 hover:text-amber-300 inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>Ver Votos</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-3">
            {groups.map((g) => {
              const count = stats.votesByGroup.get(g.id) || 0;
              const ratio = count / Math.max(1, stats.maxGroupVotes);
              return (
                <div key={g.id} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <span className="col-span-3 sm:col-span-2 font-medium text-zinc-200 truncate">
                    {g.name}
                  </span>
                  <div className="col-span-7 sm:col-span-8 h-2 bg-zinc-900 rounded-full overflow-hidden">
                    <div
                      style={{
                        transform: `scaleX(${count > 0 ? Math.max(0.03, ratio) : 0})`,
                        transformOrigin: 'left',
                      }}
                      className="h-full w-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.45)] transition-transform duration-300"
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

        {/* Right: Travel & Secret New Year Preparedness Checklist */}
        <section className="lg:col-span-5 studio-panel rounded-xl p-5 sm:p-6 space-y-4 text-xs">
          <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarClock className="w-4 h-4 text-amber-400 shrink-0" />
              <h3 className="font-display text-base font-bold text-white truncate">
                Preparação Viagem &amp; Ano Novo
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular text-emerald-400 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>SIGILO OK</span>
            </span>
          </div>

          <div className="space-y-2.5">
            <div className="p-3 rounded-sm border border-zinc-800/80 bg-[#0b0b0e] flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-zinc-100">Estrutura Secreta 64 Vagas (8×8)</p>
                <p className="text-[11px] text-zinc-400">
                  16-avos → Oitavas → Quartas → Semis → Final oculta até você ativar
                </p>
              </div>
              <span className="font-mono-tabular text-[11px] font-semibold text-amber-300 shrink-0">
                {config.tournamentFormat === '64_8x8' ? 'ATIVA' : 'PRONTA'}
              </span>
            </div>

            <div className="p-3 rounded-sm border border-zinc-800/80 bg-[#0b0b0e] flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-zinc-100">Spoilers Misteriosos na Home</p>
                <p className="text-[11px] text-zinc-400">
                  Gera hype público sem citar 64 vagas ou 16-avos
                </p>
              </div>
              <span
                className={`font-mono-tabular text-[11px] font-semibold shrink-0 ${
                  teaserOn ? 'text-emerald-400' : 'text-zinc-500'
                }`}
              >
                {teaserOn ? 'ATIVO' : 'PAUSADO'}
              </span>
            </div>

            <div className="p-3 rounded-sm border border-zinc-800/80 bg-[#0b0b0e] flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-zinc-100">Convite Privado (?convite=...)</p>
                <p className="text-[11px] text-zinc-400 font-mono-tabular">
                  {secretNewYearCount}/{secretLimit} vagas usadas
                </p>
              </div>
              <span
                className={`font-mono-tabular text-[11px] font-semibold shrink-0 ${
                  config.secretNewYearRegEnabled ? 'text-emerald-400' : 'text-zinc-400'
                }`}
              >
                {config.secretNewYearRegEnabled ? 'ABERTO' : 'SEGURO'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigateTab('settings', 'inscricoes')}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Spoilers &amp; Datas</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('participants', 'registrations')}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 font-medium border border-zinc-700 hover:border-amber-400/60 bg-[#121216] text-zinc-100 rounded-sm whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5 text-amber-400" />
              <span>Link Secreto 64</span>
            </button>
          </div>
        </section>
      </div>

      {/* 5. Collapsible Recent Votes Audit Log */}
      <details className="studio-panel rounded-xl group overflow-hidden text-xs">
        <summary className="px-5 py-4 flex items-center justify-between gap-3 cursor-pointer select-none hover:bg-[#111116] transition-colors">
          <div className="flex items-center gap-2.5 min-w-0">
            <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="font-display text-sm font-semibold text-white">
              Registro Recente de Votações
            </span>
            <span className="font-mono-tabular text-[11px] text-zinc-500">
              · {stats.totalVotes} {stats.totalVotes === 1 ? 'voto' : 'votos'} no banco
            </span>
          </div>
          <ChevronDown className="w-4 h-4 text-zinc-400 transition-transform group-open:rotate-180 shrink-0" />
        </summary>
        <div className="border-t border-zinc-800/80">
          {votes.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-500">
              Nenhum voto registrado no banco até o momento.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800/80 text-zinc-500 bg-[#08080a]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Grupo / Confronto</th>
                    <th className="px-5 py-3 font-medium">Participante</th>
                    <th className="px-5 py-3 font-medium">Identificador</th>
                    <th className="px-5 py-3 font-medium text-right">Data / Hora</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {votes.slice(0, 15).map((v) => {
                    const part = participants.find((p) => p.id === v.participantId);
                    const grp = groups.find((g) => g.id === v.groupId);
                    const mat = matchups.find((m) => m.id === v.groupId);
                    return (
                      <tr key={v.id} className="hover:bg-[#121216]">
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

      {/* 6. Collapsible Technical Diagnostics, Backup & Migration Panel */}
      <details
        open={!dbConfigured}
        className="studio-panel rounded-xl group overflow-hidden text-xs"
      >
        <summary className="px-5 py-4 flex items-center justify-between gap-3 cursor-pointer select-none hover:bg-[#111116] transition-colors">
          <div className="flex items-center gap-2.5 min-w-0">
            <Database className="w-4 h-4 text-zinc-400 shrink-0" />
            <span className="font-display text-sm font-semibold text-white">
              Diagnóstico Neon, Backup (.json) &amp; Migração
            </span>
            {dbConfigured ? (
              <span className="font-mono-tabular text-[11px] text-emerald-400">
                · PostgreSQL OK
              </span>
            ) : (
              <span className="font-mono-tabular text-[11px] text-amber-300">
                · Configure DATABASE_URL
              </span>
            )}
          </div>
          <ChevronDown className="w-4 h-4 text-zinc-400 transition-transform group-open:rotate-180 shrink-0" />
        </summary>

        <div className="p-5 pt-2 border-t border-zinc-800/80 space-y-5">
          {!dbConfigured ? (
            <div className="border border-amber-500/60 bg-[#15120a] p-4 rounded-sm space-y-2">
              <div className="flex items-center gap-2 text-amber-300 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>PostgreSQL Externo Pendente (Configure DATABASE_URL)</span>
              </div>
              <p className="text-zinc-300 leading-relaxed">
                Adicione <code className="px-1 bg-zinc-900 text-amber-300">DATABASE_URL</code>{' '}
                nas variáveis da Vercel para habilitar salvamento completo.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-emerald-800/50 bg-emerald-950/15 px-4 py-3 rounded-sm">
              <div className="flex items-center gap-2 text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>PostgreSQL operacional e pronto para produção.</span>
              </div>
              <button
                type="button"
                disabled={exportingPg}
                onClick={() => void handleExportPostgresBackup()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-emerald-700/60 hover:border-emerald-500 text-emerald-200 rounded-sm shrink-0 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exportingPg ? 'Gerando...' : 'Baixar Backup PostgreSQL (.json)'}</span>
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
                    : 'Chave efêmera (defina na Vercel)',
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
                  className={`px-3 py-2 rounded-sm border ${
                    item.ok
                      ? 'border-emerald-800/50 bg-emerald-950/10'
                      : 'border-amber-700/60 bg-amber-950/15'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-200">{item.label}</span>
                    <span
                      className={`font-mono-tabular text-[10px] font-semibold ${
                        item.ok ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {item.ok ? 'PRONTO' : 'ATENÇÃO'}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-1 truncate" title={item.detail}>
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
                  className="px-2.5 py-1.5 rounded-sm border border-zinc-800/80 bg-[#0b0b0e] flex items-center justify-between gap-2"
                >
                  <span className="text-zinc-400 truncate">{entry.label}</span>
                  <span className="text-amber-300 font-semibold">{entry.value}</span>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-zinc-800/80 pt-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-semibold text-white">
                  Migração Verificada (Firestore → PostgreSQL)
                </h4>
                <p className="text-zinc-400">
                  Leia coleções antigas do Firestore com segurança ou baixe um snapshot completo.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={scanningFirestore}
                  onClick={() => void handleScanFirestore()}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-45"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanningFirestore ? 'animate-spin' : ''}`} />
                  <span>{scanningFirestore ? 'Lendo Firestore...' : '1. Ler Firestore'}</span>
                </button>
                {snapshotSummary && (
                  <>
                    <button
                      type="button"
                      onClick={() => downloadJsonBackup('campjp-firestore-backup', snapshotSummary)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-zinc-700 text-zinc-200 rounded-sm"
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
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-45"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>{migratingPg ? 'Migrando...' : '3. Migrar p/ PostgreSQL'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {migrationError && (
              <div className="border border-red-900/60 bg-red-950/25 px-3 py-2 rounded-sm text-red-200">
                {migrationError}
              </div>
            )}

            {snapshotSummary && (
              <div className="bg-[#08080a] border border-zinc-800/80 p-3 rounded-sm text-[11px] font-mono-tabular text-amber-300">
                Snapshot ({formatTimestamp(snapshotSummary.exportedAt)}):{' '}
                {snapshotSummary.counts.participants} participantes · {snapshotSummary.counts.votes}{' '}
                votos · {snapshotSummary.counts.registrations} inscrições ·{' '}
                {snapshotSummary.counts.liveChatMessages} msgs chat
              </div>
            )}

            {migrationReport && (
              <div className="bg-emerald-950/20 border border-emerald-700/50 p-3 rounded-sm text-emerald-100 text-[11px] font-mono-tabular">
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
