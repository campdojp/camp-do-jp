import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Heart,
  Sparkles,
  Trash2,
  Vote,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from '../context/RouterContext';
import { fetchAllVoterReceipts } from '../services/votingService';
import type { Group, Matchup, Participant, VoterReceipt } from '../types/championship';
import { loadOraclePicks, scoreOraclePredictions } from '../utils/bracketOracle';
import {
  PASSPORT_UPDATED_EVENT,
  computeFanProgress,
  loadFavoriteParticipantIds,
  toggleFavoriteParticipant,
} from '../utils/fanPassport';
import { getVotingStatusInfo } from '../utils/votingRules';
import { ParticipantAvatar } from './ParticipantAvatar';

interface FanPassportTabProps {
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  onClose: () => void;
}

export function FanPassportTab({
  groups,
  matchups,
  participants,
  onClose,
}: FanPassportTabProps) {
  const { navigate } = useRouter();
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteParticipantIds());
  const [receipts, setReceipts] = useState<Record<string, VoterReceipt | null>>({});
  const [loadingReceipts, setLoadingReceipts] = useState(true);

  useEffect(() => {
    const syncFavs = () => setFavoriteIds(loadFavoriteParticipantIds());
    window.addEventListener(PASSPORT_UPDATED_EVENT, syncFavs);
    return () => window.removeEventListener(PASSPORT_UPDATED_EVENT, syncFavs);
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingReceipts(true);
    fetchAllVoterReceipts()
      .then((res) => {
        if (active) setReceipts(res || {});
      })
      .catch(() => {
        if (active) setReceipts({});
      })
      .finally(() => {
        if (active) setLoadingReceipts(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const progress = useMemo(
    () => computeFanProgress({ groups, matchups, receipts }),
    [groups, matchups, receipts],
  );

  const oracleScore = useMemo(() => {
    const picks = loadOraclePicks();
    return scoreOraclePredictions(picks, matchups);
  }, [matchups]);

  const favoriteParticipants = useMemo(() => {
    const byId = new Map(participants.map((p) => [p.id, p]));
    return favoriteIds.map((id) => byId.get(id)).filter((p): p is Participant => Boolean(p));
  }, [favoriteIds, participants]);

  const go = (href: string) => {
    onClose();
    navigate(href);
  };

  return (
    <div className="space-y-4">
      {/* Zero-Login Voting Progress Card */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-950/85 p-3.5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-0.5">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
              <Vote className="w-3.5 h-3.5 text-amber-400" />
              <span>Seu Progresso de Votação</span>
            </p>
            <p className="text-[11px] text-zinc-400">
              Salvo neste aparelho · sem precisar criar conta.
            </p>
          </div>
          <span className="font-mono-tabular text-xs font-extrabold text-amber-300 shrink-0">
            {loadingReceipts
              ? '…'
              : progress.totalOpenContests > 0
                ? `${progress.votedOpenContests}/${progress.totalOpenContests}`
                : `${progress.totalReceiptsCount} votos`}
          </span>
        </div>

        {progress.totalOpenContests > 0 && (
          <div className="h-2 w-full rounded-full bg-zinc-900 overflow-hidden">
            <div
              style={{ width: `${Math.max(progress.votedOpenContests > 0 ? 6 : 0, progress.completionPct)}%` }}
              className="h-full bg-amber-400 transition-all duration-300"
            />
          </div>
        )}

        {!loadingReceipts && progress.pendingOpenContests.length > 0 ? (
          <div className="space-y-1.5 pt-1">
            <p className="text-[10px] font-mono-tabular uppercase text-zinc-500">
              Pendentes abertos ({progress.pendingOpenContests.length})
            </p>
            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
              {progress.pendingOpenContests.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => go(item.href)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-amber-400/35 bg-amber-400/8 hover:bg-amber-400/16 text-left flex items-center justify-between gap-2 text-xs transition-colors"
                >
                  <span className="truncate font-semibold text-amber-100">{item.label}</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300 shrink-0">
                    Votar
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : !loadingReceipts && progress.totalOpenContests > 0 ? (
          <div className="flex items-center gap-2 text-[11px] text-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Você já votou em todas as disputas abertas agora!</span>
          </div>
        ) : (
          <p className="text-[11px] text-zinc-400">
            Nenhuma votação aberta no momento. Ative alertas para não perder a próxima rodada.
          </p>
        )}
      </div>

      {/* Oracle Snapshot Card */}
      <button
        type="button"
        onClick={() => go('/chaveamento?oraculo=1')}
        className="w-full rounded-2xl border border-amber-400/35 bg-[#12100a] hover:border-amber-400/65 p-3.5 text-left flex items-center justify-between gap-3 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-xl border border-amber-400/40 bg-amber-400/12 text-amber-300 inline-flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate">Oráculo da Chave</p>
            <p className="text-[11px] text-zinc-400 truncate">
              {oracleScore.totalPicks > 0
                ? oracleScore.decidedPicks > 0
                  ? `${oracleScore.accuracyPct}% de precisão · ${oracleScore.rankLabel}`
                  : `${oracleScore.totalPicks} palpites salvos neste aparelho`
                : 'Monte seus palpites e desafie amigos'}
            </p>
          </div>
        </div>
        <ArrowRight className="w-4 h-4 text-amber-300 shrink-0" />
      </button>

      {/* Favorite Editors List */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-950/85 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
            <Heart className="w-3.5 h-3.5 text-rose-400 fill-rose-400/30" />
            <span>Editores Favoritos</span>
          </p>
          <span className="font-mono-tabular text-[11px] text-zinc-400">
            {favoriteParticipants.length}
          </span>
        </div>

        {favoriteParticipants.length === 0 ? (
          <div className="py-3 text-center space-y-2">
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Favorite editores no perfil deles ou na Arena para acompanhar tudo em um só lugar.
            </p>
            <button
              type="button"
              onClick={() => go('/grupos')}
              className="min-h-[36px] px-3 rounded-lg border border-zinc-700 hover:border-zinc-500 text-[11px] font-semibold text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Explorar editores</span>
            </button>
          </div>
        ) : (
          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
            {favoriteParticipants.map((p) => {
              const liveMatch = matchups.find(
                (m) =>
                  (m.participantAId === p.id || m.participantBId === p.id) &&
                  getVotingStatusInfo(m).effectiveStatus === 'open',
              );
              const badge = liveMatch
                ? 'Em votação'
                : p.qualified
                  ? 'Classificado'
                  : 'Ver perfil';

              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-[#0d0d13] px-2.5 py-2"
                >
                  <button
                    type="button"
                    onClick={() =>
                      go(
                        liveMatch
                          ? `/chaveamento?duelo=${encodeURIComponent(liveMatch.id)}`
                          : `/participantes/${p.id}`,
                      )
                    }
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    <ParticipantAvatar
                      name={p.name}
                      channelName={p.channelName}
                      avatarUrl={p.avatarUrl}
                      channelUrl={p.channelUrl}
                      youtubeUrl={p.youtubeUrl}
                      sizeClass="w-8 h-8"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{p.name}</p>
                      <p
                        className={`text-[10px] font-mono-tabular ${
                          liveMatch
                            ? 'text-amber-300'
                            : p.qualified
                              ? 'text-emerald-300'
                              : 'text-zinc-400'
                        }`}
                      >
                        {badge}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const res = toggleFavoriteParticipant(p.id);
                      setFavoriteIds(res.ids);
                    }}
                    aria-label={`Remover ${p.name} dos favoritos`}
                    className="w-8 h-8 rounded-lg text-zinc-500 hover:text-rose-300 hover:bg-rose-500/10 inline-flex items-center justify-center shrink-0 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
