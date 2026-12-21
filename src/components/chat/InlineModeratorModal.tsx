import {
  Ban,
  Check,
  History,
  Loader2,
  ShieldAlert,
  Tag,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  adminAction,
  inspectChatUser,
  type ChatUserInspectionResponse,
} from '../../services/adminApiClient';
import { refreshCommunityFeedNow } from '../../services/communityService';
import type { ChatRole, LiveChatMessage } from '../../types/championship';

interface InlineModeratorModalProps {
  target: LiveChatMessage | null;
  availableRoles: ChatRole[];
  onClose: () => void;
  onRolesChanged?: () => void;
}

function formatDatePt(iso: string | null | undefined): string {
  if (!iso) return 'permanente';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function sanitizeColor(hex?: string): string {
  return hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#fbbf24';
}

export function InlineModeratorModal({
  target,
  availableRoles,
  onClose,
  onRolesChanged,
}: InlineModeratorModalProps) {
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [historyData, setHistoryData] = useState<ChatUserInspectionResponse | null>(null);
  const [muteReason, setMuteReason] = useState('');
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const targetRef = useRef(target);
  targetRef.current = target;
  const targetUuid = target?.userUuid || '';

  useEffect(() => {
    if (!targetUuid) return;
    setError(null);
    setNotice(null);
    setMuteReason('');
    setSelectedRoleIds((targetRef.current?.roles || []).map((r) => r.id));
    setHistoryData(null);
    let active = true;
    setLoading(true);
    inspectChatUser(targetUuid)
      .then((res) => {
        if (!active) return;
        setHistoryData(res);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Erro ao carregar histórico.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [targetUuid]);

  if (!target || typeof document === 'undefined') return null;

  const userUuid = target.userUuid || '';
  const activeMute = (historyData?.punishments || []).find((p) => p.type === 'mute' && p.active);

  const reloadHistory = async () => {
    if (!userUuid) return;
    const fresh = await inspectChatUser(userUuid);
    setHistoryData(fresh);
  };

  const handleMute = async (minutes: number, label: string) => {
    if (!userUuid) return;
    setBusy(`mute-${minutes}`);
    setError(null);
    setNotice(null);
    try {
      await adminAction('punish-chat-user', {
        userUuid,
        type: 'mute',
        durationMinutes: minutes,
        reason: muteReason.trim() || `Mutado via chat (${label})`,
      });
      await Promise.allSettled([reloadHistory(), refreshCommunityFeedNow()]);
      setNotice(`${target.channelName} mutado (${label}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao mutar usuário.');
    } finally {
      setBusy(null);
    }
  };

  const handleUnmute = async (punishmentId: string) => {
    setBusy('unmute');
    setError(null);
    setNotice(null);
    try {
      await adminAction('revoke-punishment', { punishmentId, userUuid, type: 'mute' });
      await Promise.allSettled([reloadHistory(), refreshCommunityFeedNow()]);
      setNotice(`Mute revogado para ${target.channelName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao desmutar.');
    } finally {
      setBusy(null);
    }
  };

  const handleToggleRole = (roleId: string) => {
    setSelectedRoleIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId],
    );
  };

  const handleSaveRoles = async () => {
    if (!userUuid) return;
    setBusy('roles');
    setError(null);
    setNotice(null);
    try {
      await adminAction('assign-user-roles', { userUuid, roleIds: selectedRoleIds });
      await refreshCommunityFeedNow();
      onRolesChanged?.();
      setNotice('Tags atualizadas para este usuário.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar tags.');
    } finally {
      setBusy(null);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Moderar ${target.channelName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[82] bg-black/84 sm:backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
    >
      <motion.div
        data-preserve-dark="true"
        initial={{ opacity: 0, y: 14, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
        className="w-full max-w-md max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col rounded-2xl border border-zinc-800 bg-[#0c0c11] text-zinc-100 shadow-2xl overflow-hidden"
      >
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3.5 border-b border-zinc-800/80 bg-[#111118]">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert className="w-4.5 h-4.5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold text-white truncate">
                {target.channelName}
              </h3>
              <p className="font-mono-tabular text-[10px] text-zinc-400 truncate">
                ID {userUuid.slice(0, 12)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar moderação"
            className="min-w-[38px] min-h-[38px] rounded-full hover:bg-zinc-800 inline-flex items-center justify-center text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 p-4 overflow-y-auto overscroll-contain space-y-4">
          {error && (
            <div className="rounded-xl border border-red-800/70 bg-red-950/35 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200">
              {notice}
            </div>
          )}

          {/* Mute / Unmute Controls */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-zinc-200">
              <span className="inline-flex items-center gap-1.5">
                {activeMute ? (
                  <VolumeX className="w-3.5 h-3.5 text-red-400" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>{activeMute ? 'Silenciado agora' : 'Silenciar usuário'}</span>
              </span>
              {activeMute && (
                <span className="font-mono-tabular text-[10px] text-red-300">
                  até {formatDatePt(activeMute.expiresAt)}
                </span>
              )}
            </div>

            {activeMute ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleUnmute(activeMute.id)}
                className="w-full min-h-[40px] rounded-lg bg-emerald-500/15 border border-emerald-500/50 hover:bg-emerald-500/25 text-emerald-200 text-xs font-bold transition-colors"
              >
                {busy === 'unmute' ? 'Revogando...' : 'Desmutar agora'}
              </button>
            ) : (
              <>
                <input
                  type="text"
                  maxLength={120}
                  value={muteReason}
                  onChange={(e) => setMuteReason(e.target.value)}
                  placeholder="Motivo opcional (ex: spam)"
                  className="w-full min-h-[38px] px-3 rounded-lg bg-[#14141b] border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
                />
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { min: 10, label: '10m' },
                    { min: 60, label: '1h' },
                    { min: 1440, label: '24h' },
                    { min: 0, label: 'Perm.' },
                  ].map((opt) => (
                    <button
                      key={opt.min}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void handleMute(opt.min, opt.label)}
                      className={`min-h-[38px] rounded-lg text-xs font-bold border transition-colors ${
                        opt.min === 0
                          ? 'border-red-500/45 bg-red-500/12 text-red-200 hover:bg-red-500/25'
                          : 'border-amber-400/45 bg-amber-400/12 text-amber-200 hover:bg-amber-400/25'
                      }`}
                    >
                      {busy === `mute-${opt.min}` ? '...' : opt.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Inline Tag Assignment */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5 space-y-2.5">
            <p className="text-xs font-bold text-zinc-200 inline-flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-amber-400" />
              <span>Tags deste usuário</span>
            </p>
            {availableRoles.length === 0 ? (
              <p className="text-[11px] text-zinc-500">
                Nenhuma tag criada ainda. Use o botão “Minha tag” no chat para criar na hora.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {availableRoles.map((role) => {
                    const active = selectedRoleIds.includes(role.id);
                    const color = sanitizeColor(role.color);
                    return (
                      <button
                        key={role.id}
                        type="button"
                        onClick={() => handleToggleRole(role.id)}
                        className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1.5 transition-all ${
                          active
                            ? 'bg-zinc-900 border-amber-400/80 text-white'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-600'
                        }`}
                      >
                        <span
                          style={{ backgroundColor: color }}
                          className="w-2 h-2 rounded-full shrink-0"
                        />
                        <span>{role.displayTag || role.name}</span>
                        {active && <Check className="w-3 h-3 text-amber-400" />}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleSaveRoles()}
                  className="w-full min-h-[38px] rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  {busy === 'roles' ? 'Salvando...' : 'Aplicar tags'}
                </button>
              </>
            )}
          </div>

          {/* Name History & Recent Activity */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-bold text-zinc-200">
              <span className="inline-flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-amber-400" />
                <span>Histórico de nomes</span>
              </span>
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400" />}
            </div>

            {loading ? (
              <p className="text-[11px] text-zinc-500">Consultando registros...</p>
            ) : (historyData?.nameHistory || []).length === 0 ? (
              <p className="text-[11px] text-zinc-500">
                Nenhuma troca de nome registrada para este ID.
              </p>
            ) : (
              <ul className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {(historyData?.nameHistory || []).map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-2 text-[11px] border-b border-zinc-800/60 pb-1 last:border-b-0"
                  >
                    <span className="text-zinc-300 truncate">
                      <span className="text-zinc-500">{entry.previousName || '—'}</span> →{' '}
                      <strong className="text-white">{entry.newName}</strong>
                    </span>
                    <span className="font-mono-tabular text-[10px] text-zinc-500 shrink-0">
                      {formatDatePt(entry.changedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {(historyData?.messages || []).length > 0 && (
              <div className="pt-2 border-t border-zinc-800/70 space-y-1">
                <p className="text-[10px] font-mono-tabular uppercase text-zinc-500">
                  Últimas mensagens ({historyData?.messages.length})
                </p>
                {(historyData?.messages || []).slice(0, 4).map((m) => (
                  <p key={m.id} className="text-[11px] text-zinc-300 truncate">
                    “{m.message}”
                  </p>
                ))}
              </div>
            )}

            {(historyData?.punishments || []).some((p) => p.type === 'ban' && p.active) && (
              <p className="text-[11px] text-red-300 inline-flex items-center gap-1 pt-1">
                <Ban className="w-3 h-3" /> Este usuário possui banimento ativo.
              </p>
            )}
          </div>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
