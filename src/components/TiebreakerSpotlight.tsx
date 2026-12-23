import { Award, CheckCircle2, Clock, Play, Vote, Zap } from 'lucide-react';
import { motion } from 'motion/react';
import type {
  Matchup,
  Participant,
  PublishedResult,
  VoterReceipt,
} from '../types/championship';
import { getVotingStatusInfo } from '../utils/votingRules';
import { ParticipantAvatar } from './ParticipantAvatar';

interface TiebreakerSpotlightProps {
  matchups: Matchup[];
  participants: Participant[];
  publishedResults: PublishedResult[];
  receiptsByContest?: Record<string, VoterReceipt | null>;
  votedContestIds?: Record<string, boolean>;
  nowMs: number;
  onVote: (matchup: Matchup, participant: Participant) => void;
  onWatch?: (participant: Participant) => void;
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function TiebreakerSpotlight({
  matchups,
  participants,
  publishedResults,
  receiptsByContest,
  votedContestIds,
  nowMs,
  onVote,
  onWatch,
}: TiebreakerSpotlightProps) {
  const visibleTiebreakers = matchups
    .filter((m) => {
      if (m.stage !== 'tiebreaker') return false;
      const st = getVotingStatusInfo(m, nowMs);
      return st.effectiveStatus === 'open' || Boolean(m.resultsPublished);
    })
    .sort((a, b) => (b.votingOpensAtMs || 0) - (a.votingOpensAtMs || 0));

  if (visibleTiebreakers.length === 0) return null;

  const byId = new Map(participants.map((p) => [p.id, p]));

  return (
    <div className="space-y-4">
      {visibleTiebreakers.map((tb) => {
        const st = getVotingStatusInfo(tb, nowMs);
        const isOpen = st.effectiveStatus === 'open';
        const closesMs = tb.votingClosesAt ? Date.parse(tb.votingClosesAt) || 0 : 0;
        const remainingMs = Math.max(0, closesMs - nowMs);
        const partA = byId.get(tb.participantAId);
        const partB = byId.get(tb.participantBId);
        if (!partA || !partB) return null;

        const published = publishedResults.find((r) => r.groupId === tb.id && r.published);
        const receipt = receiptsByContest?.[tb.id];
        const hasVoted = Boolean(receipt || votedContestIds?.[tb.id]);

        const pctMap = new Map<string, { percentage: number; qualified: boolean }>();
        if (published) {
          for (const row of published.standings) {
            pctMap.set(row.participantId, {
              percentage: row.percentage,
              qualified: Boolean(row.qualified),
            });
          }
        }

        return (
          <motion.section
            key={tb.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-2xl border border-amber-400/55 bg-gradient-to-br from-amber-400/[0.11] via-[#0e0f14] to-[#09090c] p-5 sm:p-6 space-y-5 shadow-[0_18px_48px_-24px_rgba(251,191,36,0.35)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-400/20 pb-3.5">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular">
                  <span className="inline-flex items-center gap-1.5 font-extrabold text-amber-300 uppercase tracking-wider">
                    <Zap className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                    <span>Desempate Relâmpago</span>
                  </span>
                  <span className="text-zinc-600">·</span>
                  <span className={isOpen ? 'text-emerald-400 font-bold' : 'text-zinc-300'}>
                    {isOpen ? 'Votação aberta' : 'Resultado oficial (%)'}
                  </span>
                </div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-white leading-snug">
                  {tb.label}
                </h2>
              </div>

              {isOpen && closesMs > 0 ? (
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-amber-400/45 bg-black/40 font-mono-tabular">
                  <Clock className="w-4 h-4 text-amber-300 shrink-0" />
                  <span className="text-lg font-extrabold text-amber-300 leading-none">
                    {formatCountdown(remainingMs)}
                  </span>
                </div>
              ) : hasVoted ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Voto registrado</span>
                </span>
              ) : null}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {[partA, partB].map((p) => {
                const stat = pctMap.get(p.id);
                const isWinner =
                  Boolean(tb.winnerId && tb.winnerId === p.id) || Boolean(stat?.qualified);
                const isMyChoice = receipt?.participantId === p.id;
                const canVote = isOpen && (!hasVoted || tb.allowVoteChange);

                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-4 transition-colors ${
                      isWinner
                        ? 'border-amber-400/60 bg-amber-400/[0.08]'
                        : isMyChoice
                          ? 'border-emerald-400/45 bg-emerald-500/[0.06]'
                          : 'border-white/[0.08] bg-black/35'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ParticipantAvatar
                        name={p.name}
                        channelName={p.channelName}
                        avatarUrl={p.avatarUrl}
                        channelUrl={p.channelUrl}
                        sizeClass="w-12 h-12"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="font-display text-base font-bold text-white truncate">
                            {p.name}
                          </p>
                          {isWinner && <Award className="w-4 h-4 text-amber-400 shrink-0" />}
                        </div>
                        {p.editTitle && (
                          <p className="text-xs text-zinc-400 truncate mt-0.5">{p.editTitle}</p>
                        )}
                      </div>
                    </div>

                    {published && stat ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-mono-tabular">
                          <span className={isWinner ? 'text-amber-300 font-bold' : 'text-zinc-400'}>
                            {isWinner ? 'Avança no desempate' : 'Resultado final'}
                          </span>
                          <span
                            className={`text-base font-extrabold ${
                              isWinner ? 'text-amber-300' : 'text-zinc-200'
                            }`}
                          >
                            {stat.percentage.toFixed(1)}%
                          </span>
                        </div>
                        <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                          <motion.div
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: Math.max(0.03, stat.percentage / 100) }}
                            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                            style={{ transformOrigin: 'left' }}
                            className={`h-full w-full ${
                              isWinner ? 'bg-amber-400' : 'bg-zinc-600'
                            }`}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {onWatch && p.youtubeUrl && (
                          <button
                            type="button"
                            onClick={() => onWatch(p)}
                            className="min-h-[40px] px-3 rounded-xl border border-zinc-700 hover:border-amber-400/50 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Ver edit</span>
                          </button>
                        )}

                        {canVote ? (
                          <button
                            type="button"
                            onClick={() => onVote(tb, p)}
                            className="flex-1 min-h-[40px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Vote className="w-3.5 h-3.5" />
                            <span>{isMyChoice ? 'Seu voto' : `Votar em ${p.name}`}</span>
                          </button>
                        ) : hasVoted ? (
                          <span className="flex-1 min-h-[40px] px-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{isMyChoice ? 'Você votou aqui' : 'Voto registrado'}</span>
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <p className="text-[11px] text-zinc-400">
              Voto 100% secreto (1 por dispositivo). O público vê apenas a porcentagem após a publicação oficial.
            </p>
          </motion.section>
        );
      })}
    </div>
  );
}
