import { Camera, ExternalLink, Eye, EyeOff, Layers, Lock, Trash2, Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  getKnockoutStagesForFormat,
  getMatchupSeedLabels,
} from '../../config/constants';
import { useRouter } from '../../context/RouterContext';
import { useTheme } from '../../context/ThemeContext';
import {
  advanceWinnerToNextMatchup,
  applyTournamentFormat,
  clearVotesForContests,
  computeMatchupStandings,
  ensureChampionshipInitialized,
  initializeMatchupsInFirestore,
  populateRoundOf16FromGroups,
  populateRoundOf32FromGroups,
  publishAllMatchupResults,
  publishMatchupResults,
  saveChampionshipConfig,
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
import { exportFullBracketPng, exportMatchupCardPng } from '../../utils/bracketImageExporter';
import { isKnockoutStageUnlocked } from '../../utils/votingRules';
import { AdminTiebreakerPanel } from './AdminTiebreakerPanel';
import {
  type AdminActionRunner,
  parseDatetimeLocalInput,
  toDatetimeLocalValue,
} from './adminUtils';

interface AdminKnockoutTabProps {
  config: ChampionshipConfig;
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  groups: Group[];
  matchups: Matchup[];
  matchupsPersisted: boolean;
  participants: Participant[];
  votes: VoteRecord[];
  votesByContest: Record<string, Record<string, number>>;
  isPreviewDemo: boolean;
  busyAction: string | null;
  nowMs: number;
  runAction: AdminActionRunner;
}

export function AdminKnockoutTab({
  config,
  configDraft,
  setConfigDraft,
  groups,
  matchups,
  matchupsPersisted,
  participants,
  votesByContest,
  isPreviewDemo,
  busyAction,
  nowMs,
  runAction,
}: AdminKnockoutTabProps) {
  const { navigate } = useRouter();
  const { theme } = useTheme();
  const stages = getKnockoutStagesForFormat(configDraft.tournamentFormat, matchups);
  const hasRoundOf32 = stages.some((s) => s.id === 'round_of_32');
  const is64Format = configDraft.tournamentFormat === '64_8x8';

  const [stageFilter, setStageFilter] = useState<KnockoutStage>('round_of_16');
  const [exportingBracketId, setExportingBracketId] = useState<string | null>(null);
  const [confirmVoteResetScope, setConfirmVoteResetScope] = useState<string | null>(null);
  const [confirmFormatSwitch, setConfirmFormatSwitch] = useState<'32_8x4' | '64_8x8' | null>(null);
  const [confirmBulkPublish, setConfirmBulkPublish] = useState<'publish' | 'unpublish' | null>(null);

  useEffect(() => {
    if (!stages.some((s) => s.id === stageFilter)) {
      setStageFilter(stages[0]?.id || 'round_of_16');
    }
  }, [stages, stageFilter]);

  const ensureMatchupsReady = async () => {
    if (isPreviewDemo) {
      await ensureChampionshipInitialized(true);
    } else if (!matchupsPersisted) {
      await initializeMatchupsInFirestore();
    }
  };

  return (
    <div className="space-y-6">
      {/* Tournament Structure Panel: 32 (8x4) vs 64 (8x8 + 16-avos) */}
      <div className="studio-panel p-5 rounded-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
              <Layers className="w-4 h-4 shrink-0" />
              <span>Estrutura da Edição & Preparação Ano Novo</span>
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              {is64Format
                ? 'Formato 64 Vagas · 8 Grupos × 8 · 4 Classificam → 16-avos até Final'
                : 'Formato 32 Vagas · 8 Grupos × 4 · 2 Classificam → Oitavas até Final'}
            </h2>
            <p className="text-xs text-zinc-400 max-w-2xl">
              Alternar a estrutura nunca apaga competidores nem votos existentes da Edição 1 — apenas
              atualiza vagas por grupo ({is64Format ? '8' : '4'}), classificados ({is64Format ? '4' : '2'})
              e adiciona os 16-avos de Final (T1–T16) quando estiver no modo 64 vagas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
            {confirmFormatSwitch ? (
              <div className="inline-flex items-center gap-2 border border-amber-500/60 bg-amber-950/20 px-3 py-1.5 rounded-sm">
                <span className="text-amber-200 font-medium">
                  Ativar {confirmFormatSwitch === '64_8x8' ? '64 Vagas (8×8 + 16-avos)' : '32 Vagas (8×4)'}?
                </span>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => {
                    const targetFormat = confirmFormatSwitch;
                    setConfirmFormatSwitch(null);
                    void runAction(
                      'apply-format',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(false);
                        const saved = await applyTournamentFormat(targetFormat);
                        setConfigDraft(saved);
                        if (targetFormat === '64_8x8') {
                          setStageFilter('round_of_32');
                        }
                      },
                      targetFormat === '64_8x8'
                        ? 'Estrutura 64 vagas (8 grupos × 8 · Top 4 · 16-avos) ativada sem apagar nenhum dado!'
                        : 'Estrutura 32 vagas (8 grupos × 4 · Top 2 · Oitavas) ativada!',
                    );
                  }}
                  className="px-2.5 py-1 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold rounded-sm"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmFormatSwitch(null)}
                  className="px-2 py-1 text-zinc-400 hover:text-white"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={Boolean(busyAction) || !is64Format}
                  onClick={() => setConfirmFormatSwitch('32_8x4')}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-sm border font-semibold transition-colors ${
                    !is64Format
                      ? 'bg-zinc-100 border-zinc-100 text-zinc-950'
                      : 'border-zinc-700 bg-[#121216] text-zinc-300 hover:border-amber-400/60'
                  }`}
                >
                  32 Vagas (8×4)
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction) || is64Format}
                  onClick={() => setConfirmFormatSwitch('64_8x8')}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-sm border font-semibold transition-colors ${
                    is64Format
                      ? 'bg-amber-400 border-amber-400 text-zinc-950'
                      : 'border-amber-500/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20'
                  }`}
                >
                  Preparar 64 Vagas (8×8 + 16-avos)
                </button>
              </>
            )}
          </div>
        </div>

        {/* Knockout Quick Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                const nextUnlocked = !configDraft.knockoutUnlocked;
                const nextConfig: ChampionshipConfig = {
                  ...configDraft,
                  knockoutUnlocked: nextUnlocked,
                };
                setConfigDraft(nextConfig);
                void runAction(
                  'toggle-ko-unlock',
                  async () => {
                    if (isPreviewDemo) {
                      await ensureChampionshipInitialized(false, nextConfig);
                    } else {
                      await saveChampionshipConfig(nextConfig);
                    }
                  },
                  nextUnlocked
                    ? 'Página pública /chaveamento LIBERADA manualmente para os visitantes!'
                    : 'Página pública /chaveamento voltará a abrir conforme os grupos ou foco.',
                );
              }}
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-sm border transition-colors whitespace-nowrap ${
                isKnockoutStageUnlocked(configDraft, groups, matchups, isPreviewDemo, nowMs)
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                  : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:border-amber-400/60'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>
                {configDraft.knockoutUnlocked
                  ? 'Mata-Mata Liberado (Manual)'
                  : isKnockoutStageUnlocked(configDraft, groups, matchups, isPreviewDemo, nowMs)
                    ? 'Mata-Mata Liberado (Automático)'
                    : 'Liberar /chaveamento ao Público'}
              </span>
            </button>

            {!matchupsPersisted && !isPreviewDemo && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() =>
                  void runAction(
                    'init-matchups',
                    () => initializeMatchupsInFirestore(),
                    'Confrontos eliminatórios criados no banco.',
                  )
                }
                className="min-h-[40px] px-3.5 py-2 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
              >
                Gerar Confrontos
              </button>
            )}

            {(hasRoundOf32 || is64Format) && (
              <button
                type="button"
                disabled={Boolean(busyAction) || participants.length === 0}
                onClick={() =>
                  void runAction(
                    'populate-r32',
                    async () => {
                      await ensureMatchupsReady();
                      await populateRoundOf32FromGroups();
                    },
                    '32 classificados (Top 4 de A–H) preenchidos nos 16-avos de Final!',
                  )
                }
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-40"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>Puxar 32 Classificados (16-avos)</span>
              </button>
            )}

            <button
              type="button"
              disabled={Boolean(busyAction) || participants.length === 0}
              onClick={() =>
                void runAction(
                  'populate-r16',
                  async () => {
                    await ensureMatchupsReady();
                    await populateRoundOf16FromGroups(groups, participants, votesByContest, matchups);
                  },
                  '16 classificados dos grupos (1º e 2º de A–H) preenchidos nas Oitavas de Final.',
                )
              }
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40"
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Puxar 16 Classificados (Oitavas)</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {confirmBulkPublish ? (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-amber-400/55 bg-amber-400/12">
                <span className="text-amber-200 font-medium">
                  {confirmBulkPublish === 'publish'
                    ? 'Publicar % de TODO o mata-mata?'
                    : 'Ocultar todos os resultados do mata-mata?'}
                </span>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => {
                    const publish = confirmBulkPublish === 'publish';
                    setConfirmBulkPublish(null);
                    void runAction(
                      'ko-bulk-publish-all',
                      async () => {
                        await publishAllMatchupResults({ stage: 'all', publish });
                      },
                      publish
                        ? 'Todos os resultados do mata-mata foram publicados (somente %)!'
                        : 'Resultados do mata-mata ocultados novamente.',
                    );
                  }}
                  className="px-2.5 py-1 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold rounded-sm"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulkPublish(null)}
                  className="px-2 py-1 text-zinc-400 hover:text-white"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => setConfirmBulkPublish('publish')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold border border-amber-400/55 bg-amber-400/15 hover:bg-amber-400/25 text-amber-200 rounded-sm whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Publicar Todos (%)</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => setConfirmBulkPublish('unpublish')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-zinc-300 border border-zinc-700 hover:border-zinc-500 rounded-sm whitespace-nowrap"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Ocultar Todos</span>
                </button>
              </>
            )}

            <button
              type="button"
              disabled={exportingBracketId === 'full'}
              onClick={() => {
                setExportingBracketId('full');
                void exportFullBracketPng({ config, matchups, participants, themeId: theme }).finally(() =>
                  setExportingBracketId(null),
                );
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{exportingBracketId === 'full' ? 'Gerando PNG...' : 'Baixar Foto (PNG)'}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/chaveamento')}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-zinc-300 border border-zinc-800 hover:border-zinc-600 rounded-sm"
            >
              <span>Ver Chaveamento</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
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

      {/* Stage Filter */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 border border-zinc-800 bg-[#0b0b0e] rounded-sm">
        {stages.map((st) => {
          const active = stageFilter === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => setStageFilter(st.id)}
              className={`min-h-[36px] px-3.5 py-1.5 text-xs font-medium rounded-sm transition-colors ${
                active ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {st.label} ({st.count})
            </button>
          );
        })}
      </div>

      <div className="space-y-4">
        {matchups
          .filter((m) => m.stage === stageFilter)
          .map((m) => {
            const { totalVotes, standings } = computeMatchupStandings(m, participants, votesByContest);
            const partA = participants.find((p) => p.id === m.participantAId);
            const partB = participants.find((p) => p.id === m.participantBId);
            const seeds = getMatchupSeedLabels(m.id, hasRoundOf32);

            return (
              <div key={m.id} className="studio-panel rounded-sm p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-zinc-500">
                      <span className="font-mono-tabular uppercase">{m.id}</span>
                      <span>·</span>
                      <span className="font-mono-tabular text-zinc-300">{totalVotes} votos</span>
                      <span>·</span>
                      <span>{m.resultsPublished ? 'Publicado' : 'Oculto'}</span>
                    </div>
                    <h3 className="font-display text-lg font-semibold text-white">
                      {m.label}
                      <span className="ml-2 text-xs font-normal text-zinc-400">
                        ({seeds.seedA} × {seeds.seedB})
                      </span>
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
                            `m-status-${m.id}`,
                            async () => {
                              await ensureMatchupsReady();
                              await upsertMatchup({ ...m, votingStatus: st });
                            },
                            `${m.label} atualizado.`,
                          )
                        }
                        className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors ${
                          m.votingStatus === st
                            ? 'bg-zinc-100 border-zinc-100 text-zinc-950'
                            : 'bg-[#121216] border-zinc-800 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {st === 'open' ? 'Abrir Votação' : st === 'closed' ? 'Encerrar' : 'Agendar'}
                      </button>
                    ))}

                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          `m-pub-${m.id}`,
                          async () => {
                            await ensureMatchupsReady();
                            await publishMatchupResults(m, participants, votesByContest, !m.resultsPublished);
                          },
                          m.resultsPublished
                            ? `Resultado de ${m.label} ocultado.`
                            : `Resultado de ${m.label} publicado oficialmente.`,
                        )
                      }
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border border-zinc-700 bg-[#121216] text-zinc-200 hover:border-zinc-500"
                    >
                      {m.resultsPublished ? (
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

                    <button
                      type="button"
                      disabled={exportingBracketId === m.id}
                      onClick={() => {
                        setExportingBracketId(m.id);
                        void exportMatchupCardPng({
                          config,
                          matchup: m,
                          participantA: partA,
                          participantB: partB,
                          seedA: seeds.seedA,
                          seedB: seeds.seedB,
                          themeId: theme,
                        }).finally(() => setExportingBracketId(null));
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border border-zinc-700 bg-[#121216] text-amber-300 hover:border-amber-400/60"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{exportingBracketId === m.id ? 'Gerando...' : 'Foto (PNG)'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block text-zinc-400 mb-1.5">
                      Participante A ({seeds.seedA})
                    </label>
                    <select
                      disabled={Boolean(busyAction)}
                      value={m.participantAId}
                      onChange={(e) =>
                        void runAction(
                          `m-pa-${m.id}`,
                          async () => {
                            await ensureMatchupsReady();
                            await upsertMatchup({
                              ...m,
                              participantAId: e.target.value,
                            });
                          },
                          `Participante A de ${m.label} atualizado.`,
                        )
                      }
                      className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    >
                      <option value="">A definir</option>
                      {participants.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.groupId.toUpperCase()})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-zinc-400 mb-1.5">
                      Participante B ({seeds.seedB})
                    </label>
                    <select
                      disabled={Boolean(busyAction)}
                      value={m.participantBId}
                      onChange={(e) =>
                        void runAction(
                          `m-pb-${m.id}`,
                          async () => {
                            await ensureMatchupsReady();
                            await upsertMatchup({
                              ...m,
                              participantBId: e.target.value,
                            });
                          },
                          `Participante B de ${m.label} atualizado.`,
                        )
                      }
                      className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    >
                      <option value="">A definir</option>
                      {participants.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.groupId.toUpperCase()})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {standings.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {standings.map((s) => (
                      <div
                        key={s.participantId}
                        className="px-3.5 py-2 border border-zinc-800/80 bg-[#08080a] rounded-sm flex items-center justify-between gap-2"
                      >
                        <span className="truncate text-zinc-200">{s.participantName}</span>
                        <span className="font-mono-tabular text-zinc-400 shrink-0">
                          {s.votes} ({s.percentage.toFixed(0)}%)
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {(partA || partB) && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/70 text-xs">
                    <span className="text-zinc-500">
                      {m.winnerId
                        ? `Vencedor definido: ${participants.find((p) => p.id === m.winnerId)?.name || m.winnerId}`
                        : 'Defina manualmente quem avança ou vence o confronto:'}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      {partA && (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runAction(
                              `m-win-a-${m.id}`,
                              async () => {
                                await ensureMatchupsReady();
                                await advanceWinnerToNextMatchup(m, partA.id, matchups);
                              },
                              m.stage === 'final'
                                ? `${partA.name} definido como Campeão do CAMP JP.`
                                : `${partA.name} avançou para a próxima fase.`,
                            )
                          }
                          className={`min-h-[36px] px-3 py-1.5 rounded-sm border transition-colors ${
                            m.winnerId === partA.id
                              ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                              : 'border-zinc-700 text-zinc-200 hover:border-zinc-500'
                          }`}
                        >
                          {m.stage === 'final'
                            ? `Campeão: ${partA.name}`
                            : `Avançar ${partA.name}`}
                        </button>
                      )}

                      {partB && (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runAction(
                              `m-win-b-${m.id}`,
                              async () => {
                                await ensureMatchupsReady();
                                await advanceWinnerToNextMatchup(m, partB.id, matchups);
                              },
                              m.stage === 'final'
                                ? `${partB.name} definido como Campeão do CAMP JP.`
                                : `${partB.name} avançou para a próxima fase.`,
                            )
                          }
                          className={`min-h-[36px] px-3 py-1.5 rounded-sm border transition-colors ${
                            m.winnerId === partB.id
                              ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                              : 'border-zinc-700 text-zinc-200 hover:border-zinc-500'
                          }`}
                        >
                          {m.stage === 'final'
                            ? `Campeão: ${partB.name}`
                            : `Avançar ${partB.name}`}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-zinc-800/70 text-xs items-end">
                  <div className="md:col-span-4">
                    <label className="block text-zinc-500 mb-1">Abertura do confronto</label>
                    <input
                      type="datetime-local"
                      disabled={Boolean(busyAction)}
                      value={toDatetimeLocalValue(m.votingOpensAt)}
                      onChange={(e) => {
                        const { iso } = parseDatetimeLocalInput(e.target.value);
                        void runAction(
                          `m-open-at-${m.id}`,
                          async () => {
                            await ensureMatchupsReady();
                            await upsertMatchup({ ...m, votingOpensAt: iso });
                          },
                          `Abertura de ${m.label} atualizada.`,
                        );
                      }}
                      className="w-full px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-zinc-500 mb-1">Encerramento do confronto</label>
                    <input
                      type="datetime-local"
                      disabled={Boolean(busyAction)}
                      value={toDatetimeLocalValue(m.votingClosesAt)}
                      onChange={(e) => {
                        const { iso } = parseDatetimeLocalInput(e.target.value);
                        void runAction(
                          `m-close-at-${m.id}`,
                          async () => {
                            await ensureMatchupsReady();
                            await upsertMatchup({ ...m, votingClosesAt: iso });
                          },
                          `Encerramento de ${m.label} atualizado.`,
                        );
                      }}
                      className="w-full px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="w-full flex items-center justify-between px-3 py-1.5 border border-zinc-800 bg-[#121216] rounded-sm cursor-pointer">
                      <span className="text-zinc-300">Trocar voto</span>
                      <input
                        type="checkbox"
                        disabled={Boolean(busyAction)}
                        checked={m.allowVoteChange}
                        onChange={(e) =>
                          void runAction(
                            `m-chg-${m.id}`,
                            async () => {
                              await ensureMatchupsReady();
                              await upsertMatchup({ ...m, allowVoteChange: e.target.checked });
                            },
                            `Troca de voto ${e.target.checked ? 'habilitada' : 'desabilitada'} em ${m.label}.`,
                          )
                        }
                        className="accent-zinc-200 w-3.5 h-3.5"
                      />
                    </label>
                  </div>
                  <div className="md:col-span-2 flex justify-end">
                    {confirmVoteResetScope === `m:${m.id}` ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => {
                            setConfirmVoteResetScope(null);
                            void runAction(
                              `clear-v-${m.id}`,
                              async () => {
                                await clearVotesForContests({
                                  contestIds: [m.id],
                                  groups,
                                  matchups,
                                  participants,
                                });
                              },
                              `Votos de ${m.label} limpos com sucesso.`,
                            );
                          }}
                          className="px-2.5 py-1.5 text-xs font-semibold bg-red-500 hover:bg-red-400 text-white rounded-sm"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmVoteResetScope(null)}
                          className="px-2 py-1.5 text-xs text-zinc-400 hover:text-white"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(busyAction) || totalVotes === 0}
                        onClick={() => setConfirmVoteResetScope(`m:${m.id}`)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-red-300 border border-red-900/50 hover:border-red-700 rounded-sm disabled:opacity-35"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Limpar votos</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
