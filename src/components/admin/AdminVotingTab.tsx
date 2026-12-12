import { Clock, Eye, EyeOff, GitBranch, Lock, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { KNOCKOUT_STAGES } from '../../config/constants';
import {
  bulkUpdateAllGroupsSchedule,
  bulkUpdateGroupsVotingStatus,
  bulkUpdateMatchupsScheduleByStage,
  clearVotesForContests,
  computeGroupStandings,
  ensureChampionshipInitialized,
  initializeMatchupsInFirestore,
  publishAllGroupsAndSyncBracket,
  publishGroupResults,
  saveChampionshipConfig,
  unpublishAllGroupResults,
  upsertGroup,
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
import { formatDateTimeBR } from '../../utils/votingRules';
import { CountdownTimer, resolveActiveCountdown } from '../CountdownTimer';
import {
  type AdminActionRunner,
  parseDatetimeLocalInput,
  toDatetimeLocalValue,
} from './adminUtils';

interface AdminVotingTabProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  groups: Group[];
  matchups: Matchup[];
  matchupsPersisted: boolean;
  participants: Participant[];
  votes: VoteRecord[];
  isPreviewDemo: boolean;
  busyAction: string | null;
  nowMs: number;
  runAction: AdminActionRunner;
}

export function AdminVotingTab({
  configDraft,
  setConfigDraft,
  groups,
  matchups,
  matchupsPersisted,
  participants,
  votes,
  isPreviewDemo,
  busyAction,
  nowMs,
  runAction,
}: AdminVotingTabProps) {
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

  // Batch Schedule Form for Knockout Stages (Oitavas -> Final)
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
  const activeTimer = resolveActiveCountdown(configDraft, groups, matchups, nowMs);

  return (
    <div className="space-y-6">
      {/* UNIFIED 8-GROUP SCHEDULE & BATCH CONTROLS */}
      <div className="studio-panel p-5 rounded-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <Clock className="w-3.5 h-3.5" />
              <span>Início, Fim e Cronômetro de Todos os 8 Grupos (A–H)</span>
            </div>
            <p className="text-xs text-zinc-400">
              Defina em um só lugar quando os 8 grupos abrem e fecham. Se a data de início for
              futura, o site mostra o cronômetro até o início e abre automaticamente na hora marcada.
            </p>
          </div>

          <CountdownTimer
            targetIso={activeTimer.targetIso}
            label={activeTimer.label}
            phase={activeTimer.phase}
            variant="inline"
          />
        </div>

        {/* Alert if any group still has resultsPublished=true */}
        {groups.some((g) => g.resultsPublished) && (
          <div className="border border-amber-500/45 bg-amber-500/10 px-4 py-3 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="text-amber-300 font-semibold">
                Há grupos marcados com resultados publicados no banco (
                {groups.filter((g) => g.resultsPublished).length}/{groups.length})
              </p>
              <p className="text-zinc-300">
                Para ocultar resultados antigos/de teste na página Resultados e preparar a nova
                votação, clique ao lado (seus votos no Admin continuam salvos).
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
                  'Resultados publicados foram ocultados do site público. Voto secreto ativo novamente!',
                )
              }
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap shrink-0 disabled:opacity-45"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>Ocultar Todos os Resultados</span>
            </button>
          </div>
        )}

        {/* Single Batch Schedule for All 8 Groups */}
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
                  'Todos os 8 grupos foram agendados em sincronia e abrirão automaticamente no horário marcado!',
                )
              }
              className="min-h-[40px] flex-1 px-3.5 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-40 whitespace-nowrap"
            >
              {busyAction === 'bulk-schedule-all-scheduled'
                ? 'Agendando...'
                : 'Fechar e Abrir no Dia (Sincronizado)'}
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
              Aplicar & Abrir Agora
            </button>
          </div>
        </div>

        {/* Live Schedule Interpretation Summary */}
        {(batchOpensAt || batchClosesAt) &&
          (() => {
            const opensMs = batchOpensAt ? Date.parse(batchOpensAt) : NaN;
            const closesMs = batchClosesAt ? Date.parse(batchClosesAt) : NaN;
            const invalidRange =
              !Number.isNaN(opensMs) && !Number.isNaN(closesMs) && closesMs <= opensMs;
            const startsInFuture = !Number.isNaN(opensMs) && opensMs > nowMs;
            return (
              <div
                className={`px-3.5 py-2.5 rounded-sm border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  invalidRange
                    ? 'border-red-900/60 bg-red-950/20 text-red-200'
                    : 'border-zinc-800 bg-[#08080a] text-zinc-300'
                }`}
              >
                <span>
                  {invalidRange
                    ? 'Atenção: o horário de fim precisa ser depois do horário de início.'
                    : startsInFuture
                      ? `Agendado para abrir automaticamente em ${formatDateTimeBR(batchOpensAt)}${
                          batchClosesAt ? ` e encerrar em ${formatDateTimeBR(batchClosesAt)}` : ''
                        }.`
                      : `Janela ativa imediata${
                          batchClosesAt
                            ? ` com encerramento em ${formatDateTimeBR(batchClosesAt)}`
                            : ' (sem prazo final definido)'
                        }.`}
                </span>
                <span className="text-[11px] text-zinc-500">
                  Clique em &ldquo;Fechar e Abrir no Dia&rdquo; ou &ldquo;Aplicar &amp; Abrir
                  Agora&rdquo; para salvar
                </span>
              </div>
            );
          })()}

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
              <span>Atualizar cronômetro principal automaticamente</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-zinc-500">Começa já já:</span>
            {[
              { label: '+5 min', mins: 5 },
              { label: '+15 min', mins: 15 },
              { label: '+30 min', mins: 30 },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  const startMs = Date.now() + preset.mins * 60 * 1000;
                  setBatchOpensAt(new Date(startMs).toISOString());
                  setBatchClosesAt(new Date(startMs + 48 * 3600 * 1000).toISOString());
                }}
                className="px-2.5 py-1 border border-amber-500/40 bg-amber-400/10 hover:border-amber-400 text-amber-300 rounded-sm font-mono-tabular"
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                const nowIso = new Date().toISOString();
                const endIso = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
                setBatchOpensAt(nowIso);
                setBatchClosesAt(endIso);
              }}
              className="px-2.5 py-1 border border-zinc-800 bg-[#121216] hover:border-zinc-500 text-zinc-300 rounded-sm font-mono-tabular"
            >
              Agora → +48h
            </button>
            <button
              type="button"
              onClick={() => {
                const startMs = Date.now() + 2 * 3600 * 1000;
                setBatchOpensAt(new Date(startMs).toISOString());
                setBatchClosesAt(new Date(startMs + 48 * 3600 * 1000).toISOString());
              }}
              className="px-2.5 py-1 border border-zinc-800 bg-[#121216] hover:border-zinc-500 text-zinc-300 rounded-sm font-mono-tabular"
            >
              Começa +2h
            </button>
            <button
              type="button"
              onClick={() => {
                const tomorrow = new Date();
                tomorrow.setDate(tomorrow.getDate() + 1);
                tomorrow.setHours(18, 0, 0, 0);
                const end = new Date(tomorrow.getTime() + 72 * 3600 * 1000);
                setBatchOpensAt(tomorrow.toISOString());
                setBatchClosesAt(end.toISOString());
              }}
              className="px-2.5 py-1 border border-zinc-800 bg-[#121216] hover:border-zinc-500 text-zinc-300 rounded-sm font-mono-tabular"
            >
              Amanhã 18h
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

        {/* Custom Global Countdown Override & Quick Open/Close */}
        <div className="border-t border-zinc-800/80 pt-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-zinc-500">Atalhos sincronizados (8 grupos):</span>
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
                  'Todos os 8 grupos foram abertos agora para votação.',
                )
              }
              className="min-h-[38px] px-3 py-1.5 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40"
            >
              Abrir Todos Agora
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction) || groups.length === 0}
              onClick={() =>
                void runAction(
                  'bulk-scheduled-groups',
                  async () => {
                    if (isPreviewDemo) await ensureChampionshipInitialized(true);
                    await bulkUpdateGroupsVotingStatus(groups, 'scheduled');
                  },
                  'Todos os 8 grupos foram colocados em modo Agendado (fechados juntos até a data de início).',
                )
              }
              className="min-h-[38px] px-3 py-1.5 font-medium text-amber-300 border border-amber-500/40 hover:border-amber-400 rounded-sm disabled:opacity-40"
            >
              Fechar até o Dia (Agendado)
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
                  'Todos os 8 grupos foram encerrados.',
                )
              }
              className="min-h-[38px] px-3 py-1.5 font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm disabled:opacity-40"
            >
              Fechar Todos Agora
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction) || groups.length === 0}
              onClick={() =>
                void runAction(
                  'publish-all-sync-bracket',
                  async () => {
                    if (isPreviewDemo) await ensureChampionshipInitialized(true);
                    await publishAllGroupsAndSyncBracket(groups, participants, votes, matchups);
                  },
                  'Resultados finais publicados em todos os grupos e chaveamento das Oitavas atualizado automaticamente!',
                )
              }
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-40"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>Finalizar & Atualizar Chaveamento</span>
            </button>
            {configDraft.countdownEndsAt && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  const nextConfig = {
                    ...configDraft,
                    countdownEndsAt: '',
                    countdownLabel: '',
                  };
                  setConfigDraft(nextConfig);
                  void runAction(
                    'timer-clear',
                    async () => {
                      if (isPreviewDemo) await ensureChampionshipInitialized(true);
                      await saveChampionshipConfig(nextConfig);
                    },
                    'Cronômetro manual limpo (agora acompanha automaticamente as datas dos grupos).',
                  );
                }}
                className="min-h-[38px] px-3 py-1.5 text-zinc-400 hover:text-white border border-zinc-800 rounded-sm"
              >
                Usar cronômetro automático
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={configDraft.countdownLabel || ''}
              onChange={(e) =>
                setConfigDraft({ ...configDraft, countdownLabel: e.target.value })
              }
              placeholder="Título do cronômetro (ex: Início da Votação)"
              className="px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white w-56"
            />
            <input
              type="datetime-local"
              value={toDatetimeLocalValue(configDraft.countdownEndsAt || '')}
              onChange={(e) => {
                const { iso } = parseDatetimeLocalInput(e.target.value);
                setConfigDraft({ ...configDraft, countdownEndsAt: iso });
              }}
              className="px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
            />
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() =>
                void runAction(
                  'save-timer',
                  async () => {
                    if (isPreviewDemo) await ensureChampionshipInitialized(true);
                    await saveChampionshipConfig(configDraft);
                  },
                  'Cronômetro personalizado salvo.',
                )
              }
              className="px-3 py-1.5 font-medium bg-[#121216] border border-zinc-700 hover:border-zinc-500 text-zinc-100 rounded-sm"
            >
              Salvar Cronômetro
            </button>
          </div>
        </div>
      </div>

      {/* UNIFIED KNOCKOUT SCHEDULE */}
      <div className="studio-panel p-5 rounded-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <GitBranch className="w-3.5 h-3.5" />
              <span>Horários & Abertura do Mata-Mata</span>
            </div>
            <p className="text-xs text-zinc-400">
              Configure em bloco as datas de início e fim de cada fase do mata-mata (Oitavas,
              Quartas, Semifinais, Final ou todas juntas).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end">
          <div className="md:col-span-3">
            <label className="block text-zinc-300 mb-1.5 font-medium">Fase do Mata-Mata</label>
            <select
              value={koBatchStage}
              onChange={(e) => setKoBatchStage(e.target.value as KnockoutStage | 'all')}
              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            >
              <option value="round_of_16">Oitavas de Final (8 duelos)</option>
              <option value="quarterfinals">Quartas de Final (4 duelos)</option>
              <option value="semifinals">Semifinais (2 duelos)</option>
              <option value="final">Grande Final (1 duelo)</option>
              <option value="all">Todo o Mata-Mata (15 duelos)</option>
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
                          : KNOCKOUT_STAGES.find((s) => s.id === koBatchStage)?.label || 'Mata-Mata';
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
                  'Horários aplicados e confrontos fechados até o dia/hora marcados!',
                )
              }
              className="flex-1 px-3 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap disabled:opacity-40"
            >
              Agendar (Abre no Dia)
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
                  'Confrontos selecionados do Mata-Mata abertos para votação!',
                )
              }
              className="px-3 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap disabled:opacity-40"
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
                  'Confrontos selecionados do Mata-Mata encerrados.',
                )
              }
              className="px-3 py-2 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm whitespace-nowrap disabled:opacity-40"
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

      {/* VOTE CLEANUP */}
      <div className="border border-red-900/40 bg-[#0b0b0e] p-5 rounded-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-red-300">
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpar Votos de Teste / Zerar Votação</span>
            </div>
            <p className="text-xs text-zinc-400">
              Remove os votos e comprovantes de dispositivo no servidor para que quem votou em
              testes possa votar novamente. Nunca altera inscrições nem participantes.
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-zinc-300 shrink-0">
            {votes.length} voto{votes.length === 1 ? '' : 's'} registrado
            {votes.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {(
            [
              {
                scope: 'all',
                label: `Limpar TODOS os Votos (${votes.length})`,
                contestIds: 'all' as const,
                disabled: votes.length === 0,
                msg: 'Todos os votos e bloqueios de teste foram limpos (inscrições e participantes intactos)!',
              },
              {
                scope: 'groups',
                label: 'Limpar Só Votos dos Grupos',
                contestIds: groups.map((g) => g.id),
                disabled: votes.filter((v) => groups.some((g) => g.id === v.groupId)).length === 0,
                msg: 'Votos da Fase de Grupos limpos com sucesso!',
              },
              {
                scope: 'knockout',
                label: 'Limpar Só Votos do Mata-Mata',
                contestIds: matchups.map((m) => m.id),
                disabled:
                  votes.filter((v) => matchups.some((m) => m.id === v.groupId)).length === 0,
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

      {/* Private Tally Notice */}
      <div className="studio-panel px-4 py-3 rounded-sm flex items-center gap-2.5 text-xs text-zinc-300">
        <Lock className="w-4 h-4 text-amber-400 shrink-0" />
        <span>
          <strong className="text-white">Apuração Privada (Voto Secreto):</strong> a contagem em
          tempo real abaixo fica visível exclusivamente aqui no Painel Admin. O público só enxerga os
          votos quando você clicar em{' '}
          <span className="text-amber-300 font-medium">Publicar & Atualizar Chaveamento</span>.
        </span>
      </div>

      {/* Per-Group Control Cards */}
      <div className="space-y-4">
        {groups.map((g) => {
          const { totalVotes, standings } = computeGroupStandings(g, participants, votes);
          return (
            <div key={g.id} className="studio-panel rounded-sm p-6 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <span>Chave {g.letter}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular text-zinc-300">
                      {totalVotes} votos no servidor
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{g.resultsPublished ? 'Resultados publicados' : 'Resultados ocultos'}</span>
                  </div>
                  <h3 className="font-display text-xl font-semibold text-white mt-0.5">{g.name}</h3>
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
                            if (isPreviewDemo) {
                              await ensureChampionshipInitialized(true);
                            }
                            await upsertGroup({ ...g, votingStatus: st });
                          },
                          `Status do ${g.name} alterado para ${
                            st === 'open' ? 'Aberta' : st === 'closed' ? 'Encerrada' : 'Agendada'
                          }.`,
                        )
                      }
                      className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors ${
                        g.votingStatus === st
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
                        `pub-${g.id}`,
                        async () => {
                          if (isPreviewDemo) {
                            await ensureChampionshipInitialized(true);
                          }
                          await publishGroupResults(
                            g,
                            participants,
                            votes,
                            !g.resultsPublished,
                            matchups,
                          );
                        },
                        g.resultsPublished
                          ? `Resultados do ${g.name} ocultados e vagas do chaveamento limpas.`
                          : `Resultados do ${g.name} publicados e 1º/2º colocados enviados automaticamente ao Chaveamento!`,
                      )
                    }
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-sm border transition-colors ${
                      g.resultsPublished
                        ? 'border-zinc-700 bg-[#121216] text-zinc-200 hover:border-zinc-500'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:border-amber-400'
                    }`}
                  >
                    {g.resultsPublished ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Ocultar Resultados</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Publicar & Atualizar Chaveamento</span>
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
                            `Votos do ${g.name} limpos com sucesso.`,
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
                      className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-300 border border-red-900/50 hover:border-red-700 rounded-sm disabled:opacity-35"
                      title={`Limpar votos apenas do ${g.name}`}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Limpar votos</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block text-zinc-400 mb-1.5">Abertura programada</label>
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
                        `Horário de abertura do ${g.name} atualizado.`,
                      );
                    }}
                    className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-zinc-400 mb-1.5">Encerramento programado</label>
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
                        `Horário de encerramento do ${g.name} atualizado.`,
                      );
                    }}
                    className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                  />
                </div>

                <div className="flex items-end">
                  <label className="w-full flex items-center justify-between px-3.5 py-2 border border-zinc-800 bg-[#121216] rounded-sm cursor-pointer">
                    <span className="text-zinc-300">Permitir alteração de voto</span>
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
                          `Alteração de voto ${
                            e.target.checked ? 'habilitada' : 'desabilitada'
                          } no ${g.name}.`,
                        )
                      }
                      className="accent-zinc-200 w-4 h-4"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
                {standings.map((s) => (
                  <div
                    key={s.participantId}
                    className="px-3.5 py-2.5 border border-zinc-800/80 bg-[#08080a] rounded-sm flex items-center justify-between gap-2 text-xs"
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
  );
}
