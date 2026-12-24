import {
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  FlaskConical,
  GitBranch,
  Layers,
  LayoutGrid,
  LayoutList,
  Lock,
  Network,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  Vote,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  getKnockoutStagesForFormat,
  getMatchupSeedLabels,
} from '../../config/constants';
import {
  bulkUpdateAllGroupsSchedule,
  bulkUpdateGroupsVotingStatus,
  bulkUpdateMatchupsScheduleByStage,
  clearVotesForContests,
  computeGroupStandings,
  computeMatchupStandings,
  ensureChampionshipInitialized,
  initializeMatchupsInFirestore,
  populateRoundOf16FromGroups,
  populateRoundOf32FromGroups,
  publishAllGroupsAndSyncBracket,
  publishAllMatchupResults,
  publishGroupResults,
  saveChampionshipConfig,
  unpublishAllGroupResults,
  updateVotingFocusConfig,
  upsertGroup,
  upsertMatchup,
} from '../../services/championshipService';
import type {
  ChampionshipConfig,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  VoteRecord,
  VotingStatus,
} from '../../types/championship';
import {
  formatDateTimeBR,
  getKnockoutStageLabel,
  getVotingStatusInfo,
  isKnockoutStageUnlocked,
} from '../../utils/votingRules';
import { CountdownTimer, resolveActiveCountdown } from '../CountdownTimer';
import { FinalCountdownCelebration } from '../FinalCountdownCelebration';
import { ParticipantAvatar } from '../ParticipantAvatar';
import { summarizeUserAgent } from '../../utils/voteForensics';
import { AdminTestSuitePanel } from './AdminTestSuitePanel';
import { AdminTiebreakerPanel } from './AdminTiebreakerPanel';
import { AdminVoteForensicsPanel } from './AdminVoteForensicsPanel';
import {
  type AdminActionRunner,
  formatTimestamp,
  parseDatetimeLocalInput,
  toDatetimeLocalValue,
} from './adminUtils';
import { VotingFocusControls } from './VotingFocusControls';

interface AdminVotingTabProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  onConfigConfirmed?: (saved: ChampionshipConfig) => void;
  onRefreshDue?: () => void;
  requestedSubSection?: 'votes' | 'forensics' | 'oitavas' | 'groups' | 'tools' | null;
  groups: Group[];
  matchups: Matchup[];
  matchupsPersisted: boolean;
  participants: Participant[];
  votes: VoteRecord[];
  votesByContest: Record<string, Record<string, number>>;
  totalVotesByContest: Record<string, number>;
  isPreviewDemo: boolean;
  busyAction: string | null;
  nowMs: number;
  runAction: AdminActionRunner;
}

export function AdminVotingTab({
  configDraft,
  setConfigDraft,
  onConfigConfirmed,
  onRefreshDue,
  requestedSubSection,
  groups,
  matchups,
  matchupsPersisted,
  participants,
  votes,
  votesByContest,
  totalVotesByContest,
  isPreviewDemo,
  busyAction,
  nowMs,
  runAction,
}: AdminVotingTabProps) {
  const [votingSubTab, setVotingSubTab] = useState<
    'votes' | 'forensics' | 'oitavas' | 'groups' | 'tools'
  >('votes');

  // Vote Explorer Filters
  const [voteScopeFilter, setVoteScopeFilter] = useState<
    'all' | 'groups' | 'knockout' | 'with_votes'
  >('all');
  const [koVoteStageFilter, setKoVoteStageFilter] = useState<'all' | KnockoutStage>('all');
  const [voteSearch, setVoteSearch] = useState('');
  const [voteViewMode, setVoteViewMode] = useState<'detailed' | 'compact'>('detailed');
  const [recentContestFilter, setRecentContestFilter] = useState('all');

  useEffect(() => {
    if (
      requestedSubSection === 'votes' ||
      requestedSubSection === 'forensics' ||
      requestedSubSection === 'oitavas' ||
      requestedSubSection === 'groups' ||
      requestedSubSection === 'tools'
    ) {
      setVotingSubTab(requestedSubSection);
    }
  }, [requestedSubSection]);

  const knockoutStages = getKnockoutStagesForFormat(configDraft.tournamentFormat, matchups);
  const hasRoundOf32 = knockoutStages.some((s) => s.id === 'round_of_32');

  // Batch Schedule Form for All 8 Groups
  const [batchOpensAt, setBatchOpensAt] = useState<string>(() => groups[0]?.votingOpensAt || '');
  const [batchClosesAt, setBatchClosesAt] = useState<string>(() => groups[0]?.votingClosesAt || '');
  const [batchAllowChange, setBatchAllowChange] = useState<boolean>(
    () => Boolean(groups[0]?.allowVoteChange),
  );
  const [batchSyncCountdown, setBatchSyncCountdown] = useState<boolean>(true);

  useEffect(() => {
    if (groups.length > 0 && !batchOpensAt && !batchClosesAt) {
      setBatchOpensAt(groups[0].votingOpensAt || '');
      setBatchClosesAt(groups[0].votingClosesAt || '');
      setBatchAllowChange(Boolean(groups[0].allowVoteChange));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups]);

  // Batch Schedule Form for Knockout Stages (16-avos / Oitavas -> Final)
  const [koBatchStage, setKoBatchStage] = useState<KnockoutStage | 'all'>('round_of_16');
  const [koBatchOpensAt, setKoBatchOpensAt] = useState<string>('');
  const [koBatchClosesAt, setKoBatchClosesAt] = useState<string>('');
  const [koBatchAllowChange, setKoBatchAllowChange] = useState<boolean>(false);
  const [koBatchSyncCountdown, setKoBatchSyncCountdown] = useState<boolean>(true);

  useEffect(() => {
    const sample =
      koBatchStage === 'all' ? matchups[0] : matchups.find((m) => m.stage === koBatchStage);
    if (sample) {
      setKoBatchOpensAt(sample.votingOpensAt || '');
      setKoBatchClosesAt(sample.votingClosesAt || '');
      setKoBatchAllowChange(Boolean(sample.allowVoteChange));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [koBatchStage, matchups.length]);

  const [confirmVoteResetScope, setConfirmVoteResetScope] = useState<string | null>(null);
  const [confirmBulkKoPublish, setConfirmBulkKoPublish] = useState<'publish' | 'unpublish' | null>(null);
  const [testFinalTenKey, setTestFinalTenKey] = useState<number>(0);
  const [watchWaitDraft, setWatchWaitDraft] = useState<number>(() =>
    typeof configDraft.minWatchSecondsBeforeVote === 'number'
      ? configDraft.minWatchSecondsBeforeVote
      : 15,
  );

  useEffect(() => {
    setWatchWaitDraft(
      typeof configDraft.minWatchSecondsBeforeVote === 'number'
        ? configDraft.minWatchSecondsBeforeVote
        : 15,
    );
  }, [configDraft.minWatchSecondsBeforeVote]);

  const savedWatchWait =
    typeof configDraft.minWatchSecondsBeforeVote === 'number'
      ? configDraft.minWatchSecondsBeforeVote
      : 15;
  const watchWaitDirty = Math.max(0, Math.min(120, Math.round(watchWaitDraft || 0))) !== savedWatchWait;

  const handleSaveWatchWait = async (overrideSeconds?: number) => {
    const cleanSeconds = Math.max(
      0,
      Math.min(120, Math.round(overrideSeconds ?? watchWaitDraft ?? 0)),
    );
    setWatchWaitDraft(cleanSeconds);
    await runAction(
      'save-watch-wait',
      async () => {
        if (isPreviewDemo) await ensureChampionshipInitialized(false);
        const saved = await saveChampionshipConfig({
          ...configDraft,
          minWatchSecondsBeforeVote: cleanSeconds,
        });
        setConfigDraft(saved);
        onConfigConfirmed?.(saved);
      },
      cleanSeconds === 0
        ? 'Espera antes do voto desativada (votação imediata).'
        : `Timer antes de votar atualizado para ${cleanSeconds}s em todas as páginas de votação!`,
    );
  };

  const activeTimer = resolveActiveCountdown(configDraft, groups, matchups, nowMs);
  const totalServerVotes = Object.values(totalVotesByContest).reduce((acc, n) => acc + n, 0);
  const groupServerVotes = groups.reduce(
    (acc, g) => acc + (totalVotesByContest[g.id] || 0),
    0,
  );
  const knockoutServerVotes = matchups.reduce(
    (acc, m) => acc + (totalVotesByContest[m.id] || 0),
    0,
  );

  const openGroupsCount = groups.filter(
    (g) => getVotingStatusInfo(g, nowMs).effectiveStatus === 'open',
  ).length;
  const openMatchupsCount = matchups.filter(
    (m) => getVotingStatusInfo(m, nowMs).effectiveStatus === 'open',
  ).length;

  const participantMap = useMemo(() => {
    const m = new Map<string, Participant>();
    for (const p of participants) m.set(p.id, p);
    return m;
  }, [participants]);

  const contestLabelMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of groups) m.set(g.id, g.name);
    for (const mat of matchups) m.set(mat.id, mat.label);
    return m;
  }, [groups, matchups]);

  const filteredGroupsForVotes = useMemo(() => {
    if (voteScopeFilter === 'knockout') return [];
    const q = voteSearch.trim().toLowerCase();
    return groups.filter((g) => {
      const total = totalVotesByContest[g.id] || 0;
      if (voteScopeFilter === 'with_votes' && total === 0) return false;
      if (!q) return true;
      const groupMembers = participants.filter((p) => p.groupId === g.id);
      return (
        g.name.toLowerCase().includes(q) ||
        g.letter.toLowerCase().includes(q) ||
        groupMembers.some((p) => p.name.toLowerCase().includes(q))
      );
    });
  }, [groups, participants, totalVotesByContest, voteScopeFilter, voteSearch]);

  const filteredMatchupsForVotes = useMemo(() => {
    if (voteScopeFilter === 'groups') return [];
    const q = voteSearch.trim().toLowerCase();
    return matchups.filter((m) => {
      if (koVoteStageFilter !== 'all' && m.stage !== koVoteStageFilter) return false;
      const hasAnyContestant = Boolean(m.participantAId || m.participantBId);
      const total = totalVotesByContest[m.id] || 0;
      if (voteScopeFilter === 'with_votes' && total === 0) return false;
      if (!hasAnyContestant && total === 0 && !q && koVoteStageFilter === 'all') return false;
      if (!q) return true;
      const partA = participantMap.get(m.participantAId);
      const partB = participantMap.get(m.participantBId);
      return (
        m.label.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        getKnockoutStageLabel(m.stage).toLowerCase().includes(q) ||
        Boolean(partA?.name.toLowerCase().includes(q)) ||
        Boolean(partB?.name.toLowerCase().includes(q))
      );
    });
  }, [matchups, participantMap, totalVotesByContest, voteScopeFilter, koVoteStageFilter, voteSearch]);

  const filteredRecentVotes = useMemo(() => {
    const list = Array.isArray(votes) ? votes : [];
    return list
      .filter((v) => recentContestFilter === 'all' || v.groupId === recentContestFilter)
      .slice(0, 40);
  }, [votes, recentContestFilter]);

  const r16List = matchups.filter((m) => m.stage === 'round_of_16');
  const r16Filled = r16List.filter((m) => Boolean(m.participantAId && m.participantBId)).length;
  const r16Open = r16List.filter((m) => m.votingStatus === 'open').length;
  const koUnlocked = isKnockoutStageUnlocked(configDraft, groups, matchups, isPreviewDemo, nowMs);

  const visibleKoMatchups =
    koBatchStage === 'all' ? matchups : matchups.filter((m) => m.stage === koBatchStage);

  const qualifiersCount =
    configDraft.qualifiedPerGroup || (configDraft.tournamentFormat === '64_8x8' ? 4 : 2);

  const executiveInsights = useMemo(() => {
    let topLeader: { name: string; votes: number; contest: string } | null = null;
    let closestDuel: { label: string; marginPct: number; votes: number } | null = null;

    for (const g of groups) {
      const { standings } = computeGroupStandings(g, participants, votesByContest);
      const first = standings[0];
      if (first && first.votes > 0 && (!topLeader || first.votes > topLeader.votes)) {
        topLeader = { name: first.participantName, votes: first.votes, contest: g.name };
      }
    }

    for (const m of matchups) {
      const { totalVotes, standings } = computeMatchupStandings(m, participants, votesByContest);
      if (totalVotes <= 0 || standings.length < 2) continue;
      const a = standings[0]?.votes || 0;
      const b = standings[1]?.votes || 0;
      const marginPct = Math.round((Math.abs(a - b) / totalVotes) * 100);
      if (!closestDuel || marginPct < closestDuel.marginPct) {
        closestDuel = { label: m.label, marginPct, votes: totalVotes };
      }
    }

    const groupsShare =
      totalServerVotes > 0 ? Math.round((groupServerVotes / totalServerVotes) * 100) : 0;
    const koShare = totalServerVotes > 0 ? 100 - groupsShare : 0;

    return { topLeader, closestDuel, groupsShare, koShare };
  }, [groups, matchups, participants, votesByContest, totalServerVotes, groupServerVotes]);

  const handleExportCsv = () => {
    const escapeCsv = (val: string | number) => {
      const s = String(val ?? '');
      return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows: string[] = ['Fase;Disputa;Participante;Posicao;Votos;Percentual;Status'];
    for (const g of groups) {
      const stInfo = getVotingStatusInfo(g, nowMs);
      const { standings } = computeGroupStandings(g, participants, votesByContest);
      for (const s of standings) {
        rows.push(
          [
            'Grupos',
            g.name,
            s.participantName,
            `${s.rank}º`,
            s.votes,
            `${s.percentage.toFixed(1)}%`,
            stInfo.label,
          ]
            .map(escapeCsv)
            .join(';'),
        );
      }
    }
    for (const m of matchups) {
      const stInfo = getVotingStatusInfo(m, nowMs);
      const { standings } = computeMatchupStandings(m, participants, votesByContest);
      for (const s of standings) {
        if (!s.participantId) continue;
        rows.push(
          [
            getKnockoutStageLabel(m.stage),
            m.label,
            s.participantName,
            `${s.rank}º`,
            s.votes,
            `${s.percentage.toFixed(1)}%`,
            stInfo.label,
          ]
            .map(escapeCsv)
            .join(';'),
        );
      }
    }
    const blob = new Blob([`\uFEFF${rows.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'campjp-placar.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Global Voting KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl border border-amber-400/25 bg-[#0e0f14] p-4 flex items-center justify-between gap-2">
          <div>
            <p className="text-zinc-400">Total Geral de Votos</p>
            <p className="font-mono-tabular text-2xl font-extrabold text-amber-400 mt-0.5">
              {totalServerVotes}
            </p>
          </div>
          <Vote className="w-5 h-5 text-amber-400 shrink-0" />
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-[#0c0e13] p-4 flex items-center justify-between gap-2">
          <div>
            <p className="text-zinc-400">Votos nos Grupos</p>
            <p className="font-mono-tabular text-2xl font-bold text-white mt-0.5">
              {groupServerVotes}
            </p>
          </div>
          <Layers className="w-5 h-5 text-zinc-400 shrink-0" />
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-[#0c0e13] p-4 flex items-center justify-between gap-2">
          <div>
            <p className="text-zinc-400">Votos no Mata-Mata</p>
            <p className="font-mono-tabular text-2xl font-bold text-white mt-0.5">
              {knockoutServerVotes}
            </p>
          </div>
          <GitBranch className="w-5 h-5 text-zinc-400 shrink-0" />
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-[#0c0e13] p-4 flex items-center justify-between gap-2">
          <div>
            <p className="text-zinc-400">Disputas Abertas Agora</p>
            <p className="font-mono-tabular text-2xl font-bold text-emerald-400 mt-0.5">
              {openGroupsCount + openMatchupsCount}
            </p>
          </div>
          <Clock className="w-5 h-5 text-emerald-400 shrink-0" />
        </div>
      </div>

      {/* Authoritative Voting Focus Panel */}
      <VotingFocusControls
        variant="panel"
        config={configDraft}
        groups={groups}
        matchups={matchups}
        isPreviewDemo={isPreviewDemo}
        busyAction={busyAction}
        nowMs={nowMs}
        runAction={runAction}
        onConfigConfirmed={onConfigConfirmed}
        onRefreshDue={onRefreshDue}
        extraActions={
          <button
            type="button"
            onClick={() => setTestFinalTenKey((k) => k + 1)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-amber-500/50 bg-amber-400/10 hover:bg-amber-400/20 text-amber-200 rounded-sm whitespace-nowrap transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Testar 10s Finais</span>
          </button>
        }
      />

      {/* Watch-Before-Vote Editable Timer Card */}
      <div className="rounded-xl border border-white/[0.07] bg-[#0c0e13] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 font-semibold text-amber-400">
            <Clock className="w-4 h-4 shrink-0" />
            <span>Tempo mínimo para assistir às edits antes de votar</span>
          </div>
          <p className="text-zinc-400 leading-relaxed max-w-2xl">
            Ativo nos Grupos e no Mata-Mata (Oitavas, Quartas, Semis e Final). Use <strong className="text-zinc-200 font-mono-tabular">0s</strong> para liberar o voto imediatamente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1">
            {[0, 10, 15, 20, 30, 45].map((sec) => {
              const active = watchWaitDraft === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setWatchWaitDraft(sec)}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-sm border font-mono-tabular font-semibold transition-colors ${
                    active
                      ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                      : 'border-zinc-800 bg-[#0b0b0e] text-zinc-400 hover:text-white hover:border-zinc-600'
                  }`}
                >
                  {sec === 0 ? '0s' : `${sec}s`}
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center gap-1.5">
            <input
              type="number"
              min={0}
              max={120}
              aria-label="Segundos de espera antes do voto"
              value={watchWaitDraft}
              onChange={(e) =>
                setWatchWaitDraft(Math.max(0, Math.min(120, Number(e.target.value) || 0)))
              }
              className="w-20 min-h-[38px] px-2.5 py-1.5 bg-[#0b0b0e] border border-zinc-700 rounded-sm text-white font-mono-tabular text-center"
            />
            <span className="text-zinc-400 font-mono-tabular">seg</span>
          </div>

          <button
            type="button"
            disabled={Boolean(busyAction) || !watchWaitDirty}
            onClick={() => void handleSaveWatchWait()}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold whitespace-nowrap disabled:opacity-45"
          >
            <Save className="w-3.5 h-3.5" />
            <span>
              {busyAction === 'save-watch-wait'
                ? 'Salvando...'
                : watchWaitDirty
                  ? 'Salvar Timer*'
                  : `Salvo (${savedWatchWait}s)`}
            </span>
          </button>
        </div>
      </div>

      {/* 4 Clean Underline Sub-Tabs */}
      <div className="border-b border-white/[0.08] flex items-center gap-1 overflow-x-auto text-xs -mb-2">
        {(
          [
            { id: 'votes', label: `Votos ao Vivo (${totalServerVotes})`, icon: BarChart3 },
            { id: 'forensics', label: 'IPs & Correlação', icon: Network },
            { id: 'oitavas', label: `Oitavas & Mata-Mata (${r16Filled}/8)`, icon: GitBranch },
            { id: 'groups', label: `Configurar Grupos (${groups.length})`, icon: Layers },
            { id: 'tools', label: 'Testes & Simulador 5s', icon: FlaskConical },
          ] as const
        ).map((sub) => {
          const Icon = sub.icon;
          const active = votingSubTab === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => setVotingSubTab(sub.id)}
              className={`min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2.5 border-b-2 font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-amber-400 text-white'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-amber-400' : ''}`} />
              <span>{sub.label}</span>
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: VER VOTOS AO VIVO (DEDICATED APURAÇÃO VIEW) */}
      {votingSubTab === 'votes' && (
        <div className="space-y-5">
          {/* Executive Insights Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-white/[0.07] bg-[#0c0e13] px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] text-zinc-500">Líder Geral (Grupos)</p>
                <p className="font-semibold text-white truncate mt-0.5">
                  {executiveInsights.topLeader ? executiveInsights.topLeader.name : 'Sem votos'}
                </p>
                {executiveInsights.topLeader && (
                  <p className="text-[11px] text-zinc-400 truncate">
                    {executiveInsights.topLeader.contest}
                  </p>
                )}
              </div>
              <span className="font-mono-tabular text-sm font-bold text-amber-400 shrink-0">
                {executiveInsights.topLeader ? `${executiveInsights.topLeader.votes}` : '0'}
              </span>
            </div>

            <div className="rounded-xl border border-white/[0.07] bg-[#0c0e13] px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] text-zinc-500">Duelo Mais Acirrado</p>
                <p className="font-semibold text-white truncate mt-0.5">
                  {executiveInsights.closestDuel ? executiveInsights.closestDuel.label : 'Aguardando votos'}
                </p>
                {executiveInsights.closestDuel && (
                  <p className="text-[11px] text-zinc-400 truncate">
                    {executiveInsights.closestDuel.votes} voto(s) no confronto
                  </p>
                )}
              </div>
              <span className="font-mono-tabular text-sm font-bold text-emerald-400 shrink-0">
                {executiveInsights.closestDuel ? `Δ ${executiveInsights.closestDuel.marginPct}%` : '—'}
              </span>
            </div>

            <div className="rounded-xl border border-white/[0.07] bg-[#0c0e13] px-4 py-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-500">Grupos vs Mata-Mata</span>
                <span className="font-mono-tabular text-zinc-300">
                  {executiveInsights.groupsShare}% / {executiveInsights.koShare}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden flex">
                <div
                  style={{ width: `${executiveInsights.groupsShare}%` }}
                  className="h-full bg-amber-400 transition-all duration-300"
                />
                <div
                  style={{ width: `${executiveInsights.koShare}%` }}
                  className="h-full bg-sky-400/80 transition-all duration-300"
                />
              </div>
            </div>
          </div>

          {/* Toolbar */}
          <div className="rounded-xl border border-white/[0.07] bg-[#0c0e13] p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'groups', label: `Grupos (${groups.length})` },
                  { id: 'knockout', label: 'Mata-Mata' },
                  { id: 'with_votes', label: 'Só Com Votos' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setVoteScopeFilter(f.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg border font-medium transition-colors whitespace-nowrap ${
                    voteScopeFilter === f.id
                      ? 'border-amber-400/60 bg-amber-400/12 text-amber-300 font-semibold'
                      : 'border-white/[0.08] bg-transparent text-zinc-400 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-none">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={voteSearch}
                  onChange={(e) => setVoteSearch(e.target.value)}
                  placeholder="Filtrar editor, grupo ou duelo..."
                  className="w-full sm:w-56 min-h-[38px] pl-8 pr-3 py-1.5 bg-[#08090c] border border-white/[0.09] focus:border-amber-400/60 focus:outline-none rounded-lg text-white placeholder:text-zinc-500"
                />
              </div>

              <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#08090c] p-0.5">
                <button
                  type="button"
                  onClick={() => setVoteViewMode('detailed')}
                  aria-label="Visualização detalhada"
                  className={`min-h-[32px] px-2.5 rounded-md inline-flex items-center gap-1.5 font-medium transition-colors ${
                    voteViewMode === 'detailed'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Detalhado</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVoteViewMode('compact')}
                  aria-label="Visualização compacta"
                  className={`min-h-[32px] px-2.5 rounded-md inline-flex items-center gap-1.5 font-medium transition-colors ${
                    voteViewMode === 'compact'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <LayoutList className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Compacto</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/[0.1] bg-[#08090c] hover:border-amber-400/50 text-zinc-200 rounded-lg font-medium whitespace-nowrap transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-zinc-300" />
                <span>CSV</span>
              </button>

              <button
                type="button"
                onClick={() => onRefreshDue?.()}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/[0.1] bg-[#08090c] hover:border-amber-400/50 text-zinc-200 rounded-lg font-medium whitespace-nowrap transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                <span>Atualizar</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.06] bg-[#0c0e13]/70 px-4 py-2.5 flex items-center gap-2.5 text-xs text-zinc-300">
            <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              <strong className="text-white">Apuração Privada:</strong> o público vê apenas
              porcentagens após você clicar em <strong className="text-amber-300">Publicar</strong>.
            </span>
          </div>

          <AdminTiebreakerPanel
            groups={groups}
            matchups={matchups}
            participants={participants}
            votesByContest={votesByContest}
            busyAction={busyAction}
            nowMs={nowMs}
            runAction={runAction}
          />

          {/* Knockout Live Scoreboards */}
          {voteScopeFilter !== 'groups' && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-base font-bold text-white">
                    Mata-Mata ({filteredMatchupsForVotes.length})
                  </h3>

                  {confirmBulkKoPublish ? (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-400/50 bg-amber-400/10 text-[11px]">
                      <span className="text-amber-200 font-medium">
                        {confirmBulkKoPublish === 'publish'
                          ? `Publicar % de ${koVoteStageFilter === 'all' ? 'TODO o mata-mata' : getKnockoutStageLabel(koVoteStageFilter)}?`
                          : `Ocultar ${koVoteStageFilter === 'all' ? 'TODO o mata-mata' : getKnockoutStageLabel(koVoteStageFilter)}?`}
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => {
                          const publish = confirmBulkKoPublish === 'publish';
                          setConfirmBulkKoPublish(null);
                          void runAction(
                            'bulk-ko-publish',
                            async () => {
                              await publishAllMatchupResults({
                                stage: koVoteStageFilter,
                                publish,
                              });
                            },
                            publish
                              ? 'Todos os votos do mata-mata foram publicados (somente %)!'
                              : 'Resultados do mata-mata colocados em sigilo novamente.',
                          );
                        }}
                        className="px-2 py-0.5 rounded bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmBulkKoPublish(null)}
                        className="px-1.5 py-0.5 text-zinc-400 hover:text-white"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <div className="inline-flex flex-wrap items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => setConfirmBulkKoPublish('publish')}
                        className="min-h-[30px] px-2.5 rounded-lg border border-amber-400/50 bg-amber-400/15 hover:bg-amber-400/25 text-amber-200 font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>
                          {koVoteStageFilter === 'all'
                            ? 'Publicar Todos (%)'
                            : `Publicar ${getKnockoutStageLabel(koVoteStageFilter)} (%)`}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => setConfirmBulkKoPublish('unpublish')}
                        className="min-h-[30px] px-2.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:border-zinc-500 text-zinc-300 font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Ocultar Todos</span>
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setKoVoteStageFilter('all')}
                    className={`min-h-[32px] px-2.5 rounded-lg font-medium transition-colors ${
                      koVoteStageFilter === 'all'
                        ? 'bg-amber-400 text-zinc-950 font-semibold'
                        : 'text-zinc-400 hover:text-white bg-zinc-900/70'
                    }`}
                  >
                    Todas fases
                  </button>
                  {knockoutStages.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setKoVoteStageFilter(st.id)}
                      className={`min-h-[32px] px-2.5 rounded-lg font-medium transition-colors whitespace-nowrap ${
                        koVoteStageFilter === st.id
                          ? 'bg-amber-400 text-zinc-950 font-semibold'
                          : 'text-zinc-400 hover:text-white bg-zinc-900/70'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
              {filteredMatchupsForVotes.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4 text-center">
                  Nenhum confronto preenchido nesta fase ainda.
                </p>
              ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredMatchupsForVotes.map((m) => {
                  const { totalVotes, standings } = computeMatchupStandings(
                    m,
                    participants,
                    votesByContest,
                  );
                  const partA = participantMap.get(m.participantAId);
                  const partB = participantMap.get(m.participantBId);
                  const entryA = standings.find((s) => s.participantId === partA?.id);
                  const entryB = standings.find((s) => s.participantId === partB?.id);
                  const votesA = entryA?.votes || 0;
                  const votesB = entryB?.votes || 0;
                  const pctA = totalVotes > 0 ? Math.round((votesA / totalVotes) * 100) : 50;
                  const pctB = totalVotes > 0 ? 100 - pctA : 50;
                  const stInfo = getVotingStatusInfo(m, nowMs);
                  const seeds = getMatchupSeedLabels(m.id, hasRoundOf32);
                  const diff = Math.abs(votesA - votesB);
                  const isOpen = m.votingStatus === 'open';

                  return (
                    <div
                      key={m.id}
                      className="studio-panel p-4 sm:p-5 rounded-xl space-y-3.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
                        <div className="min-w-0">
                          <p className="font-mono-tabular text-[11px] text-amber-400">
                            {getKnockoutStageLabel(m.stage)} · {stInfo.label}
                          </p>
                          <h4 className="font-display text-base font-bold text-white truncate">
                            {m.label}
                          </h4>
                        </div>
                        <div className="text-right font-mono-tabular shrink-0">
                          <p className="text-lg font-extrabold text-white leading-none">{totalVotes}</p>
                          <p className="text-[10px] text-zinc-500 mt-0.5">votos</p>
                        </div>
                      </div>

                      {/* Head-to-head Dual Progress Bar (GPU scaleX) */}
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-3 items-center">
                          <div className="min-w-0">
                            <p className="text-[10px] font-mono-tabular text-zinc-500">
                              {seeds.seedA}
                            </p>
                            <p className="font-semibold text-white truncate">
                              {partA ? partA.name : 'A definir'}
                            </p>
                            <p className="font-mono-tabular text-amber-400 font-bold">
                              {votesA} ({totalVotes > 0 ? `${pctA}%` : '0%'})
                            </p>
                          </div>

                          <div className="min-w-0 text-right">
                            <p className="text-[10px] font-mono-tabular text-zinc-500">
                              {seeds.seedB}
                            </p>
                            <p className="font-semibold text-white truncate">
                              {partB ? partB.name : 'A definir'}
                            </p>
                            <p className="font-mono-tabular text-zinc-200 font-bold">
                              {votesB} ({totalVotes > 0 ? `${pctB}%` : '0%'})
                            </p>
                          </div>
                        </div>

                        <div className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden relative">
                          <div
                            style={{
                              transform: `scaleX(${(totalVotes > 0 ? pctA : 50) / 100})`,
                              transformOrigin: 'left center',
                            }}
                            className="h-full w-full bg-amber-400 transition-transform duration-300"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <p className="text-[11px] font-mono-tabular text-zinc-400 truncate">
                            {totalVotes === 0
                              ? 'Sem votos ainda'
                              : votesA === votesB
                                ? 'Empate técnico'
                                : `${votesA > votesB ? partA?.name || 'Lado A' : partB?.name || 'Lado B'} +${diff}`}
                          </p>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() =>
                                void runAction(
                                  `toggle-match-open-${m.id}`,
                                  async () => {
                                    await upsertMatchup({
                                      ...m,
                                      votingStatus: isOpen ? 'closed' : 'open',
                                    });
                                  },
                                  isOpen ? `${m.label} fechado!` : `${m.label} aberto para votação!`,
                                )
                              }
                              className={`min-h-[32px] px-2.5 rounded-lg border font-medium transition-colors ${
                                isOpen
                                  ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                                  : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-amber-400/50'
                              }`}
                            >
                              {isOpen ? 'Fechar' : 'Abrir'}
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() =>
                                void runAction(
                                  `toggle-match-pub-${m.id}`,
                                  async () => {
                                    await upsertMatchup({
                                      ...m,
                                      resultsPublished: !m.resultsPublished,
                                    });
                                  },
                                  m.resultsPublished
                                    ? `Placar de ${m.label} ocultado.`
                                    : `Placar de ${m.label} publicado!`,
                                )
                              }
                              className="min-h-[32px] px-2.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:border-amber-400/50 text-zinc-200 font-medium inline-flex items-center gap-1 transition-colors"
                            >
                              {m.resultsPublished ? (
                                <>
                                  <EyeOff className="w-3 h-3" />
                                  <span>Ocultar</span>
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3 h-3" />
                                  <span>Publicar</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              )}
            </section>
          )}

          {/* Group Live Scoreboards */}
          {filteredGroupsForVotes.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2">
                <h3 className="font-display text-base font-bold text-white">
                  Votos da Fase de Grupos ({filteredGroupsForVotes.length})
                </h3>
                <span className="text-[11px] font-mono-tabular text-amber-400">
                  Zona de classificação: Top {qualifiersCount} por grupo
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {filteredGroupsForVotes.map((g) => {
                  const { totalVotes, standings } = computeGroupStandings(
                    g,
                    participants,
                    votesByContest,
                  );
                  const stInfo = getVotingStatusInfo(g, nowMs);
                  const leaderVotes = standings[0]?.votes || 0;
                  const cutoffVotes = standings[qualifiersCount - 1]?.votes || 0;

                  return (
                    <div
                      key={g.id}
                      className="rounded-xl border border-white/[0.07] bg-[#0c0e13] p-4 sm:p-5 space-y-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
                        <div>
                          <div className="flex items-center gap-2 text-[11px] font-mono-tabular">
                            <span
                              className={
                                stInfo.effectiveStatus === 'open'
                                  ? 'text-emerald-400 font-semibold'
                                  : 'text-zinc-400'
                              }
                            >
                              {stInfo.label}
                            </span>
                            <span className="text-zinc-600">·</span>
                            <span className="text-zinc-300">
                              {g.resultsPublished ? 'Publicado no site' : 'Oculto (privado)'}
                            </span>
                          </div>
                          <h4 className="font-display text-lg font-bold text-white mt-0.5">
                            {g.name}
                          </h4>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="text-right font-mono-tabular mr-1">
                            <p className="text-xl font-extrabold text-amber-400 leading-none">
                              {totalVotes}
                            </p>
                            <p className="text-[10px] text-zinc-500 mt-0.5">votos</p>
                          </div>

                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void runAction(
                                `toggle-grp-open-${g.id}`,
                                async () => {
                                  if (isPreviewDemo) await ensureChampionshipInitialized(true);
                                  await upsertGroup({
                                    ...g,
                                    votingStatus: g.votingStatus === 'open' ? 'closed' : 'open',
                                  });
                                },
                                g.votingStatus === 'open'
                                  ? `${g.name} fechado para votos.`
                                  : `${g.name} aberto para votos!`,
                              )
                            }
                            className={`min-h-[34px] px-2.5 rounded-lg border font-medium transition-colors ${
                              g.votingStatus === 'open'
                                ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                                : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-amber-400/50'
                            }`}
                          >
                            {g.votingStatus === 'open' ? 'Fechar' : 'Abrir'}
                          </button>

                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void runAction(
                                `pub-quick-${g.id}`,
                                async () => {
                                  if (isPreviewDemo) await ensureChampionshipInitialized(true);
                                  await publishGroupResults(
                                    g,
                                    participants,
                                    votesByContest,
                                    !g.resultsPublished,
                                    matchups,
                                  );
                                },
                                g.resultsPublished
                                  ? `Resultados do ${g.name} ocultados.`
                                  : `Resultados do ${g.name} publicados!`,
                              )
                            }
                            className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border font-medium transition-colors ${
                              g.resultsPublished
                                ? 'border-zinc-700 bg-[#121216] text-zinc-200 hover:border-zinc-500'
                                : 'border-amber-500/45 bg-amber-400/10 text-amber-300 hover:border-amber-400'
                            }`}
                          >
                            {g.resultsPublished ? (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>Ocultar</span>
                              </>
                            ) : (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                <span>Publicar</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {standings.length === 0 ? (
                        <p className="text-zinc-500 py-4 text-center">
                          Nenhum competidor cadastrado neste grupo.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {standings.map((s) => {
                            const member = participantMap.get(s.participantId);
                            const inQualifyingZone = s.rank <= qualifiersCount;
                            const barWidth =
                              leaderVotes > 0
                                ? Math.max(4, Math.round((s.votes / leaderVotes) * 100))
                                : 0;
                            const diffToLeader = leaderVotes - s.votes;

                            return (
                              <div
                                key={s.participantId}
                                className={`rounded-lg border ${
                                  voteViewMode === 'compact' ? 'px-3 py-2 space-y-1' : 'p-3 space-y-2'
                                } ${
                                  inQualifyingZone
                                    ? 'border-amber-400/30 bg-amber-400/[0.04]'
                                    : 'border-white/[0.06] bg-[#08090c]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span
                                      className={`w-6 h-6 rounded-md font-mono-tabular text-[11px] font-bold flex items-center justify-center shrink-0 ${
                                        s.rank === 1
                                          ? 'bg-amber-400 text-zinc-950'
                                          : inQualifyingZone
                                            ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                                            : 'bg-zinc-800 text-zinc-400'
                                      }`}
                                    >
                                      {s.rank}º
                                    </span>
                                    {voteViewMode === 'detailed' && (
                                      <ParticipantAvatar
                                        name={s.participantName}
                                        channelName={member?.channelName}
                                        avatarUrl={member?.avatarUrl}
                                        channelUrl={member?.channelUrl}
                                        sizeClass="w-7 h-7"
                                      />
                                    )}
                                    <div className="min-w-0">
                                      <p className="font-semibold text-white truncate">
                                        {s.participantName}
                                      </p>
                                      {voteViewMode === 'detailed' && (
                                        <p className="text-[11px] text-zinc-400 truncate">
                                          {inQualifyingZone
                                            ? 'Na zona de classificação'
                                            : cutoffVotes > s.votes
                                              ? `Faltam ${cutoffVotes - s.votes + 1} voto(s) p/ classificar`
                                              : 'Empate no corte'}
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  <div className="text-right font-mono-tabular shrink-0">
                                    <p className="text-sm font-bold text-white">
                                      {s.votes}{' '}
                                      <span className="text-[11px] text-zinc-400 font-normal">
                                        ({s.percentage.toFixed(1)}%)
                                      </span>
                                    </p>
                                    {voteViewMode === 'detailed' && s.rank > 1 && leaderVotes > 0 && (
                                      <p className="text-[10px] text-zinc-500">
                                        -{diffToLeader} do 1º
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <div className="h-1.5 w-full bg-zinc-900 rounded-full overflow-hidden">
                                  <div
                                    style={{ width: `${barWidth}%` }}
                                    className={`h-full transition-all ${
                                      inQualifyingZone ? 'bg-amber-400' : 'bg-zinc-600'
                                    }`}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {filteredGroupsForVotes.length === 0 && filteredMatchupsForVotes.length === 0 && (
            <div className="studio-panel p-8 rounded-sm text-center text-xs text-zinc-400">
              Nenhuma disputa encontrada para esse filtro ou busca.
            </div>
          )}

          {/* Real-time Recent Votes Stream / Auditoria */}
          <section className="studio-panel p-5 sm:p-6 rounded-sm space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Registro dos Últimos Votos ({filteredRecentVotes.length})
                </h3>
                <p className="text-zinc-400">
                  Acompanhe os votos recebidos em ordem cronológica com IP, dispositivo e comprovante.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVotingSubTab('forensics')}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 font-semibold"
                >
                  <Network className="w-3.5 h-3.5" />
                  <span>Abrir Auditoria Completa de IPs</span>
                </button>
                <select
                  value={recentContestFilter}
                  onChange={(e) => setRecentContestFilter(e.target.value)}
                  aria-label="Filtrar registro de votos por disputa"
                  className="min-h-[38px] px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                >
                  <option value="all">Todas as disputas</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                  {matchups
                    .filter((m) => (totalVotesByContest[m.id] || 0) > 0)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {filteredRecentVotes.length === 0 ? (
              <p className="text-zinc-500 py-6 text-center">
                Nenhum voto recente registrado neste filtro ainda.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-zinc-800 text-zinc-500 bg-[#08080a]">
                    <tr>
                      <th className="px-3.5 py-2.5 font-medium">Disputa</th>
                      <th className="px-3.5 py-2.5 font-medium">Editor Votado</th>
                      <th className="px-3.5 py-2.5 font-medium">IP / Sub-rede</th>
                      <th className="px-3.5 py-2.5 font-medium">Dispositivo</th>
                      <th className="px-3.5 py-2.5 font-medium">Comprovante</th>
                      <th className="px-3.5 py-2.5 font-medium text-right">Horário</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {filteredRecentVotes.map((v) => {
                      const votedMember = participantMap.get(v.participantId);
                      const contestTitle = contestLabelMap.get(v.groupId) || v.groupId.toUpperCase();
                      return (
                        <tr key={v.id} className="hover:bg-[#121216]">
                          <td className="px-3.5 py-2.5 font-mono-tabular text-amber-300">
                            {contestTitle}
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-white">
                            {votedMember?.name || v.participantId}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono-tabular text-zinc-300 whitespace-nowrap">
                            {v.voterIp ? (
                              <span>
                                {v.voterIp}
                                {v.voterIpPrefix ? (
                                  <span className="ml-1.5 text-[10px] text-zinc-500">
                                    ({v.voterIpPrefix})
                                  </span>
                                ) : null}
                              </span>
                            ) : (
                              <span className="text-zinc-500">Sem IP histórico</span>
                            )}
                          </td>
                          <td
                            className="px-3.5 py-2.5 text-zinc-400 whitespace-nowrap"
                            title={v.voterUserAgent || ''}
                          >
                            {v.voterUserAgent ? summarizeUserAgent(v.voterUserAgent) : '—'}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono-tabular text-zinc-400">
                            ····{(v.voterId || v.id).slice(-6)}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono-tabular text-zinc-400 text-right whitespace-nowrap">
                            {formatTimestamp(v.updatedAt || v.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* SUB-TAB: IPS, RAJADAS & CORRELAÇÃO */}
      {votingSubTab === 'forensics' && <AdminVoteForensicsPanel />}

      {/* SUB-TAB 2: OITAVAS & MATA-MATA */}
      {votingSubTab === 'oitavas' && (
        <div className="space-y-6">
          {/* Oitavas Readiness & 1-Click Actions */}
          <div className="studio-panel p-5 rounded-sm space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
                  <Trophy className="w-4 h-4 shrink-0" />
                  <span>Pronto para as Oitavas de Final?</span>
                </div>
                <p className="text-xs text-zinc-400">
                  <strong className="text-white font-mono-tabular">{r16Filled}/8</strong> duelos
                  das Oitavas preenchidos ·{' '}
                  <strong className="text-white font-mono-tabular">{r16Open}/8</strong> com votação
                  aberta · Página /chaveamento:{' '}
                  <strong className={koUnlocked ? 'text-emerald-400' : 'text-amber-300'}>
                    {koUnlocked ? 'Liberada ao Público' : 'Aguardando Liberação'}
                  </strong>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runAction(
                      'voting-focus-oitavas-btn',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(false);
                        const saved = await updateVotingFocusConfig({
                          votingFocusEnabled: true,
                          votingFocusMode: true,
                          votingFocusScope: 'round_of_16',
                          votingFocusGroupId: 'o1',
                        });
                        onConfigConfirmed?.(saved);
                      },
                      'Foco da Home atualizado para as Oitavas de Final!',
                    )
                  }
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-45"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Focar Oitavas na Home</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(busyAction) || participants.length === 0}
                  onClick={() =>
                    void runAction(
                      'populate-stage-from-voting',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(true);
                        else if (!matchupsPersisted) await initializeMatchupsInFirestore();
                        if (hasRoundOf32) {
                          await populateRoundOf32FromGroups();
                        } else {
                          await populateRoundOf16FromGroups(groups, participants, votesByContest, matchups);
                        }
                      },
                      hasRoundOf32
                        ? '32 classificados preenchidos nos 16-avos de Final!'
                        : '16 classificados dos grupos (1º × 2º) preenchidos nas Oitavas de Final!',
                    )
                  }
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40"
                >
                  <Trophy className="w-3.5 h-3.5" />
                  <span>
                    {hasRoundOf32
                      ? 'Puxar 32 p/ 16-avos'
                      : 'Puxar 16 Classificados p/ Oitavas'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => {
                    const nextUnlocked = !configDraft.knockoutUnlocked;
                    const nextConfig = { ...configDraft, knockoutUnlocked: nextUnlocked };
                    setConfigDraft(nextConfig);
                    void runAction(
                      'toggle-ko-unlock-voting',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(false, nextConfig);
                        else await saveChampionshipConfig(nextConfig);
                      },
                      nextUnlocked
                        ? '/chaveamento LIBERADO ao público!'
                        : 'Liberação manual do /chaveamento desativada.',
                    );
                  }}
                  className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold rounded-sm border ${
                    configDraft.knockoutUnlocked
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-zinc-700 bg-[#121216] text-zinc-200 hover:border-amber-400/60'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    {configDraft.knockoutUnlocked
                      ? 'Chaveamento Liberado (Manual)'
                      : 'Liberar /chaveamento Agora'}
                  </span>
                </button>
              </div>
            </div>

            {/* Batch Schedule for Knockout Stages */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="font-display text-sm font-bold text-white">
                  Horários & Abertura em Bloco do Mata-Mata
                </p>
                <p className="text-xs text-zinc-400">
                  Agende data de início e encerramento para toda uma fase (ex: todas as 8 Oitavas).
                </p>
              </div>
              <CountdownTimer
                targetIso={activeTimer.targetIso}
                label={activeTimer.label}
                phase={activeTimer.phase}
                isDefaultCycle={activeTimer.isDefaultCycle}
                variant="inline"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end">
              <div className="md:col-span-3">
                <label className="block text-zinc-300 mb-1.5 font-medium">Fase do Mata-Mata</label>
                <select
                  value={koBatchStage}
                  onChange={(e) => setKoBatchStage(e.target.value as KnockoutStage | 'all')}
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                >
                  {knockoutStages.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.label} ({st.count} duelo{st.count > 1 ? 's' : ''})
                    </option>
                  ))}
                  <option value="all">
                    Todo o Mata-Mata ({hasRoundOf32 ? 31 : 15} duelos)
                  </option>
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-zinc-300 mb-1.5 font-medium">Início da fase</label>
                <input
                  type="datetime-local"
                  value={toDatetimeLocalValue(koBatchOpensAt)}
                  onChange={(e) => setKoBatchOpensAt(parseDatetimeLocalInput(e.target.value).iso)}
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                />
              </div>

              <div className="md:col-span-3">
                <label className="block text-zinc-300 mb-1.5 font-medium">Fim da fase</label>
                <input
                  type="datetime-local"
                  value={toDatetimeLocalValue(koBatchClosesAt)}
                  onChange={(e) => setKoBatchClosesAt(parseDatetimeLocalInput(e.target.value).iso)}
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                />
              </div>

              <div className="md:col-span-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runAction(
                      'ko-batch-scheduled',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(true);
                        else if (!matchupsPersisted) await initializeMatchupsInFirestore();
                        await bulkUpdateMatchupsScheduleByStage(matchups, koBatchStage, {
                          votingStatus: 'scheduled',
                          votingOpensAt: koBatchOpensAt,
                          votingClosesAt: koBatchClosesAt,
                          allowVoteChange: koBatchAllowChange,
                        });
                        if (koBatchSyncCountdown) {
                          const curNowMs = Date.now();
                          const opensMs = koBatchOpensAt ? Date.parse(koBatchOpensAt) : 0;
                          const isFuture = !Number.isNaN(opensMs) && opensMs > curNowMs;
                          const stageName =
                            koBatchStage === 'all'
                              ? 'Mata-Mata'
                              : knockoutStages.find((s) => s.id === koBatchStage)?.label ||
                                'Mata-Mata';
                          const nextConfig = {
                            ...configDraft,
                            countdownEndsAt: (isFuture ? koBatchOpensAt : koBatchClosesAt) || '',
                            countdownLabel: isFuture
                              ? `Início · ${stageName}`
                              : koBatchClosesAt
                                ? `Encerramento · ${stageName}`
                                : '',
                          };
                          setConfigDraft(nextConfig);
                          await saveChampionshipConfig(nextConfig);
                        }
                      },
                      'Horários aplicados e confrontos agendados!',
                    )
                  }
                  className="flex-1 min-h-[38px] px-3 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap disabled:opacity-40"
                >
                  Agendar Fase
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runAction(
                      'ko-batch-open',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(true);
                        else if (!matchupsPersisted) await initializeMatchupsInFirestore();
                        await bulkUpdateMatchupsScheduleByStage(matchups, koBatchStage, {
                          votingStatus: 'open',
                          votingOpensAt: koBatchOpensAt,
                          votingClosesAt: koBatchClosesAt,
                          allowVoteChange: koBatchAllowChange,
                        });
                      },
                      'Confrontos selecionados abertos para votação!',
                    )
                  }
                  className="min-h-[38px] px-3 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap disabled:opacity-40"
                >
                  Abrir Fase
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runAction(
                      'ko-batch-close',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(true);
                        else if (!matchupsPersisted) await initializeMatchupsInFirestore();
                        await bulkUpdateMatchupsScheduleByStage(matchups, koBatchStage, {
                          votingStatus: 'closed',
                          votingOpensAt: koBatchOpensAt,
                          votingClosesAt: koBatchClosesAt,
                          allowVoteChange: koBatchAllowChange,
                        });
                      },
                      'Confrontos selecionados encerrados.',
                    )
                  }
                  className="min-h-[38px] px-3 py-2 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm whitespace-nowrap disabled:opacity-40"
                >
                  Encerrar
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={koBatchAllowChange}
                    onChange={(e) => setKoBatchAllowChange(e.target.checked)}
                    className="accent-amber-400 w-3.5 h-3.5"
                  />
                  <span>Permitir trocar voto na fase</span>
                </label>
                <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={koBatchSyncCountdown}
                    onChange={(e) => setKoBatchSyncCountdown(e.target.checked)}
                    className="accent-amber-400 w-3.5 h-3.5"
                  />
                  <span>Sincronizar cronômetro principal</span>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setKoBatchOpensAt(new Date().toISOString());
                    setKoBatchClosesAt(new Date(Date.now() + 24 * 3600 * 1000).toISOString());
                  }}
                  className="px-2.5 py-1 border border-zinc-800 bg-[#121216] hover:border-zinc-500 text-zinc-300 rounded-sm font-mono-tabular"
                >
                  Agora → +24h
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setDate(d.getDate() + 1);
                    d.setHours(20, 0, 0, 0);
                    setKoBatchOpensAt(d.toISOString());
                    setKoBatchClosesAt(new Date(d.getTime() + 48 * 3600 * 1000).toISOString());
                  }}
                  className="px-2.5 py-1 border border-zinc-800 bg-[#121216] hover:border-zinc-500 text-zinc-300 rounded-sm font-mono-tabular"
                >
                  Amanhã 20h (+48h)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setKoBatchOpensAt('');
                    setKoBatchClosesAt('');
                  }}
                  className="px-2.5 py-1 text-zinc-500 hover:text-zinc-200 border border-zinc-800 rounded-sm"
                >
                  Limpar datas
                </button>
              </div>
            </div>
          </div>

          {/* Live Control Grid for Selected Knockout Stage */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleKoMatchups.map((m) => {
              const { totalVotes, standings } = computeMatchupStandings(
                m,
                participants,
                votesByContest,
              );
              const partA = participants.find((p) => p.id === m.participantAId);
              const partB = participants.find((p) => p.id === m.participantBId);
              const seeds = getMatchupSeedLabels(m.id, hasRoundOf32);
              return (
                <div key={m.id} className="studio-panel p-4 rounded-sm space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
                    <div className="min-w-0">
                      <p className="font-mono-tabular text-[11px] text-zinc-500 uppercase">
                        {m.id} · {totalVotes} votos ·{' '}
                        {m.votingStatus === 'open'
                          ? 'Aberta'
                          : m.votingStatus === 'closed'
                            ? 'Encerrada'
                            : 'Agendada'}
                      </p>
                      <h4 className="font-display text-sm font-bold text-white truncate">
                        {m.label}
                      </h4>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {(['scheduled', 'open', 'closed'] as VotingStatus[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runAction(
                              `ko-vote-st-${m.id}-${st}`,
                              async () => {
                                if (isPreviewDemo) await ensureChampionshipInitialized(true);
                                else if (!matchupsPersisted) await initializeMatchupsInFirestore();
                                await upsertMatchup({ ...m, votingStatus: st });
                              },
                              `${m.label} atualizado.`,
                            )
                          }
                          className={`px-2 py-1 rounded-sm border text-[11px] ${
                            m.votingStatus === st
                              ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                              : 'border-zinc-800 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {st === 'open' ? 'Abrir' : st === 'closed' ? 'Fechar' : 'Agendar'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="px-2.5 py-2 border border-zinc-800/80 bg-[#08080a] rounded-sm">
                      <p className="text-[10px] font-mono-tabular text-zinc-500">{seeds.seedA}</p>
                      <p className="font-medium text-zinc-100 truncate">
                        {partA ? partA.name : 'A definir'}
                      </p>
                      {standings.find((s) => s.participantId === partA?.id) && (
                        <p className="font-mono-tabular text-[11px] text-amber-300 mt-0.5">
                          {standings.find((s) => s.participantId === partA?.id)?.votes || 0} votos
                        </p>
                      )}
                    </div>
                    <div className="px-2.5 py-2 border border-zinc-800/80 bg-[#08080a] rounded-sm">
                      <p className="text-[10px] font-mono-tabular text-zinc-500">{seeds.seedB}</p>
                      <p className="font-medium text-zinc-100 truncate">
                        {partB ? partB.name : 'A definir'}
                      </p>
                      {standings.find((s) => s.participantId === partB?.id) && (
                        <p className="font-mono-tabular text-[11px] text-amber-300 mt-0.5">
                          {standings.find((s) => s.participantId === partB?.id)?.votes || 0} votos
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: CONFIGURAR GRUPOS (A-H) */}
      {votingSubTab === 'groups' && (
        <div className="space-y-6">
          <div className="studio-panel p-5 rounded-sm space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Início, Fim e Cronômetro de Todos os 8 Grupos (A–H)</span>
                </div>
                <p className="text-xs text-zinc-400">
                  Defina em um só lugar quando os 8 grupos abrem e fecham.
                </p>
              </div>

              <CountdownTimer
                targetIso={activeTimer.targetIso}
                label={activeTimer.label}
                phase={activeTimer.phase}
                isDefaultCycle={activeTimer.isDefaultCycle}
                variant="inline"
              />
            </div>

            {groups.some((g) => g.resultsPublished) && (
              <div className="border border-amber-500/45 bg-amber-500/10 px-4 py-3 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <p className="text-amber-300 font-semibold">
                    Grupos com resultados publicados (
                    {groups.filter((g) => g.resultsPublished).length}/{groups.length})
                  </p>
                  <p className="text-zinc-300">
                    Se precisar ocultar resultados na página Resultados, clique ao lado (seus votos
                    continuam salvos).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runAction(
                      'unpublish-all-groups',
                      async () => {
                        await unpublishAllGroupResults(groups, participants);
                      },
                      'Resultados publicados foram ocultados do site público.',
                    )
                  }
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap shrink-0 disabled:opacity-45"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Ocultar Todos os Resultados</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end">
              <div className="md:col-span-4">
                <label className="block text-zinc-300 mb-1.5 font-medium">
                  Início de todos os grupos
                </label>
                <input
                  type="datetime-local"
                  value={toDatetimeLocalValue(batchOpensAt)}
                  onChange={(e) => {
                    const { iso } = parseDatetimeLocalInput(e.target.value);
                    setBatchOpensAt(iso);
                  }}
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                />
              </div>

              <div className="md:col-span-4">
                <label className="block text-zinc-300 mb-1.5 font-medium">
                  Fim de todos os grupos
                </label>
                <input
                  type="datetime-local"
                  value={toDatetimeLocalValue(batchClosesAt)}
                  onChange={(e) => {
                    const { iso } = parseDatetimeLocalInput(e.target.value);
                    setBatchClosesAt(iso);
                  }}
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                />
              </div>

              <div className="md:col-span-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(busyAction) || groups.length === 0}
                  onClick={() =>
                    void runAction(
                      'bulk-schedule-all-scheduled',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(true);
                        await bulkUpdateAllGroupsSchedule(groups, {
                          votingStatus: 'scheduled',
                          votingOpensAt: batchOpensAt,
                          votingClosesAt: batchClosesAt,
                          allowVoteChange: batchAllowChange,
                        });
                        if (batchSyncCountdown) {
                          const opensMs = batchOpensAt ? Date.parse(batchOpensAt) : 0;
                          const isFutureStart = !Number.isNaN(opensMs) && opensMs > Date.now();
                          const targetIso = isFutureStart ? batchOpensAt : batchClosesAt;
                          const targetLabel = isFutureStart
                            ? 'Início da Votação · Todos os Grupos'
                            : batchClosesAt
                              ? 'Encerramento · Fase de Grupos'
                              : '';
                          const nextConfig = {
                            ...configDraft,
                            countdownEndsAt: targetIso || '',
                            countdownLabel: targetLabel,
                          };
                          setConfigDraft(nextConfig);
                          await saveChampionshipConfig(nextConfig);
                        }
                      },
                      'Todos os 8 grupos foram agendados em sincronia!',
                    )
                  }
                  className="min-h-[40px] flex-1 px-3.5 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-40 whitespace-nowrap"
                >
                  Agendar (Sincronizado)
                </button>

                <button
                  type="button"
                  disabled={Boolean(busyAction) || groups.length === 0}
                  onClick={() =>
                    void runAction(
                      'bulk-schedule-all',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(true);
                        await bulkUpdateAllGroupsSchedule(groups, {
                          votingStatus: 'open',
                          votingOpensAt: batchOpensAt,
                          votingClosesAt: batchClosesAt,
                          allowVoteChange: batchAllowChange,
                        });
                        if (batchSyncCountdown) {
                          const opensMs = batchOpensAt ? Date.parse(batchOpensAt) : 0;
                          const isFutureStart = !Number.isNaN(opensMs) && opensMs > Date.now();
                          const targetIso = isFutureStart ? batchOpensAt : batchClosesAt;
                          const targetLabel = isFutureStart
                            ? 'Início da Votação · Todos os Grupos'
                            : batchClosesAt
                              ? 'Encerramento · Fase de Grupos'
                              : '';
                          const nextConfig = {
                            ...configDraft,
                            countdownEndsAt: targetIso || '',
                            countdownLabel: targetLabel,
                          };
                          setConfigDraft(nextConfig);
                          await saveChampionshipConfig(nextConfig);
                        }
                      },
                      'Horários aplicados nos 8 grupos (A–H)!',
                    )
                  }
                  className="min-h-[40px] px-3.5 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40 whitespace-nowrap"
                >
                  Aplicar & Abrir
                </button>
              </div>
            </div>

            {(batchOpensAt || batchClosesAt) && (
              <div className="px-3.5 py-2 rounded-sm border border-zinc-800 bg-[#08080a] text-xs text-zinc-300">
                Janela selecionada:{' '}
                {batchOpensAt ? formatDateTimeBR(batchOpensAt) : 'agora'}{' '}
                {batchClosesAt ? `até ${formatDateTimeBR(batchClosesAt)}` : '(sem prazo final)'}.
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchAllowChange}
                    onChange={(e) => setBatchAllowChange(e.target.checked)}
                    className="accent-amber-400 w-3.5 h-3.5"
                  />
                  <span>Permitir trocar voto em todos</span>
                </label>
                <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchSyncCountdown}
                    onChange={(e) => setBatchSyncCountdown(e.target.checked)}
                    className="accent-amber-400 w-3.5 h-3.5"
                  />
                  <span>Atualizar cronômetro principal</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBatchOpensAt(new Date().toISOString());
                    setBatchClosesAt(new Date(Date.now() + 48 * 3600 * 1000).toISOString());
                  }}
                  className="px-2.5 py-1 border border-zinc-800 bg-[#121216] hover:border-zinc-500 text-zinc-300 rounded-sm font-mono-tabular"
                >
                  Agora → +48h
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBatchOpensAt('');
                    setBatchClosesAt('');
                  }}
                  className="px-2.5 py-1 text-zinc-500 hover:text-zinc-200 border border-zinc-800 rounded-sm"
                >
                  Limpar datas
                </button>
              </div>
            </div>

            <div className="border-t border-zinc-800/80 pt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(busyAction) || groups.length === 0}
                  onClick={() =>
                    void runAction(
                      'bulk-open-groups',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(true);
                        await bulkUpdateGroupsVotingStatus(groups, 'open');
                      },
                      'Todos os 8 grupos abertos agora.',
                    )
                  }
                  className="min-h-[38px] px-3 py-1.5 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40"
                >
                  Abrir Todos
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction) || groups.length === 0}
                  onClick={() =>
                    void runAction(
                      'bulk-close-groups',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(true);
                        await bulkUpdateGroupsVotingStatus(groups, 'closed');
                      },
                      'Todos os 8 grupos encerrados.',
                    )
                  }
                  className="min-h-[38px] px-3 py-1.5 font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm disabled:opacity-40"
                >
                  Encerrar Todos
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction) || groups.length === 0}
                  onClick={() =>
                    void runAction(
                      'publish-all-sync-bracket',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(true);
                        await publishAllGroupsAndSyncBracket(
                          groups,
                          participants,
                          votesByContest,
                          matchups,
                        );
                      },
                      'Resultados finais publicados em todos os grupos e chaveamento atualizado automaticamente!',
                    )
                  }
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-40"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>Finalizar & Atualizar Chaveamento</span>
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {groups.map((g) => {
              const { totalVotes, standings } = computeGroupStandings(
                g,
                participants,
                votesByContest,
              );
              return (
                <div key={g.id} className="studio-panel rounded-sm p-5 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-3.5">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-zinc-500">
                        <span>Chave {g.letter}</span>
                        <span>·</span>
                        <span className="font-mono-tabular text-zinc-300">{totalVotes} votos</span>
                        <span>·</span>
                        <span>{g.resultsPublished ? 'Publicado' : 'Oculto'}</span>
                      </div>
                      <h3 className="font-display text-lg font-semibold text-white mt-0.5">
                        {g.name}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {(['scheduled', 'open', 'closed'] as VotingStatus[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runAction(
                              `status-${g.id}`,
                              async () => {
                                if (isPreviewDemo) await ensureChampionshipInitialized(true);
                                await upsertGroup({ ...g, votingStatus: st });
                              },
                              `Status do ${g.name} alterado.`,
                            )
                          }
                          className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors ${
                            g.votingStatus === st
                              ? 'bg-zinc-100 border-zinc-100 text-zinc-950'
                              : 'bg-[#121216] border-zinc-800 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {st === 'open' ? 'Abrir' : st === 'closed' ? 'Encerrar' : 'Agendar'}
                        </button>
                      ))}

                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() =>
                          void runAction(
                            `pub-${g.id}`,
                            async () => {
                              if (isPreviewDemo) await ensureChampionshipInitialized(true);
                              await publishGroupResults(
                                g,
                                participants,
                                votesByContest,
                                !g.resultsPublished,
                                matchups,
                              );
                            },
                            g.resultsPublished
                              ? `Resultados do ${g.name} ocultados.`
                              : `Resultados do ${g.name} publicados e classificados enviados ao Chaveamento!`,
                          )
                        }
                        className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors ${
                          g.resultsPublished
                            ? 'border-zinc-700 bg-[#121216] text-zinc-200 hover:border-zinc-500'
                            : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:border-amber-400'
                        }`}
                      >
                        {g.resultsPublished ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Ocultar</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Publicar & Enviar</span>
                          </>
                        )}
                      </button>

                      {confirmVoteResetScope === `g:${g.id}` ? (
                        <div className="inline-flex items-center gap-1.5 border border-red-800/70 bg-red-950/30 px-2 py-1 rounded-sm">
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() => {
                              setConfirmVoteResetScope(null);
                              void runAction(
                                `clear-v-${g.id}`,
                                async () => {
                                  await clearVotesForContests({
                                    contestIds: [g.id],
                                    groups,
                                    matchups,
                                    participants,
                                  });
                                },
                                `Votos do ${g.name} limpos.`,
                              );
                            }}
                            className="px-2 py-0.5 text-[11px] font-semibold bg-red-500 hover:bg-red-400 text-white rounded-sm"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmVoteResetScope(null)}
                            className="px-1.5 py-0.5 text-[11px] text-zinc-400 hover:text-white"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(busyAction) || totalVotes === 0}
                          onClick={() => setConfirmVoteResetScope(`g:${g.id}`)}
                          className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-300 border border-red-900/50 hover:border-red-700 rounded-sm disabled:opacity-35"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Limpar</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block text-zinc-400 mb-1">Abertura programada</label>
                      <input
                        type="datetime-local"
                        disabled={Boolean(busyAction)}
                        value={toDatetimeLocalValue(g.votingOpensAt)}
                        onChange={(e) => {
                          const { iso } = parseDatetimeLocalInput(e.target.value);
                          void runAction(
                            `open-at-${g.id}`,
                            async () => {
                              if (isPreviewDemo) await ensureChampionshipInitialized(true);
                              await upsertGroup({ ...g, votingOpensAt: iso });
                            },
                            `Abertura do ${g.name} atualizada.`,
                          );
                        }}
                        className="w-full px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-400 mb-1">Encerramento programado</label>
                      <input
                        type="datetime-local"
                        disabled={Boolean(busyAction)}
                        value={toDatetimeLocalValue(g.votingClosesAt)}
                        onChange={(e) => {
                          const { iso } = parseDatetimeLocalInput(e.target.value);
                          void runAction(
                            `close-at-${g.id}`,
                            async () => {
                              if (isPreviewDemo) await ensureChampionshipInitialized(true);
                              await upsertGroup({ ...g, votingClosesAt: iso });
                            },
                            `Encerramento do ${g.name} atualizado.`,
                          );
                        }}
                        className="w-full px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                      />
                    </div>
                    <div className="flex items-end">
                      <label className="w-full flex items-center justify-between px-3 py-1.5 border border-zinc-800 bg-[#121216] rounded-sm cursor-pointer">
                        <span className="text-zinc-300">Permitir trocar voto</span>
                        <input
                          type="checkbox"
                          disabled={Boolean(busyAction)}
                          checked={g.allowVoteChange}
                          onChange={(e) =>
                            void runAction(
                              `change-${g.id}`,
                              async () => {
                                if (isPreviewDemo) await ensureChampionshipInitialized(true);
                                await upsertGroup({ ...g, allowVoteChange: e.target.checked });
                              },
                              `Alteração de voto atualizada no ${g.name}.`,
                            )
                          }
                          className="accent-zinc-200 w-4 h-4"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
                    {standings.map((s) => (
                      <div
                        key={s.participantId}
                        className="px-3 py-2 border border-zinc-800/80 bg-[#08080a] rounded-sm flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="truncate text-zinc-300">
                          {s.rank}º {s.participantName}
                        </span>
                        <span className="font-mono-tabular text-zinc-200 shrink-0">
                          {s.votes} ({s.percentage.toFixed(0)}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: TESTES GERAIS, SIMULADOR 5s & LIMPEZA */}
      {votingSubTab === 'tools' && (
        <div className="space-y-6">
          <AdminTestSuitePanel
            groups={groups}
            matchups={matchups}
            participants={participants}
            matchupsPersisted={matchupsPersisted}
            isPreviewDemo={isPreviewDemo}
            hasRoundOf32={hasRoundOf32}
            nowMs={nowMs}
          />

          <div className="border border-red-900/40 bg-[#0b0b0e] p-5 rounded-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-medium text-red-300">
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Limpar Votos de Teste / Zerar Votação</span>
                </div>
                <p className="text-xs text-zinc-400">
                  Remove os votos e comprovantes no servidor. Nunca altera inscrições nem
                  participantes.
                </p>
              </div>
              <span className="font-mono-tabular text-xs text-zinc-300 shrink-0">
                {totalServerVotes} voto{totalServerVotes === 1 ? '' : 's'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              {(
                [
                  {
                    scope: 'all',
                    label: `Limpar TODOS os Votos (${totalServerVotes})`,
                    contestIds: 'all' as const,
                    disabled: totalServerVotes === 0,
                    msg: 'Todos os votos e bloqueios de teste foram limpos!',
                  },
                  {
                    scope: 'groups',
                    label: `Limpar Só Votos dos Grupos (${groupServerVotes})`,
                    contestIds: groups.map((g) => g.id),
                    disabled: groupServerVotes === 0,
                    msg: 'Votos da Fase de Grupos limpos com sucesso!',
                  },
                  {
                    scope: 'knockout',
                    label: `Limpar Só Votos do Mata-Mata (${knockoutServerVotes})`,
                    contestIds: matchups.map((m) => m.id),
                    disabled: knockoutServerVotes === 0,
                    msg: 'Votos do Mata-Mata limpos com sucesso!',
                  },
                ] as const
              ).map((btn) =>
                confirmVoteResetScope === btn.scope ? (
                  <div
                    key={btn.scope}
                    className="inline-flex items-center gap-2 border border-red-800/70 bg-red-950/30 px-3 py-1.5 rounded-sm"
                  >
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => {
                        setConfirmVoteResetScope(null);
                        void runAction(
                          `clear-votes-${btn.scope}`,
                          async () => {
                            await clearVotesForContests({
                              contestIds: btn.contestIds,
                              groups,
                              matchups,
                              participants,
                            });
                          },
                          btn.msg,
                        );
                      }}
                      className="px-2.5 py-1 text-xs font-semibold bg-red-500 hover:bg-red-400 text-white rounded-sm"
                    >
                      Confirmar Limpeza
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmVoteResetScope(null)}
                      className="px-2 py-1 text-xs text-zinc-400 hover:text-white"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button
                    key={btn.scope}
                    type="button"
                    disabled={Boolean(busyAction) || btn.disabled}
                    onClick={() => setConfirmVoteResetScope(btn.scope)}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm border transition-colors disabled:opacity-35 ${
                      btn.scope === 'all'
                        ? 'border-red-900/60 bg-red-950/20 text-red-200 hover:border-red-600'
                        : 'border-zinc-800 bg-[#121216] text-zinc-300 hover:border-red-800/60 hover:text-red-200'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{btn.label}</span>
                  </button>
                ),
              )}
            </div>
          </div>
        </div>
      )}

      <FinalCountdownCelebration
        targetIso={activeTimer.targetIso}
        phase={activeTimer.phase}
        isDefaultCycle={activeTimer.isDefaultCycle}
        contestLabel={activeTimer.label}
        testTriggerKey={testFinalTenKey}
      />
    </div>
  );
}
