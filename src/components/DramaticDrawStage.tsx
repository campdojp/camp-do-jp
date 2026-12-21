import {
  CheckCircle2,
  Dices,
  FastForward,
  Play,
  Shuffle,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { Group, Participant, RegistrationRecord } from '../types/championship';
import { ParticipantAvatar } from './ParticipantAvatar';

export interface DramaticDrawQueueItem {
  itemId: string;
  name: string;
  avatarUrl: string;
  channelHandle: string;
  groupId: string;
  slotOrder: number;
  reg?: RegistrationRecord;
  participant?: Participant;
}

interface DramaticDrawStageProps {
  open: boolean;
  onClose: () => void;
  seedLabel: string;
  sourceLabel: string;
  groups: Group[];
  queue: DramaticDrawQueueItem[];
  staticBuckets: Record<
    string,
    Array<{ id: string; name: string; avatarUrl?: string; isDemo?: boolean }>
  >;
  saving: boolean;
  onConfirmSave: () => Promise<void>;
  onReshuffle: () => void;
}

function playDrawSound(type: 'tick' | 'reveal' | 'finish', muted: boolean) {
  if (muted) return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    if (type === 'tick') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(280, now + 0.035);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.045);
    } else if (type === 'reveal') {
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.045);
        gain.gain.setValueAtTime(0.1, now + idx * 0.045);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.045);
        osc.stop(now + idx * 0.045 + 0.25);
      });
    } else {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.06);
        gain.gain.setValueAtTime(0.11, now + idx * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.06);
        osc.stop(now + idx * 0.06 + 0.44);
      });
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore audio context blocks
  }
}

export function DramaticDrawStage({
  open,
  onClose,
  seedLabel,
  sourceLabel,
  groups,
  queue,
  staticBuckets,
  saving,
  onConfirmSave,
  onReshuffle,
}: DramaticDrawStageProps) {
  const [revealedCount, setRevealedCount] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rouletteDisplay, setRouletteDisplay] = useState<{
    name: string;
    avatarUrl: string;
    channelHandle: string;
    channelUrl?: string;
    youtubeUrl?: string;
  } | null>(null);
  const [lastRevealed, setLastRevealed] = useState<DramaticDrawQueueItem | null>(null);

  const spinTimersRef = useRef<number[]>([]);

  const clearTimers = () => {
    spinTimersRef.current.forEach((id) => window.clearTimeout(id));
    spinTimersRef.current = [];
  };

  useEffect(() => {
    if (!open) {
      clearTimers();
      setIsSpinning(false);
      setAutoRunning(false);
      return;
    }
    clearTimers();
    setRevealedCount(0);
    setIsSpinning(false);
    setAutoRunning(false);
    setRouletteDisplay(null);
    setLastRevealed(null);
  }, [open, seedLabel]);

  useEffect(() => {
    return () => clearTimers();
  }, []);

  const revealSingleNext = (onDone?: () => void) => {
    if (isSpinning || revealedCount >= queue.length) return;
    const targetItem = queue[revealedCount];
    const remainingPool = queue.slice(revealedCount);

    setIsSpinning(true);
    setLastRevealed(null);

    const stepDelays = [75, 75, 85, 95, 110, 125, 145, 175, 210, 260];
    let elapsed = 0;

    stepDelays.forEach((delay, stepIdx) => {
      elapsed += delay;
      const t = window.setTimeout(() => {
        const candidate =
          stepIdx === stepDelays.length - 1
            ? targetItem
            : remainingPool[(stepIdx + Math.floor(Math.random() * remainingPool.length)) % remainingPool.length];
        setRouletteDisplay({
          name: candidate.name,
          avatarUrl: candidate.avatarUrl,
          channelHandle: candidate.channelHandle,
          channelUrl: candidate.reg?.channelUrl || candidate.participant?.channelUrl,
          youtubeUrl: candidate.participant?.youtubeUrl,
        });
        playDrawSound('tick', muted);
      }, elapsed);
      spinTimersRef.current.push(t);
    });

    const finalizeTimer = window.setTimeout(() => {
      const nextCount = revealedCount + 1;
      setRevealedCount(nextCount);
      setLastRevealed(targetItem);
      setIsSpinning(false);
      playDrawSound(nextCount >= queue.length ? 'finish' : 'reveal', muted);
      onDone?.();
    }, elapsed + 280);
    spinTimersRef.current.push(finalizeTimer);
  };

  useEffect(() => {
    if (!autoRunning || isSpinning || !open) return;
    if (revealedCount >= queue.length) {
      setAutoRunning(false);
      return;
    }
    const t = window.setTimeout(() => {
      revealSingleNext();
    }, 620);
    spinTimersRef.current.push(t);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRunning, isSpinning, revealedCount, queue.length, open]);

  if (!open) return null;

  const allRevealed = revealedCount >= queue.length;
  const orderedGroups = [...groups].sort((a, b) => a.order - b.order);
  const currentTargetGroup = lastRevealed
    ? groups.find((g) => g.id === lastRevealed.groupId)
    : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Palco de Sorteio ao Vivo CAMP JP"
      className="fixed inset-0 z-50 bg-[#050506]/95 sm:backdrop-blur-sm overflow-y-auto p-4 sm:p-6"
    >
      <div className="max-w-7xl mx-auto space-y-6 pb-8">
        {/* Broadcast Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-zinc-800 bg-[#0b0b0e] px-5 py-4 rounded-sm">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular text-amber-400">
              <Dices className="w-3.5 h-3.5" />
              <span>PALCO DE SORTEIO AO VIVO · @JPEdits00</span>
              <span className="text-zinc-600">·</span>
              <span className="text-zinc-400">SEMENTE {seedLabel}</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
              Sorteio Oficial dos Grupos — {sourceLabel}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="p-2 border border-zinc-800 bg-[#121216] text-zinc-300 hover:text-white rounded-sm"
              title={muted ? 'Ativar áudio do sorteio' : 'Silenciar áudio do sorteio'}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              disabled={isSpinning || saving}
              onClick={() => {
                clearTimers();
                setAutoRunning(false);
                onReshuffle();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-zinc-700 hover:border-zinc-500 text-zinc-200 rounded-sm disabled:opacity-40"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>Reembaralhar</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              aria-label="Fechar palco do sorteio"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-zinc-400 hover:text-white border border-zinc-800 rounded-sm"
            >
              <X className="w-4 h-4" />
              <span>Fechar</span>
            </button>
          </div>
        </div>

        {/* Center Roulette Spotlight Card */}
        <div className="border border-amber-400/40 bg-gradient-to-b from-[#13110c] via-[#0b0b0e] to-[#08080a] rounded-sm p-6 sm:p-8 flex flex-col lg:flex-row items-center justify-between gap-8">
          <div className="flex flex-col sm:flex-row items-center gap-6 text-center sm:text-left">
            <motion.div
              key={rouletteDisplay?.name || 'idle'}
              initial={{ scale: 0.92, opacity: 0.7 }}
              animate={{ scale: isSpinning ? [0.96, 1.04, 0.98] : 1, opacity: 1 }}
              transition={{ duration: 0.16 }}
              className={`p-1.5 rounded-full border-2 ${
                lastRevealed
                  ? 'border-amber-400 shadow-[0_0_32px_-6px_rgba(251,191,36,0.75)]'
                  : isSpinning
                    ? 'border-amber-400/70'
                    : 'border-zinc-700'
              }`}
            >
              <ParticipantAvatar
                name={rouletteDisplay?.name || 'CAMP JP'}
                channelName={rouletteDisplay?.channelHandle}
                avatarUrl={rouletteDisplay?.avatarUrl}
                channelUrl={rouletteDisplay?.channelUrl}
                youtubeUrl={rouletteDisplay?.youtubeUrl}
                sizeClass="w-24 h-24"
              />
            </motion.div>

            <div className="space-y-2">
              <p className="font-mono-tabular text-xs uppercase tracking-wider text-amber-400">
                {allRevealed
                  ? `Sorteio completo (${queue.length}/${queue.length} revelados)`
                  : isSpinning
                    ? 'Sorteando editor...'
                    : lastRevealed
                      ? `Sorteado para ${currentTargetGroup?.name || lastRevealed.groupId.toUpperCase()}!`
                      : `Pronto para sortear (${revealedCount}/${queue.length})`}
              </p>

              <h3 className="font-display text-2xl sm:text-4xl font-extrabold text-white tracking-tight">
                {rouletteDisplay?.name || 'Clique em Revelar Próximo'}
              </h3>

              <p className="text-xs sm:text-sm text-zinc-400">
                {lastRevealed
                  ? `${lastRevealed.channelHandle || lastRevealed.name} entra na posição #${lastRevealed.slotOrder} do ${currentTargetGroup?.name || ''}.`
                  : rouletteDisplay?.channelHandle ||
                    'Ideal para gravar a tela e anunciar os grupos no canal @JPEdits00.'}
              </p>
            </div>
          </div>

          {/* Action Controls */}
          <div className="flex flex-wrap items-center justify-center lg:justify-end gap-3 shrink-0">
            {!allRevealed && (
              <>
                <button
                  type="button"
                  disabled={isSpinning || autoRunning}
                  onClick={() => revealSingleNext()}
                  className="inline-flex items-center gap-2 px-5 py-3 text-xs sm:text-sm font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {isSpinning
                      ? 'Girando roleta...'
                      : `Revelar Próximo (${revealedCount + 1}/${queue.length})`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setAutoRunning((v) => !v)}
                  className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-semibold rounded-sm border transition-colors whitespace-nowrap ${
                    autoRunning
                      ? 'border-red-500/60 bg-red-500/15 text-red-200'
                      : 'border-zinc-700 bg-[#121216] text-zinc-100 hover:border-amber-400/60'
                  }`}
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{autoRunning ? 'Pausar Auto' : 'Revelar Todos Auto'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    clearTimers();
                    setAutoRunning(false);
                    setIsSpinning(false);
                    const last = queue[queue.length - 1] || null;
                    if (last) {
                      setRouletteDisplay({
                        name: last.name,
                        avatarUrl: last.avatarUrl,
                        channelHandle: last.channelHandle,
                        channelUrl: last.reg?.channelUrl || last.participant?.channelUrl,
                        youtubeUrl: last.participant?.youtubeUrl,
                      });
                      setLastRevealed(last);
                    }
                    setRevealedCount(queue.length);
                    playDrawSound('finish', muted);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-3 text-xs font-medium text-zinc-300 border border-zinc-800 hover:border-zinc-600 rounded-sm whitespace-nowrap"
                >
                  <FastForward className="w-3.5 h-3.5" />
                  <span>Revelar Tudo Já</span>
                </button>
              </>
            )}

            {allRevealed && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void onConfirmSave()}
                className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-zinc-950 rounded-sm transition-colors whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{saving ? 'Salvando no banco...' : 'Confirmar e Salvar Sorteio no Banco'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Live 8-Group Broadcast Board */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {orderedGroups.map((g) => {
            const locked = staticBuckets[g.id] || [];
            const revealedInGroup = queue
              .slice(0, revealedCount)
              .filter((q) => q.groupId === g.id);
            const isJustHit = lastRevealed?.groupId === g.id;

            return (
              <div
                key={g.id}
                className={`border rounded-sm p-4 space-y-3 bg-[#0b0b0e] transition-all ${
                  isJustHit
                    ? 'border-amber-400 shadow-[0_0_24px_-12px_rgba(251,191,36,0.75)]'
                    : 'border-zinc-800/90'
                }`}
              >
                <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2">
                  <h4 className="font-display text-sm font-bold text-white">{g.name}</h4>
                  <span className="font-mono-tabular text-[11px] text-amber-400">
                    {locked.length + revealedInGroup.length} editor
                    {locked.length + revealedInGroup.length === 1 ? '' : 'es'}
                  </span>
                </div>

                <div className="space-y-2 min-h-[120px]">
                  {locked.map((item) => (
                    <div
                      key={item.id}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-sm border text-xs ${
                        item.isDemo
                          ? 'border-dashed border-zinc-800 text-zinc-500'
                          : 'border-zinc-800 bg-[#121216] text-zinc-200'
                      }`}
                    >
                      <ParticipantAvatar
                        name={item.name}
                        avatarUrl={item.avatarUrl}
                        sizeClass="w-6 h-6"
                      />
                      <span className="truncate flex-1">{item.name}</span>
                    </div>
                  ))}

                  <AnimatePresence>
                    {revealedInGroup.map((rev) => (
                      <motion.div
                        key={rev.itemId}
                        initial={{ opacity: 0, x: -10, scale: 0.96 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        transition={{ duration: 0.22 }}
                        className="flex items-center gap-2 px-2.5 py-2 rounded-sm border border-amber-400/50 bg-amber-400/10 text-xs text-white"
                      >
                        <span className="font-mono-tabular text-[10px] text-amber-300 w-4 shrink-0">
                          #{rev.slotOrder}
                        </span>
                        <ParticipantAvatar
                          name={rev.name}
                          channelName={rev.channelHandle}
                          avatarUrl={rev.avatarUrl}
                          channelUrl={rev.reg?.channelUrl || rev.participant?.channelUrl}
                          youtubeUrl={rev.participant?.youtubeUrl}
                          sizeClass="w-6 h-6"
                        />
                        <span className="truncate font-semibold flex-1">{rev.name}</span>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
