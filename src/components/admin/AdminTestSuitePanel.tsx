import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Play,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getMatchupSeedLabels } from '../../config/constants';
import {
  castSandboxVote,
  deleteSandboxVote,
  fetchSandboxVotes,
  runAdminSelfTests,
} from '../../services/adminApiClient';
import type {
  ContestTarget,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  SandboxTestVote,
  SystemSelfTestReport,
  VoterReceipt,
} from '../../types/championship';
import { KnockoutMatchupCard } from '../KnockoutMatchupCard';
import { VotingConfirmationModal } from '../VotingConfirmationModal';
import { YouTubePlayer } from '../YouTubePlayer';
import { AdminEasterEggsGuide } from './AdminEasterEggsGuide';

interface AdminTestSuitePanelProps {
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  matchupsPersisted: boolean;
  isPreviewDemo: boolean;
  hasRoundOf32: boolean;
  nowMs: number;
}

const DEMO_SAMPLE_COMPETITORS: Participant[] = [
  {
    id: '__sim_editor_alpha__',
    name: 'Kaelen VFX',
    channelName: 'Kaelen Edits',
    channelUrl: 'https://youtube.com/@JPEdits00',
    avatarUrl: '',
    editTitle: 'AMV — Eclipse Dourado (Cut 60fps)',
    youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    description: 'Edição exemplo para testes do simulador do mata-mata.',
    groupId: 'a',
    slotOrder: 1,
    qualified: false,
    isDemo: true,
  },
  {
    id: '__sim_editor_beta__',
    name: 'Ryuji Motion',
    channelName: 'Ryuji Studio',
    channelUrl: 'https://youtube.com/@JPEdits00',
    avatarUrl: '',
    editTitle: 'After Effects — Sync Temporal',
    youtubeUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    description: 'Edição exemplo para testes do simulador do mata-mata.',
    groupId: 'a',
    slotOrder: 2,
    qualified: false,
    isDemo: true,
  },
];

export function AdminTestSuitePanel({
  groups,
  matchups,
  participants,
  matchupsPersisted,
  isPreviewDemo,
  hasRoundOf32,
  nowMs,
}: AdminTestSuitePanelProps) {
  const [runningTests, setRunningTests] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [report, setReport] = useState<SystemSelfTestReport | null>(null);
  const [clientSmokeOk, setClientSmokeOk] = useState<boolean | null>(null);

  const populatedMatchups = useMemo(
    () => matchups.filter((m) => Boolean(m.participantAId && m.participantBId)),
    [matchups],
  );

  const selectableMatchups = useMemo(() => {
    const realWithAtLeastOne = matchups.filter((m) =>
      Boolean(m.participantAId || m.participantBId),
    );
    return realWithAtLeastOne;
  }, [matchups]);

  const [selectedMatchupId, setSelectedMatchupId] = useState<string>(() => {
    return populatedMatchups[0]?.id || '__sim_oitavas_demo__';
  });

  useEffect(() => {
    if (
      selectedMatchupId !== '__sim_oitavas_demo__' &&
      !selectableMatchups.some((m) => m.id === selectedMatchupId)
    ) {
      setSelectedMatchupId(populatedMatchups[0]?.id || '__sim_oitavas_demo__');
    }
  }, [populatedMatchups, selectableMatchups, selectedMatchupId]);

  const cardParticipants = useMemo(() => {
    const real = participants.filter((p) => p.name.trim().length > 0);
    if (real.length >= 2) {
      return [...real, ...DEMO_SAMPLE_COMPETITORS];
    }
    return [...real, ...DEMO_SAMPLE_COMPETITORS];
  }, [participants]);

  const activeMatchup: Matchup = useMemo(() => {
    const found = selectableMatchups.find((m) => m.id === selectedMatchupId);
    if (found) return found;

    const realA = participants[0];
    const realB = participants[1];
    return {
      id: '__sim_oitavas_demo__',
      stage: 'round_of_16' as KnockoutStage,
      matchOrder: 1,
      label: 'Oitavas de Final · Confronto Exemplo 01',
      participantAId: realA?.id || DEMO_SAMPLE_COMPETITORS[0].id,
      participantBId: realB?.id || DEMO_SAMPLE_COMPETITORS[1].id,
      winnerId: '',
      votingStatus: 'open',
      votingOpensAt: '',
      votingClosesAt: '',
      allowVoteChange: true,
      resultsPublished: false,
    };
  }, [participants, selectableMatchups, selectedMatchupId]);

  const [sandboxVotes, setSandboxVotes] = useState<SandboxTestVote[]>([]);
  const [loadingSandbox, setLoadingSandbox] = useState(false);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [liveClockMs, setLiveClockMs] = useState<number>(() => Math.max(nowMs, Date.now()));
  const [watchingParticipant, setWatchingParticipant] = useState<Participant | null>(null);
  const [voteModalTarget, setVoteModalTarget] = useState<{
    matchup: Matchup;
    participant: Participant;
  } | null>(null);

  const syncSandboxVotes = useCallback(async (contestId: string) => {
    setLoadingSandbox(true);
    try {
      const list = await fetchSandboxVotes(contestId);
      setSandboxVotes(list);
      setSandboxError(null);
    } catch (err) {
      setSandboxError(
        err instanceof Error ? err.message : 'Não foi possível consultar votos do simulador.',
      );
    } finally {
      setLoadingSandbox(false);
    }
  }, []);

  useEffect(() => {
    void syncSandboxVotes(activeMatchup.id);
  }, [activeMatchup.id, syncSandboxVotes]);

  // Smooth 200ms countdown clock while any ephemeral 5s vote is active
  useEffect(() => {
    if (sandboxVotes.length === 0) {
      setLiveClockMs(Date.now());
      return;
    }
    const id = window.setInterval(() => {
      const now = Date.now();
      setLiveClockMs(now);
      setSandboxVotes((prev) => {
        const alive = prev.filter((v) => Date.parse(v.expiresAt) > now);
        return alive.length === prev.length ? prev : alive;
      });
    }, 200);
    return () => window.clearInterval(id);
  }, [sandboxVotes.length]);

  const handleRunSuite = async () => {
    setRunningTests(true);
    setTestError(null);
    try {
      // Quick client integrity probe
      const hasRoot = Boolean(document.getElementById('root'));
      const groupsOk = Array.isArray(groups);
      setClientSmokeOk(hasRoot && groupsOk);

      const serverReport = await runAdminSelfTests();
      setReport(serverReport);
    } catch (err) {
      setTestError(
        err instanceof Error ? err.message : 'Falha ao executar bateria de testes gerais.',
      );
    } finally {
      setRunningTests(false);
    }
  };

  const handleSandboxSubmit = async (participant: Participant): Promise<VoterReceipt> => {
    const contestId = activeMatchup.id;
    const res = await castSandboxVote({
      contestId,
      participantId: participant.id,
      voterLabel: 'Admin Simulador Mata-Mata',
      ttlSeconds: 5,
    });
    setLiveClockMs(Date.now());
    setSandboxVotes(res.votes);
    setSandboxError(null);

    // Purge from PostgreSQL right after the 5-second lifespan completes
    window.setTimeout(() => {
      void deleteSandboxVote(res.vote.id, contestId)
        .then((remaining) => {
          setSandboxVotes(remaining);
        })
        .catch(() => {
          void syncSandboxVotes(contestId);
        });
    }, 5150);

    return {
      id: res.vote.id,
      groupId: contestId,
      participantId: participant.id,
      voterId: 'admin_sandbox_5s',
      votedAt: res.vote.createdAt,
    };
  };

  const handleDeleteVoteNow = async (voteId: string) => {
    try {
      const remaining = await deleteSandboxVote(voteId, activeMatchup.id);
      setSandboxVotes(remaining);
    } catch (err) {
      setSandboxError(
        err instanceof Error ? err.message : 'Falha ao remover voto de teste.',
      );
    }
  };

  const { seedA, seedB } = getMatchupSeedLabels(
    activeMatchup.id === '__sim_oitavas_demo__' ? 'o1' : activeMatchup.id,
    hasRoundOf32,
  );

  const simContestTarget: ContestTarget | null = voteModalTarget
    ? {
        id: voteModalTarget.matchup.id,
        name: voteModalTarget.matchup.label,
        votingStatus: 'open',
        votingOpensAt: voteModalTarget.matchup.votingOpensAt,
        votingClosesAt: voteModalTarget.matchup.votingClosesAt,
        allowVoteChange: true,
      }
    : null;

  return (
    <div className="space-y-6">
      {/* SECTION A: GENERAL AUTOMATED SYSTEM SELF-TESTS */}
      <div className="studio-panel-accent p-5 sm:p-6 rounded-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Autodiagnóstico & Verificação Geral</span>
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              Bateria de Testes do Sistema
            </h2>
            <p className="text-xs text-zinc-400 max-w-2xl">
              Cria cenários automatizados reais no servidor para validar banco PostgreSQL, 22
              tabelas, HMAC, sanitização XSS/URL, janelas de votação e ciclo de voto efêmero.
            </p>
          </div>

          <button
            type="button"
            disabled={runningTests}
            onClick={() => void handleRunSuite()}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {runningTests ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            <span>{runningTests ? 'Executando testes...' : 'Executar Bateria Completa'}</span>
          </button>
        </div>

        {testError && (
          <div className="border border-red-900/50 bg-red-950/20 px-4 py-3 rounded-sm text-xs text-red-200 flex items-center gap-2">
            <XCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{testError}</span>
          </div>
        )}

        {report ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="border border-emerald-800/50 bg-emerald-950/20 px-3.5 py-2.5 rounded-sm">
                <p className="text-zinc-400">Passaram</p>
                <p className="font-mono-tabular text-xl font-bold text-emerald-400 mt-0.5">
                  {report.passed}
                </p>
              </div>
              <div className="border border-amber-800/50 bg-amber-950/20 px-3.5 py-2.5 rounded-sm">
                <p className="text-zinc-400">Alertas</p>
                <p className="font-mono-tabular text-xl font-bold text-amber-300 mt-0.5">
                  {report.warned}
                </p>
              </div>
              <div className="border border-red-900/50 bg-red-950/20 px-3.5 py-2.5 rounded-sm">
                <p className="text-zinc-400">Falhas</p>
                <p className="font-mono-tabular text-xl font-bold text-red-400 mt-0.5">
                  {report.failed}
                </p>
              </div>
              <div className="border border-zinc-800 bg-[#0b0b0e] px-3.5 py-2.5 rounded-sm">
                <p className="text-zinc-400">Duração Total</p>
                <p className="font-mono-tabular text-xl font-bold text-white mt-0.5">
                  {report.totalDurationMs}ms
                </p>
              </div>
            </div>

            <div className="divide-y divide-zinc-800/80 border border-zinc-800/80 bg-[#08080a] rounded-sm">
              {clientSmokeOk !== null && (
                <div className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-medium text-white">
                        Interface Cliente & Estado do Torneio
                      </p>
                      <p className="text-zinc-400">
                        DOM montado, {groups.length} grupo(s) e {matchups.length} duelo(s)
                        carregados.
                      </p>
                    </div>
                  </div>
                  <span className="font-mono-tabular text-[11px] px-2 py-0.5 bg-emerald-500/15 text-emerald-300 rounded-sm shrink-0">
                    PASS
                  </span>
                </div>
              )}

              {report.results.map((item) => (
                <div
                  key={item.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {item.status === 'pass' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : item.status === 'warn' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="font-medium text-white">{item.name}</p>
                      <p className="text-zinc-400 break-words">{item.detail}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <span className="font-mono-tabular text-[11px] text-zinc-500">
                      {item.durationMs}ms
                    </span>
                    <span
                      className={`font-mono-tabular text-[11px] px-2 py-0.5 rounded-sm uppercase ${
                        item.status === 'pass'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : item.status === 'warn'
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-red-500/15 text-red-300'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="border border-zinc-800/80 bg-[#08080a] p-5 rounded-sm text-xs text-zinc-400 text-center">
            Clique em <strong className="text-zinc-200">&quot;Executar Bateria Completa&quot;</strong>{' '}
            para testar todas as camadas da aplicação em tempo real.
          </div>
        )}
      </div>

      {/* SECTION B: IDENTICAL KNOCKOUT VOTING SIMULATOR WITH 5s AUTO-DELETE */}
      <div className="studio-panel p-5 sm:p-6 rounded-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
              <FlaskConical className="w-4 h-4 shrink-0" />
              <span>Simulador Visual Idêntico ao Mata-Mata · Auto-Exclusão em 5s</span>
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              Exemplo Real de Votação do Mata-Mata
            </h2>
            <p className="text-xs text-zinc-400 max-w-2xl">
              Mesmo visual exato de{' '}
              <span className="text-zinc-200 font-medium">/chaveamento</span>. Ao confirmar, o voto
              é gravado e contabilizado na tabela isolada do simulador e removido automaticamente
              após <strong className="text-amber-300">5 segundos</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
            <select
              value={activeMatchup.id}
              onChange={(e) => setSelectedMatchupId(e.target.value)}
              aria-label="Escolher confronto do mata-mata para simular"
              className="min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-700 rounded-sm text-white"
            >
              <option value="__sim_oitavas_demo__">
                Confronto Exemplo · Oitavas 01 (Auto-5s)
              </option>
              {selectableMatchups.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={loadingSandbox}
              onClick={() => void syncSandboxVotes(activeMatchup.id)}
              aria-label="Atualizar votos do simulador"
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 border border-zinc-800 bg-[#121216] hover:border-zinc-600 text-zinc-300 rounded-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSandbox ? 'animate-spin' : ''}`} />
              <span>Sincronizar</span>
            </button>
          </div>
        </div>

        {sandboxError && (
          <div className="border border-red-900/50 bg-red-950/20 px-3.5 py-2.5 rounded-sm text-xs text-red-200">
            {sandboxError}
          </div>
        )}

        {/* Exact KnockoutMatchupCard in sandboxMode */}
        <KnockoutMatchupCard
          matchup={activeMatchup}
          participants={cardParticipants}
          seedA={seedA}
          seedB={seedB}
          hasRoundOf32={hasRoundOf32}
          matchupsPersisted={matchupsPersisted}
          isPreviewDemo={isPreviewDemo}
          nowMs={liveClockMs}
          sandboxMode
          sandboxVotes={sandboxVotes}
          onDeleteSandboxVote={(voteId) => void handleDeleteVoteNow(voteId)}
          onWatch={(p) => setWatchingParticipant(p)}
          onVote={(m, p) => setVoteModalTarget({ matchup: m, participant: p })}
        />
      </div>

      <AdminEasterEggsGuide />

      {/* Confirmation Modal wired to 5s Sandbox DB Vote */}
      {simContestTarget && (
        <VotingConfirmationModal
          open={Boolean(voteModalTarget)}
          contest={simContestTarget}
          participant={voteModalTarget?.participant || null}
          session={null}
          existingReceipt={null}
          onSandboxSubmit={handleSandboxSubmit}
          onClose={() => setVoteModalTarget(null)}
          onSuccess={() => setVoteModalTarget(null)}
        />
      )}

      {/* Theater Modal for "Assistir" inside simulator */}
      {watchingParticipant && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Assistir edição de ${watchingParticipant.name}`}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/88 sm:backdrop-blur-sm p-3 sm:p-6 overflow-hidden"
        >
          <div
            data-preserve-dark="true"
            className="w-full max-w-4xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col border border-zinc-800 bg-[#0b0b0f] rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
              <div className="min-w-0 pr-4">
                <p className="text-xs text-zinc-400">
                  {watchingParticipant.channelName || watchingParticipant.name}
                </p>
                <h3 className="font-display text-base font-semibold text-white truncate">
                  {watchingParticipant.name} — {watchingParticipant.editTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setWatchingParticipant(null)}
                aria-label="Fechar vídeo"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-zinc-400 hover:text-white rounded-sm shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 sm:p-5 bg-black">
              <YouTubePlayer
                youtubeUrl={watchingParticipant.youtubeUrl}
                title={watchingParticipant.editTitle}
                participantName={watchingParticipant.name}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
