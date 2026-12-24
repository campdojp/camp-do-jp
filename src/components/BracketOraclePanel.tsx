import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  RotateCcw,
  Share2,
  Sparkles,
  Trophy,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../context/ThemeContext';
import type { KnockoutStage, Matchup, Participant } from '../types/championship';
import {
  type OraclePicksMap,
  applyOraclePick,
  compareOraclePicks,
  encodeOracleShareToken,
  exportOraclePosterPng,
  loadOraclePicks,
  resolveOracleMatchSlots,
  saveOraclePicks,
  scoreOraclePredictions,
} from '../utils/bracketOracle';
import { getKnockoutStageLabel } from '../utils/votingRules';

interface BracketOraclePanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  matchups: Matchup[];
  participants: Participant[];
  hasRoundOf32: boolean;
  friendPicks?: OraclePicksMap | null;
}

export function BracketOraclePanel({
  open,
  onClose,
  title,
  matchups,
  participants,
  hasRoundOf32,
  friendPicks,
}: BracketOraclePanelProps) {
  const { themeMeta } = useTheme();
  const [picks, setPicks] = useState<OraclePicksMap>(() => loadOraclePicks());
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const stageOrder: KnockoutStage[] = useMemo(
    () =>
      hasRoundOf32
        ? ['round_of_32', 'round_of_16', 'quarterfinals', 'semifinals', 'final']
        : ['round_of_16', 'quarterfinals', 'semifinals', 'final'],
    [hasRoundOf32],
  );
  const [activeStage, setActiveStage] = useState<KnockoutStage>(
    hasRoundOf32 ? 'round_of_32' : 'round_of_16',
  );

  useEffect(() => {
    setActiveStage((prev) => (stageOrder.includes(prev) ? prev : stageOrder[0]));
  }, [stageOrder]);

  useEffect(() => {
    saveOraclePicks(picks);
  }, [picks]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(t);
  }, [notice]);

  const participantsById = useMemo(
    () => new Map(participants.map((p) => [p.id, p])),
    [participants],
  );
  const matchupsById = useMemo(() => new Map(matchups.map((m) => [m.id, m])), [matchups]);

  const score = useMemo(() => scoreOraclePredictions(picks, matchups), [picks, matchups]);
  const friendScore = useMemo(
    () => (friendPicks ? scoreOraclePredictions(friendPicks, matchups) : null),
    [friendPicks, matchups],
  );
  const comparison = useMemo(
    () => (friendPicks ? compareOraclePicks(picks, friendPicks) : null),
    [picks, friendPicks],
  );

  const stageIds = useMemo(() => {
    const countMap: Record<KnockoutStage, string[]> = {
      round_of_32: Array.from({ length: 16 }, (_, i) => `t${i + 1}`),
      round_of_16: ['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8'],
      quarterfinals: ['q1', 'q2', 'q3', 'q4'],
      semifinals: ['s1', 's2'],
      final: ['f1'],
      tiebreaker: [],
    };
    return countMap[activeStage] || [];
  }, [activeStage]);

  const champPick = picks['f1'] ? participantsById.get(picks['f1']) : undefined;

  const handlePick = (matchId: string, participantId: string) => {
    setPicks((prev) => applyOraclePick(prev, matchId, participantId));
  };

  const handleCopyShareLink = async () => {
    const token = encodeOracleShareToken(picks);
    if (!token) {
      setNotice('Escolha pelo menos 1 duelo antes de compartilhar.');
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}?palpite=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Link do seu palpite copiado! Mande para comparar.');
    } catch {
      setNotice('Copie pela barra de endereço após salvar seus palpites.');
    }
  };

  const handleExportPoster = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const [bg, surface, accent] = themeMeta.swatches || ['#070709', '#14141a', '#facc15'];
      const text = themeMeta.mode === 'light' ? '#1c1917' : '#f4f4f5';
      await exportOraclePosterPng({
        title,
        picks,
        participantsById,
        score,
        colors: { bg, surface, accent, text },
      });
      setNotice('Poster 1080×1350 do Oráculo baixado!');
    } catch {
      setNotice('Não foi possível gerar a imagem agora.');
    } finally {
      setExporting(false);
    }
  };

  const handleReset = () => {
    setPicks({});
    setNotice('Seus palpites foram limpos.');
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-label="Oráculo da Chave"
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-3xl max-h-[90dvh] rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-[#0a0a0f] text-zinc-100 flex flex-col overflow-hidden shadow-2xl"
          >
            {/* Header */}
            <header className="shrink-0 px-5 py-4 border-b border-zinc-800/80 flex items-center justify-between gap-3 bg-[#0e0f16]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl border border-amber-400/35 bg-amber-400/10 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5 text-amber-400" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-extrabold text-white truncate">
                    Oráculo da Chave
                  </h2>
                  <p className="text-[11px] text-zinc-400 truncate">
                    Crave sua chave sem login, compare com amigos e gere seu poster.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar Oráculo"
                className="w-9 h-9 rounded-lg border border-zinc-800 hover:border-zinc-600 text-zinc-400 hover:text-white inline-flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            {/* Score & Compare Strip */}
            <div className="shrink-0 px-5 py-3 border-b border-zinc-800/70 bg-[#0c0d13] flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <span className="text-[10px] font-mono-tabular uppercase text-zinc-500 block">
                    Precisão
                  </span>
                  <span className="font-display text-base font-extrabold text-amber-400">
                    {score.decidedPicks > 0 ? `${score.accuracyPct}%` : '—'}
                  </span>
                  <span className="text-[11px] text-zinc-400 ml-1.5">
                    ({score.correct}/{score.decidedPicks} decididos)
                  </span>
                </div>
                <div className="h-6 w-px bg-zinc-800 hidden sm:block" />
                <div>
                  <span className="text-[10px] font-mono-tabular uppercase text-zinc-500 block">
                    Patente
                  </span>
                  <span className="font-semibold text-white">{score.rankLabel}</span>
                </div>
                <div className="h-6 w-px bg-zinc-800 hidden sm:block" />
                <div>
                  <span className="text-[10px] font-mono-tabular uppercase text-zinc-500 block">
                    Campeão cravado
                  </span>
                  <span className="font-semibold text-amber-200 inline-flex items-center gap-1">
                    <Trophy className="w-3 h-3 text-amber-400" />
                    {champPick ? champPick.name : 'Escolha abaixo'}
                  </span>
                </div>
              </div>

              {friendPicks && comparison && friendScore && (
                <div className="rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 flex items-center gap-2 text-[11px] text-sky-100">
                  <Users className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  <span>
                    Vs amigo: <strong>{comparison.agreementPct}% iguais</strong>
                    {friendScore.decidedPicks > 0
                      ? ` · Amigo ${friendScore.accuracyPct}%`
                      : ''}
                  </span>
                </div>
              )}
            </div>

            {/* Stage Tabs */}
            <div className="shrink-0 px-5 pt-3 pb-2 flex gap-1.5 overflow-x-auto border-b border-zinc-800/60">
              {stageOrder.map((st) => {
                const active = activeStage === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setActiveStage(st)}
                    className={`min-h-[34px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-amber-400 text-zinc-950'
                        : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                    }`}
                  >
                    {getKnockoutStageLabel(st)}
                  </button>
                );
              })}
            </div>

            {/* Matchup Pick Grid */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-3">
              {notice && (
                <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-200 flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>{notice}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {stageIds.map((id) => {
                  const real = matchupsById.get(id);
                  const { participantAId, participantBId } = resolveOracleMatchSlots(
                    id,
                    matchupsById,
                    picks,
                  );
                  const pA = participantAId ? participantsById.get(participantAId) : undefined;
                  const pB = participantBId ? participantsById.get(participantBId) : undefined;
                  const myPick = picks[id];
                  const friendPick = friendPicks?.[id];
                  const isDecided = Boolean(real?.winnerId && real.winnerId.trim());
                  const isCorrect = isDecided && myPick && real?.winnerId === myPick;
                  const isWrong = isDecided && myPick && real?.winnerId !== myPick;

                  return (
                    <div
                      key={id}
                      className="rounded-xl border border-zinc-800 bg-[#10111a] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular uppercase">
                        <span className="text-zinc-500">{id}</span>
                        {isCorrect && (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                            <CheckCircle2 className="w-3 h-3" /> Acertou
                          </span>
                        )}
                        {isWrong && (
                          <span className="inline-flex items-center gap-1 text-red-400 font-bold">
                            <XCircle className="w-3 h-3" /> Errou
                          </span>
                        )}
                        {!isDecided && friendPick && myPick && (
                          <span className={friendPick === myPick ? 'text-sky-300' : 'text-amber-300'}>
                            {friendPick === myPick ? 'Mesmo palpite' : 'Palpite diferente'}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-1.5">
                        {[
                          { pid: participantAId, p: pA, slot: 'A' },
                          { pid: participantBId, p: pB, slot: 'B' },
                        ].map(({ pid, p, slot }) => {
                          const selected = Boolean(pid && myPick === pid);
                          const isFriendChoice = Boolean(pid && friendPick === pid);
                          const isRealWinner = Boolean(isDecided && pid && real?.winnerId === pid);
                          return (
                            <button
                              key={slot}
                              type="button"
                              disabled={!pid}
                              onClick={() => pid && handlePick(id, pid)}
                              className={`w-full min-h-[42px] px-3 py-2 rounded-lg border text-left text-xs flex items-center justify-between gap-2 transition-colors disabled:opacity-45 ${
                                selected
                                  ? 'border-amber-400 bg-amber-400/15 text-white font-bold'
                                  : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-600 text-zinc-200'
                              }`}
                            >
                              <span className="truncate">
                                {p ? p.name : 'Aguardando vencedor anterior'}
                              </span>
                              <span className="flex items-center gap-1.5 shrink-0 text-[10px]">
                                {isFriendChoice && (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 font-mono-tabular">
                                    Amigo
                                  </span>
                                )}
                                {isRealWinner && (
                                  <Trophy className="w-3.5 h-3.5 text-emerald-400" />
                                )}
                                {selected && <Check className="w-3.5 h-3.5 text-amber-400" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Footer Actions */}
            <footer className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#0e0f16] flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={handleReset}
                className="min-h-[38px] px-3 rounded-lg border border-zinc-800 hover:border-zinc-600 text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Limpar</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyShareLink()}
                  className="min-h-[38px] px-3.5 rounded-lg border border-zinc-700 hover:border-amber-400/50 bg-zinc-900 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  {notice?.includes('copiado') ? (
                    <Copy className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>Copiar link</span>
                </button>
                <button
                  type="button"
                  disabled={exporting || score.totalPicks === 0}
                  onClick={() => void handleExportPoster()}
                  className="min-h-[38px] px-4 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exporting ? 'Gerando poster…' : 'Baixar Poster PNG'}</span>
                </button>
              </div>
            </footer>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
