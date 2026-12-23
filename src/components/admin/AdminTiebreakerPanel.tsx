import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Flame,
  Plus,
  StopCircle,
  Trash2,
  Trophy,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  applyTiebreakerWinner,
  computeGroupStandings,
  computeMatchupStandings,
  createTiebreakerMatchup,
  deleteTiebreakerMatchup,
  publishMatchupResults,
  upsertMatchup,
} from '../../services/championshipService';
import type { Group, Matchup, Participant } from '../../types/championship';
import { getVotingStatusInfo } from '../../utils/votingRules';
import { ParticipantAvatar } from '../ParticipantAvatar';
import type { AdminActionRunner } from './adminUtils';

interface AdminTiebreakerPanelProps {
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  votesByContest: Record<string, Record<string, number>>;
  busyAction: string | null;
  nowMs: number;
  runAction: AdminActionRunner;
  defaultExpanded?: boolean;
}

const DURATION_PRESETS = [2, 3, 5, 10, 15, 30];

function formatRemaining(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function AdminTiebreakerPanel({
  groups,
  matchups,
  participants,
  votesByContest,
  busyAction,
  nowMs,
  runAction,
  defaultExpanded = false,
}: AdminTiebreakerPanelProps) {
  const tiebreakers = useMemo(
    () =>
      matchups
        .filter((m) => m.stage === 'tiebreaker')
        .sort((a, b) => (b.votingOpensAtMs || 0) - (a.votingOpensAtMs || 0)),
    [matchups],
  );

  // Automatically detect exact ties (> 0 votes) in any group or knockout matchup
  const detectedTies = useMemo(() => {
    const ties: Array<{
      key: string;
      sourceLabel: string;
      participantA: Participant;
      participantB: Participant;
      votesEach: number;
    }> = [];
    const byId = new Map(participants.map((p) => [p.id, p]));

    for (const m of matchups) {
      if (m.stage === 'tiebreaker') continue;
      if (!m.participantAId || !m.participantBId) continue;
      const { standings, totalVotes } = computeMatchupStandings(m, participants, votesByContest);
      if (totalVotes > 0 && standings.length >= 2 && standings[0].votes === standings[1].votes) {
        const pA = byId.get(standings[0].participantId);
        const pB = byId.get(standings[1].participantId);
        if (pA && pB && !pA.isDemo && !pB.isDemo) {
          ties.push({
            key: `m-${m.id}`,
            sourceLabel: m.label,
            participantA: pA,
            participantB: pB,
            votesEach: standings[0].votes,
          });
        }
      }
    }

    for (const g of groups) {
      const { standings, totalVotes } = computeGroupStandings(g, participants, votesByContest);
      if (totalVotes <= 0 || standings.length < 2) continue;
      const qCount = Math.max(1, g.qualifiedCount || 2);
      const cutIdx = qCount - 1;
      if (
        standings[cutIdx] &&
        standings[cutIdx + 1] &&
        standings[cutIdx].votes > 0 &&
        standings[cutIdx].votes === standings[cutIdx + 1].votes
      ) {
        const pA = byId.get(standings[cutIdx].participantId);
        const pB = byId.get(standings[cutIdx + 1].participantId);
        if (pA && pB && !pA.isDemo && !pB.isDemo) {
          ties.push({
            key: `g-${g.id}`,
            sourceLabel: g.name,
            participantA: pA,
            participantB: pB,
            votesEach: standings[cutIdx].votes,
          });
        }
      }
    }

    return ties;
  }, [groups, matchups, participants, votesByContest]);

  const realParticipants = useMemo(
    () =>
      participants
        .filter((p) => !p.isDemo)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [participants],
  );

  const [expanded, setExpanded] = useState(
    defaultExpanded || tiebreakers.length > 0 || detectedTies.length > 0,
  );
  const [participantAId, setParticipantAId] = useState('');
  const [participantBId, setParticipantBId] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(5);
  const [customLabel, setCustomLabel] = useState('');
  const [allowVoteChange, setAllowVoteChange] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const participantMap = useMemo(
    () => new Map(participants.map((p) => [p.id, p])),
    [participants],
  );

  const groupLabelById = useMemo(
    () => new Map(groups.map((g) => [g.id, g.letter || g.name])),
    [groups],
  );

  const handlePrefillTie = (tie: (typeof detectedTies)[number]) => {
    setParticipantAId(tie.participantA.id);
    setParticipantBId(tie.participantB.id);
    setCustomLabel(`Desempate · ${tie.sourceLabel}`);
    setExpanded(true);
  };

  const handleCreate = () => {
    if (!participantAId || !participantBId || participantAId === participantBId) return;
    const cleanDuration = Math.max(1, Math.min(120, Math.round(durationMinutes || 5)));
    void runAction(
      'create-tiebreaker',
      async () => {
        await createTiebreakerMatchup({
          participantAId,
          participantBId,
          durationMinutes: cleanDuration,
          label: customLabel.trim() || undefined,
          allowVoteChange,
        });
        setParticipantAId('');
        setParticipantBId('');
        setCustomLabel('');
      },
      `Desempate aberto por ${cleanDuration} min! Já aparece em destaque na Home e no Chaveamento.`,
    );
  };

  const handleExtendMinutes = (m: Matchup, extraMin: number) => {
    const baseMs = Math.max(nowMs, m.votingClosesAt ? Date.parse(m.votingClosesAt) || nowMs : nowMs);
    const nextClosesMs = baseMs + extraMin * 60_000;
    void runAction(
      `tb-extend-${m.id}`,
      () =>
        upsertMatchup({
          ...m,
          votingStatus: 'open',
          resultsPublished: false,
          votingClosesAt: new Date(nextClosesMs).toISOString(),
          votingClosesAtMs: nextClosesMs,
        }),
      `+${extraMin} min adicionados ao desempate!`,
    );
  };

  const handleCloseNow = (m: Matchup) => {
    void runAction(
      `tb-close-${m.id}`,
      () =>
        upsertMatchup({
          ...m,
          votingStatus: 'closed',
          votingClosesAt: new Date(nowMs).toISOString(),
          votingClosesAtMs: nowMs,
        }),
      `${m.label} encerrado.`,
    );
  };

  const canSubmit =
    Boolean(participantAId && participantBId) &&
    participantAId !== participantBId &&
    !busyAction;

  return (
    <section className="rounded-xl border border-amber-400/35 bg-gradient-to-br from-amber-400/[0.06] via-[#0d0e13] to-[#0a0b0e] p-4 sm:p-5 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
              <Zap className="w-4 h-4 shrink-0" />
              <span>Desempate Relâmpago</span>
            </span>
            {tiebreakers.some((m) => getVotingStatusInfo(m, nowMs).effectiveStatus === 'open') && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>AO VIVO</span>
              </span>
            )}
            {detectedTies.length > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-400/40 text-rose-300 font-semibold text-[11px]">
                <Flame className="w-3 h-3" />
                <span>
                  {detectedTies.length} empate{detectedTies.length > 1 ? 's' : ''} detectado
                  {detectedTies.length > 1 ? 's' : ''}
                </span>
              </span>
            )}
          </div>
          <p className="text-zinc-400">
            Crie uma votação extra rápida entre 2 competidores por alguns minutos. Ela aparece em destaque na Home e no Chaveamento (1 voto secreto por dispositivo).
          </p>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="min-h-[38px] px-3.5 rounded-lg border border-amber-400/45 bg-amber-400/12 hover:bg-amber-400/20 text-amber-200 font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
        >
          <Plus className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-45' : ''}`} />
          <span>{expanded ? 'Recolher' : 'Criar Desempate'}</span>
        </button>
      </div>

      {/* Auto-detected exact ties quick fill */}
      {detectedTies.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {detectedTies.map((tie) => (
            <button
              key={tie.key}
              type="button"
              onClick={() => handlePrefillTie(tie)}
              className="min-h-[34px] px-3 rounded-lg border border-rose-400/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-100 inline-flex items-center gap-2 transition-colors"
            >
              <span className="font-semibold text-rose-300">{tie.sourceLabel}:</span>
              <span>
                {tie.participantA.name} × {tie.participantB.name}
              </span>
              <span className="font-mono-tabular text-[11px] text-rose-200/80">
                ({tie.votesEach} a {tie.votesEach})
              </span>
              <span className="underline underline-offset-2 text-amber-300 font-semibold">
                Preencher
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Creation Form */}
      {expanded && (
        <div className="rounded-xl border border-white/[0.08] bg-[#08090c] p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1.5">
              <span className="text-[11px] font-semibold text-zinc-300 block">Competidor 1</span>
              <select
                value={participantAId}
                onChange={(e) => setParticipantAId(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-lg border border-zinc-700 bg-[#0f1116] text-white"
              >
                <option value="">Escolha o 1º competidor...</option>
                {realParticipants.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.id === participantBId}>
                    {p.name}
                    {groupLabelById.get(p.groupId) ? ` (Grupo ${groupLabelById.get(p.groupId)})` : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="text-[11px] font-semibold text-zinc-300 block">Competidor 2</span>
              <select
                value={participantBId}
                onChange={(e) => setParticipantBId(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-lg border border-zinc-700 bg-[#0f1116] text-white"
              >
                <option value="">Escolha o 2º competidor...</option>
                {realParticipants.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.id === participantAId}>
                    {p.name}
                    {groupLabelById.get(p.groupId) ? ` (Grupo ${groupLabelById.get(p.groupId)})` : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-6 space-y-1.5">
              <span className="text-[11px] font-semibold text-zinc-300 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                <span>Duração da votação (minutos)</span>
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {DURATION_PRESETS.map((min) => {
                  const active = durationMinutes === min;
                  return (
                    <button
                      key={min}
                      type="button"
                      onClick={() => setDurationMinutes(min)}
                      className={`min-h-[36px] px-2.5 rounded-lg border font-mono-tabular font-semibold transition-colors ${
                        active
                          ? 'bg-amber-400 border-amber-400 text-zinc-950'
                          : 'border-zinc-800 bg-[#0f1116] text-zinc-300 hover:border-amber-400/50'
                      }`}
                    >
                      {min}m
                    </button>
                  );
                })}
                <input
                  type="number"
                  min={1}
                  max={120}
                  aria-label="Minutos personalizados do desempate"
                  value={durationMinutes}
                  onChange={(e) =>
                    setDurationMinutes(Math.max(1, Math.min(120, Number(e.target.value) || 5)))
                  }
                  className="w-16 min-h-[36px] px-2 rounded-lg border border-zinc-700 bg-[#0f1116] text-white font-mono-tabular text-center"
                />
              </div>
            </div>

            <label className="lg:col-span-6 space-y-1.5">
              <span className="text-[11px] font-semibold text-zinc-300 block">
                Título (opcional)
              </span>
              <input
                type="text"
                maxLength={80}
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="Ex.: Desempate · Oitavas O6"
                className="w-full min-h-[38px] px-3 rounded-lg border border-zinc-700 bg-[#0f1116] text-white placeholder:text-zinc-500"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allowVoteChange}
                onChange={(e) => setAllowVoteChange(e.target.checked)}
                className="accent-amber-400 w-4 h-4"
              />
              <span>Permitir trocar voto antes de acabar</span>
            </label>

            <button
              type="button"
              disabled={!canSubmit}
              onClick={handleCreate}
              className="min-h-[40px] px-4 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-zinc-950 font-bold inline-flex items-center gap-2 transition-colors"
            >
              <Zap className="w-4 h-4" />
              <span>
                {busyAction === 'create-tiebreaker'
                  ? 'Abrindo desempate...'
                  : `Abrir Desempate (${durationMinutes} min)`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Existing Tiebreakers */}
      {tiebreakers.length > 0 && (
        <div className="space-y-2.5">
          {tiebreakers.map((tb) => {
            const st = getVotingStatusInfo(tb, nowMs);
            const isOpen = st.effectiveStatus === 'open';
            const closesMs = tb.votingClosesAt ? Date.parse(tb.votingClosesAt) || 0 : 0;
            const remainingMs = Math.max(0, closesMs - nowMs);
            const { totalVotes, standings } = computeMatchupStandings(tb, participants, votesByContest);
            const pA = participantMap.get(tb.participantAId);
            const pB = participantMap.get(tb.participantBId);
            const sA = standings.find((s) => s.participantId === tb.participantAId);
            const sB = standings.find((s) => s.participantId === tb.participantBId);
            const isTieNow = totalVotes > 0 && (sA?.votes || 0) === (sB?.votes || 0);
            const clearWinnerId =
              !isTieNow && totalVotes > 0
                ? (sA?.votes || 0) > (sB?.votes || 0)
                  ? tb.participantAId
                  : tb.participantBId
                : '';
            const matchingSourceMatchup = clearWinnerId
              ? matchups.find(
                  (m) =>
                    m.stage !== 'tiebreaker' &&
                    !m.winnerId &&
                    ((m.participantAId === tb.participantAId &&
                      m.participantBId === tb.participantBId) ||
                      (m.participantAId === tb.participantBId &&
                        m.participantBId === tb.participantAId)),
                )
              : undefined;
            const clearWinnerName = clearWinnerId
              ? (clearWinnerId === tb.participantAId ? pA?.name : pB?.name) || 'Vencedor'
              : '';

            return (
              <div
                key={tb.id}
                className="rounded-xl border border-white/[0.08] bg-[#090a0e] p-3.5 sm:p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular">
                      <span
                        className={
                          isOpen
                            ? 'text-emerald-400 font-bold'
                            : 'text-zinc-400 font-semibold'
                        }
                      >
                        {isOpen ? `ABERTO · ${formatRemaining(remainingMs)}` : st.label}
                      </span>
                      <span className="text-zinc-600">·</span>
                      <span className="text-zinc-300">
                        {tb.resultsPublished ? 'Publicado (%)' : 'Oculto (privado)'}
                      </span>
                      <span className="text-zinc-600">·</span>
                      <span className="text-amber-300 font-bold">{totalVotes} votos</span>
                      {isTieNow && (
                        <span className="text-rose-300 font-bold">· EMPATADO</span>
                      )}
                    </div>
                    <h4 className="font-display text-sm sm:text-base font-bold text-white truncate mt-0.5">
                      {tb.label}
                    </h4>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isOpen && matchingSourceMatchup && clearWinnerId && (
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() =>
                          void runAction(
                            `tb-apply-${tb.id}`,
                            async () => {
                              await applyTiebreakerWinner({
                                tiebreakerId: tb.id,
                                sourceMatchupId: matchingSourceMatchup.id,
                                winnerId: clearWinnerId,
                              });
                            },
                            `${clearWinnerName} aplicado em "${matchingSourceMatchup.label}" e avançado no chaveamento!`,
                          )
                        }
                        className="min-h-[32px] px-2.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-bold inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Aplicar {clearWinnerName}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => handleExtendMinutes(tb, 2)}
                      className="min-h-[32px] px-2.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:border-amber-400/50 text-zinc-200 font-mono-tabular font-semibold"
                    >
                      +2m
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => handleExtendMinutes(tb, 5)}
                      className="min-h-[32px] px-2.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:border-amber-400/50 text-zinc-200 font-mono-tabular font-semibold"
                    >
                      +5m
                    </button>
                    {isOpen && (
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleCloseNow(tb)}
                        className="min-h-[32px] px-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 font-semibold inline-flex items-center gap-1"
                      >
                        <StopCircle className="w-3.5 h-3.5" />
                        <span>Encerrar</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          `tb-pub-${tb.id}`,
                          async () => {
                            await publishMatchupResults(
                              tb,
                              participants,
                              votesByContest,
                              !tb.resultsPublished,
                            );
                          },
                          tb.resultsPublished
                            ? `Resultado de "${tb.label}" ocultado.`
                            : `Resultado (%) de "${tb.label}" publicado no site!`,
                        )
                      }
                      className={`min-h-[32px] px-2.5 rounded-lg border font-semibold inline-flex items-center gap-1 ${
                        tb.resultsPublished
                          ? 'border-zinc-700 bg-zinc-900 text-zinc-200'
                          : 'border-amber-400/50 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                      }`}
                    >
                      {tb.resultsPublished ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Ocultar</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          <span>Publicar (%)</span>
                        </>
                      )}
                    </button>

                    {confirmDeleteId === tb.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void runAction(
                              `tb-del-${tb.id}`,
                              () => deleteTiebreakerMatchup(tb.id),
                              'Desempate excluído.',
                            );
                          }}
                          className="min-h-[32px] px-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[32px] px-2 text-zinc-400 hover:text-white"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Excluir ${tb.label}`}
                        onClick={() => setConfirmDeleteId(tb.id)}
                        className="min-h-[32px] w-8 rounded-lg border border-zinc-800 hover:border-rose-500/40 text-zinc-400 hover:text-rose-300 inline-flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Head-to-head real vote bars (Admin-only) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    { part: pA, stat: sA },
                    { part: pB, stat: sB },
                  ].map(({ part, stat }, idx) => {
                    const votes = stat?.votes || 0;
                    const pct = stat?.percentage || 0;
                    const isWinner = Boolean(tb.winnerId && tb.winnerId === part?.id);
                    const leading = totalVotes > 0 && !isTieNow && votes === Math.max(sA?.votes || 0, sB?.votes || 0);
                    return (
                      <div
                        key={part?.id || idx}
                        className={`rounded-lg border p-2.5 space-y-1.5 ${
                          isWinner || leading
                            ? 'border-amber-400/45 bg-amber-400/[0.05]'
                            : 'border-white/[0.06] bg-black/30'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {part && (
                              <ParticipantAvatar
                                name={part.name}
                                channelName={part.channelName}
                                avatarUrl={part.avatarUrl}
                                channelUrl={part.channelUrl}
                                sizeClass="w-7 h-7"
                              />
                            )}
                            <span className="font-semibold text-white truncate">
                              {part?.name || '—'}
                            </span>
                            {isWinner && <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                          </div>
                          <span className="font-mono-tabular font-bold text-white shrink-0">
                            {votes}{' '}
                            <span className="text-zinc-400 font-normal">({pct.toFixed(1)}%)</span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-zinc-900 rounded-full overflow-hidden">
                          <div
                            style={{ width: `${Math.max(totalVotes > 0 ? 4 : 0, pct)}%` }}
                            className={`h-full transition-all ${
                              isWinner || leading ? 'bg-amber-400' : 'bg-zinc-600'
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
