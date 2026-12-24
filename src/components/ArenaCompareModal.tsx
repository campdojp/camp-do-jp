import { ArrowRight, ExternalLink, Heart, Scale, Vote, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { isSafeHttpUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import type { Participant } from '../types/championship';
import {
  PASSPORT_UPDATED_EVENT,
  loadFavoriteParticipantIds,
  toggleFavoriteParticipant,
} from '../utils/fanPassport';
import { ParticipantAvatar } from './ParticipantAvatar';
import { YouTubePlayer } from './YouTubePlayer';

interface ArenaCompareModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  participantA: Participant;
  participantB: Participant;
  voteHref?: string;
  canVoteDirectly?: boolean;
  voteDisabledLabel?: string;
  onVoteParticipant?: (participant: Participant) => void;
}

export function ArenaCompareModal({
  open,
  onClose,
  title,
  subtitle,
  participantA,
  participantB,
  voteHref,
  canVoteDirectly = false,
  voteDisabledLabel,
  onVoteParticipant,
}: ArenaCompareModalProps) {
  const { navigate } = useRouter();
  const [mobileSide, setMobileSide] = useState<'a' | 'b'>('a');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteParticipantIds());

  useEffect(() => {
    const syncFavorites = () => setFavoriteIds(loadFavoriteParticipantIds());
    window.addEventListener(PASSPORT_UPDATED_EVENT, syncFavorites);
    return () => window.removeEventListener(PASSPORT_UPDATED_EVENT, syncFavorites);
  }, []);

  useEffect(() => {
    if (!open) return;
    setMobileSide('a');
    setFavoriteIds(loadFavoriteParticipantIds());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  const renderSide = (participant: Participant, label: string, className = '') => {
    const isFav = favoriteIds.includes(participant.id);
    const channelTitle = participant.channelName?.trim() || participant.name;
    const hasChannelUrl = Boolean(participant.channelUrl && isSafeHttpUrl(participant.channelUrl));

    return (
      <div
        className={`flex flex-col rounded-xl border border-zinc-800/90 bg-[#08080c] overflow-hidden ${className}`}
      >
        <div className="p-3.5 sm:p-4 border-b border-zinc-800/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <ParticipantAvatar
              name={participant.name}
              channelName={channelTitle}
              avatarUrl={participant.avatarUrl}
              channelUrl={participant.channelUrl}
              youtubeUrl={participant.youtubeUrl}
              sizeClass="w-10 h-10"
            />
            <div className="min-w-0">
              <p className="font-mono-tabular text-[10px] uppercase text-amber-400">{label}</p>
              <h3 className="font-display text-sm sm:text-base font-bold text-white truncate">
                {participant.name}
              </h3>
              <p className="text-[11px] text-zinc-400 truncate">{participant.editTitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const res = toggleFavoriteParticipant(participant.id);
                setFavoriteIds(res.ids);
              }}
              aria-label={isFav ? `Remover ${participant.name} dos favoritos` : `Favoritar ${participant.name}`}
              title={isFav ? 'Nos seus favoritos' : 'Favoritar editor'}
              className={`min-w-[38px] min-h-[38px] rounded-lg border inline-flex items-center justify-center transition-colors ${
                isFav
                  ? 'border-rose-400/60 bg-rose-500/15 text-rose-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white hover:border-zinc-600'
              }`}
            >
              <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
            </button>
            {hasChannelUrl && (
              <a
                href={participant.channelUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Abrir canal de ${participant.name}`}
                className="min-w-[38px] min-h-[38px] rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white hover:border-zinc-600 inline-flex items-center justify-center transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>

        <div className="p-3 sm:p-4 bg-black/30">
          <YouTubePlayer
            youtubeUrl={participant.youtubeUrl}
            title={participant.editTitle}
            participantName={participant.name}
          />
        </div>

        <div className="p-3.5 sm:p-4 mt-auto border-t border-zinc-800/80 flex items-center justify-between gap-2.5 bg-[#0b0b10]">
          <button
            type="button"
            onClick={() => {
              onClose();
              navigate(`/participantes/${participant.id}`);
            }}
            className="min-h-[40px] px-3 rounded-lg border border-zinc-800 hover:border-zinc-600 text-xs font-medium text-zinc-300 hover:text-white transition-colors"
          >
            Ver perfil
          </button>

          {onVoteParticipant && canVoteDirectly ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onVoteParticipant(participant);
              }}
              className="min-h-[40px] px-4 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Vote className="w-3.5 h-3.5" />
              <span>Votar em {participant.name.split(' ')[0]}</span>
            </button>
          ) : voteDisabledLabel ? (
            <span className="text-[11px] font-mono-tabular text-zinc-400">{voteDisabledLabel}</span>
          ) : null}
        </div>
      </div>
    );
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          role="dialog"
          aria-modal="true"
          aria-label={`Arena de comparação: ${participantA.name} contra ${participantB.name}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[80] bg-black/88 sm:backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
        >
          <motion.div
            data-preserve-dark="true"
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 450, damping: 36 }}
            className="w-full max-w-6xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col rounded-2xl border border-zinc-800 bg-[#0b0b10] text-zinc-100 shadow-[0_28px_80px_-14px_rgba(0,0,0,0.95)] overflow-hidden"
          >
            <div className="h-[2px] shrink-0 w-full bg-gradient-to-r from-transparent via-amber-400/85 to-transparent" />

            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-zinc-800/85 flex items-center justify-between gap-3 shrink-0 bg-[#101018]">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl border border-amber-400/40 bg-amber-400/12 text-amber-300 inline-flex items-center justify-center shrink-0">
                  <Scale className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-mono-tabular text-amber-400 truncate">
                    Arena de Comparação · {subtitle || 'Avaliação justa'}
                  </p>
                  <h2 className="font-display text-sm sm:text-lg font-extrabold text-white truncate">
                    {title}
                  </h2>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {voteHref && !onVoteParticipant && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(voteHref);
                    }}
                    className="hidden sm:inline-flex min-h-[38px] px-3.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-extrabold items-center gap-1.5 transition-colors"
                  >
                    <span>Ir para votação</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar arena de comparação"
                  className="w-9 h-9 rounded-full border border-zinc-800 bg-zinc-900/90 hover:border-zinc-600 text-zinc-400 hover:text-white inline-flex items-center justify-center shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Mobile switcher so videos stay huge and readable on phones */}
            <div className="md:hidden px-3 pt-3 pb-2 bg-[#0d0d14] border-b border-zinc-800/70 shrink-0">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-zinc-800 bg-zinc-950">
                {(
                  [
                    ['a', participantA.name],
                    ['b', participantB.name],
                  ] as const
                ).map(([side, label]) => (
                  <button
                    key={side}
                    type="button"
                    onClick={() => setMobileSide(side)}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-bold truncate transition-colors ${
                      mobileSide === side
                        ? 'bg-amber-400 text-zinc-950'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5">
              {/* Single mounted pair: side-by-side on desktop, tabbed on mobile (no duplicate hidden iframes) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                {renderSide(
                  participantA,
                  'Lado A',
                  mobileSide === 'a' ? 'flex' : 'hidden md:flex',
                )}
                {renderSide(
                  participantB,
                  'Lado B',
                  mobileSide === 'b' ? 'flex' : 'hidden md:flex',
                )}
              </div>

              {voteHref && !onVoteParticipant && (
                <div className="mt-4 sm:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(voteHref);
                    }}
                    className="w-full min-h-[44px] rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                  >
                    <span>Ir votar neste duelo</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <p className="mt-4 text-[11px] text-zinc-500 text-center">
                Dica: compare ritmo, transições e sincronização antes de registrar seu voto secreto.
              </p>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
