import { AlertCircle, CheckCircle2, Vote, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { submitDirectVote, type VoterSession } from '../services/votingService';
import type { ContestTarget, Participant, VoterReceipt } from '../types/championship';
import { ParticipantAvatar } from './ParticipantAvatar';

interface VotingConfirmationModalProps {
  open: boolean;
  contest: ContestTarget;
  participant: Participant | null;
  session: VoterSession | null;
  existingReceipt: VoterReceipt | null;
  testMode?: boolean;
  onSandboxSubmit?: (participant: Participant) => Promise<VoterReceipt>;
  onClose: () => void;
  onSuccess: (receipt: VoterReceipt) => void;
}

export function VotingConfirmationModal({
  open,
  contest,
  participant,
  session,
  existingReceipt,
  testMode = false,
  onSandboxSubmit,
  onClose,
  onSuccess,
}: VotingConfirmationModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
    }
  }, [open, participant?.id, contest.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  const channelTitle = participant ? participant.channelName?.trim() || participant.name : '';
  const isUpdate = Boolean(existingReceipt && contest.allowVoteChange);

  const handleConfirm = async () => {
    if (!participant) return;
    setSubmitting(true);
    setError(null);
    try {
      if (onSandboxSubmit) {
        const receipt = await onSandboxSubmit(participant);
        onSuccess(receipt);
        return;
      }
      if (testMode) {
        await new Promise((r) => window.setTimeout(r, 220));
        onSuccess({
          id: `test_${contest.id}_${Date.now()}`,
          groupId: contest.id,
          participantId: participant.id,
          voterId: 'admin_test_simulator',
          votedAt: new Date().toISOString(),
        });
        return;
      }
      const receipt = await submitDirectVote({
        contest,
        participantId: participant.id,
        session,
        isUpdate,
      });
      onSuccess(receipt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível registrar seu voto.');
    } finally {
      setSubmitting(false);
    }
  };

  const modalNode = (
    <AnimatePresence>
      {open && participant && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="vote-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) onClose();
          }}
          className="fixed inset-0 z-[78] flex items-center justify-center bg-black/84 sm:backdrop-blur-sm p-3 sm:p-6 overflow-hidden"
        >
          <motion.div
            data-preserve-dark="true"
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 540, damping: 36, mass: 0.65 }}
            className="w-full max-w-md border border-zinc-800 bg-[#0b0b0f] text-zinc-100 rounded-2xl shadow-2xl overflow-hidden max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col"
          >
            <div className="h-[2px] shrink-0 w-full bg-gradient-to-r from-transparent via-amber-400/80 to-transparent" />
            <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-zinc-800 shrink-0 bg-[#101017]">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Vote className={`w-4 h-4 ${testMode || onSandboxSubmit ? 'text-amber-400' : 'text-zinc-300'}`} />
                <span>
                  {testMode || onSandboxSubmit ? `SIMULAÇÃO 5s · ${contest.name}` : contest.name}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                aria-label="Fechar janela de confirmação"
                className="w-9 h-9 inline-flex items-center justify-center text-zinc-400 hover:text-white rounded-full border border-zinc-800 bg-zinc-900/80 hover:border-zinc-600 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 p-5 sm:p-6 space-y-5 overflow-y-auto overscroll-contain">
              {(testMode || onSandboxSubmit) && (
                <div className="border border-amber-500/50 bg-amber-500/10 px-3.5 py-2.5 rounded-xl text-xs text-amber-200 leading-relaxed">
                  <strong className="text-amber-300">Voto Efêmero de Teste (5s):</strong>{' '}
                  {onSandboxSubmit
                    ? 'Este voto será contabilizado no confronto de teste em tabela isolada e deletado automaticamente após 5 segundos.'
                    : 'Executa o fluxo visual completo de confirmação nesta tela para validação.'}
                </div>
              )}

              <div>
                <h2 id="vote-modal-title" className="font-display text-lg font-semibold text-white">
                  {isUpdate ? `Alterar voto para ${participant.name}` : `Confirmar voto em ${participant.name}`}
                </h2>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  {contest.allowVoteChange
                    ? 'Você pode alterar sua escolha enquanto a votação estiver aberta.'
                    : 'Regra oficial: 1 voto por dispositivo neste confronto.'}
                </p>
              </div>

              <div className="flex items-center gap-3.5 p-4 border border-zinc-800 bg-[#121216] rounded-xl">
                <ParticipantAvatar
                  name={participant.name}
                  channelName={channelTitle}
                  avatarUrl={participant.avatarUrl}
                  channelUrl={participant.channelUrl}
                  youtubeUrl={participant.youtubeUrl}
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

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3 border border-red-900/50 bg-red-950/20 text-xs text-red-200 rounded-xl"
                >
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-2 border-t border-zinc-800/80">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium text-zinc-300 border border-zinc-800 rounded-xl hover:border-zinc-600 hover:text-white transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirm()}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-bold rounded-xl transition-colors disabled:opacity-50 bg-amber-400 hover:bg-amber-300 text-zinc-950"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'Registrando...'
                      : testMode || onSandboxSubmit
                        ? 'Confirmar Voto (Teste 5s)'
                        : 'Confirmar voto'}
                  </span>
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
