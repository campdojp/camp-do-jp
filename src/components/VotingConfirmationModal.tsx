import { AlertCircle, CheckCircle2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  requestChallenge,
  submitVerifiedVote,
  type VoterSession,
  type VotingChallenge,
} from '../services/votingService';
import type { ContestTarget, Participant, VoterReceipt } from '../types/championship';
import { ParticipantAvatar } from './ParticipantAvatar';

interface VotingConfirmationModalProps {
  open: boolean;
  contest: ContestTarget;
  participant: Participant | null;
  session: VoterSession | null;
  existingReceipt: VoterReceipt | null;
  onClose: () => void;
  onSuccess: (receipt: VoterReceipt) => void;
}

export function VotingConfirmationModal({
  open,
  contest,
  participant,
  session,
  existingReceipt,
  onClose,
  onSuccess,
}: VotingConfirmationModalProps) {
  const [challenge, setChallenge] = useState<VotingChallenge | null>(null);
  const [answer, setAnswer] = useState('');
  const [loadingChallenge, setLoadingChallenge] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadChallenge = async () => {
    if (!session) return;
    setLoadingChallenge(true);
    setError(null);
    setAnswer('');
    try {
      const ch = await requestChallenge(contest.id, session.sessionToken);
      setChallenge(ch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar verificação.');
    } finally {
      setLoadingChallenge(false);
    }
  };

  useEffect(() => {
    if (open && participant && session) {
      void loadChallenge();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, participant?.id, contest.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  if (!open || !participant) return null;

  const isUpdate = Boolean(existingReceipt && contest.allowVoteChange);
  const channelTitle = participant.channelName?.trim() || participant.name;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !challenge) return;
    if (!answer.trim()) {
      setError('Informe o resultado da verificação antes de confirmar.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const receipt = await submitVerifiedVote({
        contest,
        participantId: participant.id,
        nonce: challenge.nonce,
        challengeToken: challenge.challengeToken,
        answer: answer.trim(),
        session,
        isUpdate,
      });
      onSuccess(receipt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível registrar seu voto.');
      void loadChallenge();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vote-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md border border-zinc-800 bg-[#0b0b0e] rounded-sm shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <ShieldCheck className="w-4 h-4 text-zinc-300" />
            <span>Confirmação · {contest.name}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fechar janela de confirmação"
            className="p-1.5 text-zinc-400 hover:text-white rounded-sm transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-6 space-y-5">
          <div>
            <h2 id="vote-modal-title" className="font-display text-lg font-semibold text-white">
              {isUpdate ? `Alterar voto para ${participant.name}` : `Votar em ${participant.name}`}
            </h2>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
              {contest.allowVoteChange
                ? 'Você pode alterar sua escolha enquanto a votação estiver aberta.'
                : 'Você tem direito a 1 voto neste confronto.'}
            </p>
          </div>

          <div className="flex items-center gap-3.5 p-4 border border-zinc-800 bg-[#121216] rounded-sm">
            <ParticipantAvatar
              name={participant.name}
              channelName={channelTitle}
              avatarUrl={participant.avatarUrl}
              sizeClass="w-12 h-12"
            />
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold text-white truncate">
                {participant.name}
              </p>
              <p className="text-xs text-zinc-400 truncate">{channelTitle}</p>
              <p className="text-xs text-zinc-300 truncate mt-0.5">{participant.editTitle}</p>
            </div>
          </div>

          <div className="space-y-2 border border-zinc-800 bg-[#08080a] p-4 rounded-sm">
            <div className="flex items-center justify-between">
              <label htmlFor="challenge-input" className="text-xs font-medium text-zinc-300">
                Confirmação rápida (anti-robô)
              </label>
              <button
                type="button"
                onClick={loadChallenge}
                disabled={loadingChallenge || submitting}
                className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200 transition-colors"
              >
                <RefreshCw className={`w-3 h-3 ${loadingChallenge ? 'animate-spin' : ''}`} />
                <span>Outro cálculo</span>
              </button>
            </div>

            {challenge ? (
              <div className="flex items-center gap-3 pt-1">
                <div className="px-3.5 py-2 border border-zinc-800 bg-[#121216] rounded-sm font-mono-tabular text-sm font-semibold text-white whitespace-nowrap select-none">
                  {challenge.prompt} =
                </div>
                <input
                  id="challenge-input"
                  type="number"
                  inputMode="numeric"
                  autoFocus
                  required
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Digite o resultado"
                  className="w-full px-3.5 py-2 text-sm bg-[#121216] border border-zinc-700 rounded-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 font-mono-tabular"
                />
              </div>
            ) : (
              <p className="text-xs text-zinc-500 py-2">
                {loadingChallenge ? 'Preparando confirmação...' : 'Desafio indisponível.'}
              </p>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 border border-red-900/50 bg-red-950/20 text-xs text-red-200 rounded-sm"
            >
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-zinc-800/80">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium text-zinc-300 border border-zinc-800 rounded-sm hover:border-zinc-600 hover:text-white transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || loadingChallenge || !challenge}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 rounded-sm transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'Registrando...' : 'Confirmar voto'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
