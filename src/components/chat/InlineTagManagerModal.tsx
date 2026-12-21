import { Check, Plus, Sparkles, Tag, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { adminAction } from '../../services/adminApiClient';
import { refreshCommunityFeedNow } from '../../services/communityService';
import type { ChatRole, ChatRoleBadge } from '../../types/championship';

interface InlineTagManagerModalProps {
  open: boolean;
  myUuid: string;
  myCurrentRoles: ChatRoleBadge[];
  availableRoles: ChatRole[];
  onClose: () => void;
  onRolesUpdated: () => Promise<void>;
}

const COLOR_PRESETS = ['#facc15', '#34d399', '#38bdf8', '#fb7185', '#c084fc', '#fb923c', '#f4f4f5'];

export function InlineTagManagerModal({
  open,
  myUuid,
  myCurrentRoles,
  availableRoles,
  onClose,
  onRolesUpdated,
}: InlineTagManagerModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [newName, setNewName] = useState('');
  const [newDisplayTag, setNewDisplayTag] = useState('');
  const [newColor, setNewColor] = useState('#facc15');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const myRolesRef = useRef(myCurrentRoles);
  myRolesRef.current = myCurrentRoles;

  useEffect(() => {
    if (!open) return;
    setSelectedIds(myRolesRef.current.map((r) => r.id));
    setError(null);
    setNotice(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const toggleMyRole = (roleId: string) => {
    setSelectedIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId],
    );
  };

  const handleSaveMyTags = async () => {
    if (!myUuid) {
      setError('Envie uma mensagem primeiro ou aguarde o ID do chat sincronizar.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await adminAction('assign-user-roles', { userUuid: myUuid, roleIds: selectedIds });
      await Promise.allSettled([refreshCommunityFeedNow(), onRolesUpdated()]);
      setNotice('Suas tags foram atualizadas!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar suas tags.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAndEquip = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    const cleanTag = newDisplayTag.trim() || cleanName;
    if (!cleanName || !cleanTag) {
      setError('Digite o nome ou texto da tag.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await adminAction<{ ok: boolean; id: string }>('save-chat-role', {
        role: {
          name: cleanName.slice(0, 40),
          displayTag: cleanTag.slice(0, 24),
          color: newColor,
          priority: 50,
          permissions: { canBypassSlowMode: true, canSendWhenLocked: true },
        },
      });
      if (myUuid && created.id) {
        const nextIds = Array.from(new Set([...selectedIds, created.id]));
        setSelectedIds(nextIds);
        await adminAction('assign-user-roles', { userUuid: myUuid, roleIds: nextIds });
      }
      setNewName('');
      setNewDisplayTag('');
      await Promise.allSettled([onRolesUpdated(), refreshCommunityFeedNow()]);
      setNotice(`Tag "${cleanTag}" criada e ativada em você!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar tag.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gerenciar minha tag no chat"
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
          <div className="flex items-center gap-2 min-w-0">
            <Tag className="w-4 h-4 text-amber-400 shrink-0" />
            <h3 className="font-display text-sm font-bold text-white truncate">
              Minha Tag &amp; Criar Nova
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar gerenciador de tags"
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

          {/* Active Tags Switcher */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5 space-y-2.5">
            <p className="text-xs font-bold text-zinc-200">Escolher minhas tags visíveis</p>
            {availableRoles.length === 0 ? (
              <p className="text-[11px] text-zinc-500">Crie sua primeira tag abaixo!</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {availableRoles.map((role) => {
                  const active = selectedIds.includes(role.id);
                  return (
                    <button
                      key={role.id}
                      type="button"
                      onClick={() => toggleMyRole(role.id)}
                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1.5 transition-all ${
                        active
                          ? 'bg-zinc-900 border-amber-400 text-white'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-600'
                      }`}
                    >
                      <span
                        style={{ backgroundColor: role.color || '#facc15' }}
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                      />
                      <span>{role.displayTag || role.name}</span>
                      {active && <Check className="w-3 h-3 text-amber-400" />}
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveMyTags()}
              className="w-full min-h-[38px] rounded-lg border border-amber-400/55 bg-amber-400/12 hover:bg-amber-400/20 text-amber-200 text-xs font-bold transition-colors disabled:opacity-50"
            >
              {busy ? 'Salvando...' : 'Salvar minhas tags'}
            </button>
          </div>

          {/* Create Brand New Tag Immediately */}
          <form
            onSubmit={(e) => void handleCreateAndEquip(e)}
            className="rounded-xl border border-amber-400/30 bg-amber-400/[0.04] p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between text-xs font-bold text-amber-200">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Criar nova tag na hora</span>
              </span>
              {newDisplayTag.trim() && (
                <span style={{ color: newColor }} className="font-mono-tabular text-[11px]">
                  · {newDisplayTag.trim()}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                maxLength={40}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nome (ex: Dono da Live)"
                className="min-h-[40px] px-3 rounded-lg bg-[#14141b] border border-zinc-700 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
              />
              <input
                type="text"
                maxLength={24}
                value={newDisplayTag}
                onChange={(e) => setNewDisplayTag(e.target.value)}
                placeholder="Tag exibida (ex: LIVE)"
                className="min-h-[40px] px-3 rounded-lg bg-[#14141b] border border-zinc-700 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-400">Cor:</span>
              <div className="flex items-center gap-1.5">
                {COLOR_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setNewColor(hex)}
                    aria-label={`Selecionar cor ${hex}`}
                    style={{ backgroundColor: hex }}
                    className={`w-6 h-6 rounded-full transition-transform ${
                      newColor === hex
                        ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#0c0c11]'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || (!newName.trim() && !newDisplayTag.trim())}
              className="w-full min-h-[42px] rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{busy ? 'Criando...' : 'Criar e equipar em mim'}</span>
            </button>
          </form>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
