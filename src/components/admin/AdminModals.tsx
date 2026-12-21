import { Download } from 'lucide-react';
import { createPortal } from 'react-dom';
import type { Group, Participant, YouTubeLookupResult } from '../../types/championship';
import { ParticipantAvatar } from '../ParticipantAvatar';

interface ParticipantEditorModalProps {
  open: boolean;
  editingParticipant: Participant | null;
  setEditingParticipant: React.Dispatch<React.SetStateAction<Participant | null>>;
  groups: Group[];
  participants: Participant[];
  busyAction: string | null;
  slotsPerGroup?: number;
  lookupLoading: boolean;
  lookupError: string | null;
  lookupPreview: YouTubeLookupResult | null;
  onClose: () => void;
  onRunYouTubeLookup: (
    channelUrl: string,
    videoUrl: string,
    silent?: boolean,
  ) => Promise<YouTubeLookupResult | null>;
  onSaveParticipant: (participant: Participant, addNextAfterSave: boolean) => Promise<void>;
}

export function ParticipantEditorModal({
  open,
  editingParticipant,
  setEditingParticipant,
  groups,
  participants,
  busyAction,
  slotsPerGroup = 4,
  lookupLoading,
  lookupError,
  lookupPreview,
  onClose,
  onRunYouTubeLookup,
  onSaveParticipant,
}: ParticipantEditorModalProps) {
  if (!open || !editingParticipant) return null;

  const isDisabledSave =
    Boolean(busyAction) ||
    lookupLoading ||
    (!editingParticipant.name.trim() &&
      !(editingParticipant.channelUrl || '').trim() &&
      !editingParticipant.youtubeUrl.trim());

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[78] bg-black/85 sm:backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
    >
      <form
        data-preserve-dark="true"
        onSubmit={(e) => {
          e.preventDefault();
          void onSaveParticipant(editingParticipant, false);
        }}
        className="w-full max-w-xl border border-zinc-800 bg-[#0b0b0f] text-zinc-100 rounded-2xl p-5 sm:p-6 space-y-5 max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-white">Participante & Canal</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Cole o link ou @ do canal: a foto do canal e o nome são reconhecidos automaticamente ao
              colar ou salvar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-zinc-400 hover:text-white"
          >
            Fechar
          </button>
        </div>

        {/* YouTube Links + Live Channel Avatar Preview */}
        <div className="border border-zinc-800/80 bg-[#08080a] p-4 rounded-sm space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-zinc-400 mb-1">Link ou @ do Canal</label>
              <input
                type="text"
                value={editingParticipant.channelUrl || ''}
                onChange={(e) =>
                  setEditingParticipant({
                    ...editingParticipant,
                    channelUrl: e.target.value,
                  })
                }
                placeholder="https://youtube.com/@canal ou @canal"
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Link do Vídeo da Edição</label>
              <input
                type="text"
                value={editingParticipant.youtubeUrl}
                onChange={(e) =>
                  setEditingParticipant({
                    ...editingParticipant,
                    youtubeUrl: e.target.value,
                  })
                }
                placeholder="https://www.youtube.com/watch?v=..."
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-3 min-w-0">
              <ParticipantAvatar
                name={editingParticipant.name || editingParticipant.channelName || 'Canal'}
                channelName={editingParticipant.channelName || undefined}
                avatarUrl={editingParticipant.avatarUrl}
                channelUrl={editingParticipant.channelUrl}
                youtubeUrl={editingParticipant.youtubeUrl}
                sizeClass="w-11 h-11"
              />
              <div className="min-w-0 text-xs">
                <p className="font-medium text-white truncate">
                  {lookupLoading
                    ? 'Reconhecendo canal no YouTube...'
                    : editingParticipant.channelName ||
                      editingParticipant.name ||
                      'Cole o link acima'}
                </p>
                <p className="text-[11px] text-zinc-400 truncate">
                  {editingParticipant.avatarUrl
                    ? 'Foto de perfil do canal capturada automaticamente'
                    : lookupPreview?.channelName
                      ? 'Canal identificado'
                      : 'Reconhecimento automático ao colar ou salvar'}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={
                lookupLoading ||
                (!editingParticipant.channelUrl && !editingParticipant.youtubeUrl)
              }
              onClick={() =>
                void onRunYouTubeLookup(
                  editingParticipant.channelUrl || '',
                  editingParticipant.youtubeUrl,
                  false,
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 disabled:opacity-40 rounded-sm transition-colors shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{lookupLoading ? 'Buscando...' : 'Atualizar do YouTube'}</span>
            </button>
          </div>

          {lookupError && (
            <p className="text-xs text-red-300 border border-red-900/50 bg-red-950/20 px-3 py-2 rounded-sm">
              {lookupError}
            </p>
          )}
        </div>

        {/* Essential Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block text-zinc-400 mb-1">
              Nome do editor (opcional se colar o link)
            </label>
            <input
              type="text"
              value={editingParticipant.name}
              onChange={(e) =>
                setEditingParticipant({ ...editingParticipant, name: e.target.value })
              }
              placeholder="Preenchido automaticamente pelo canal"
              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">Nome do canal</label>
            <input
              type="text"
              value={editingParticipant.channelName || ''}
              onChange={(e) =>
                setEditingParticipant({ ...editingParticipant, channelName: e.target.value })
              }
              placeholder="Reconhecido automaticamente"
              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block text-zinc-400 mb-1">Grupo *</label>
            <select
              value={editingParticipant.groupId}
              onChange={(e) =>
                setEditingParticipant({ ...editingParticipant, groupId: e.target.value })
              }
              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            >
              {!participants.some((p) => p.id === editingParticipant.id) && (
                <option value="__random__">Aleatório (sortear grupo disponível)</option>
              )}
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">Posição no grupo (1–{Math.max(4, slotsPerGroup)})</label>
            <input
              type="number"
              min={1}
              max={16}
              required
              value={editingParticipant.slotOrder}
              onChange={(e) =>
                setEditingParticipant({
                  ...editingParticipant,
                  slotOrder: Number(e.target.value) || 1,
                })
              }
              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block text-zinc-400 mb-1">Título da edição (opcional)</label>
            <input
              type="text"
              value={editingParticipant.editTitle}
              onChange={(e) =>
                setEditingParticipant({ ...editingParticipant, editTitle: e.target.value })
              }
              placeholder="Automático pelo vídeo se vazio"
              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">Foto do canal (preenchida automática)</label>
            <input
              type="text"
              value={editingParticipant.avatarUrl}
              onChange={(e) =>
                setEditingParticipant({ ...editingParticipant, avatarUrl: e.target.value })
              }
              placeholder="Capturada do canal do YouTube"
              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
          </div>
        </div>

        <div className="text-xs">
          <label className="block text-zinc-400 mb-1">Descrição curta (opcional)</label>
          <textarea
            rows={2}
            value={editingParticipant.description}
            onChange={(e) =>
              setEditingParticipant({ ...editingParticipant, description: e.target.value })
            }
            placeholder="Notas rápidas sobre a edição..."
            className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs text-zinc-300 border border-zinc-800 rounded-sm"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isDisabledSave}
            onClick={() => void onSaveParticipant(editingParticipant, true)}
            className="px-4 py-2 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 disabled:opacity-40 rounded-sm"
          >
            Salvar e Próximo
          </button>
          <button
            type="submit"
            disabled={isDisabledSave}
            className="px-5 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white disabled:opacity-40 text-zinc-950 rounded-sm"
          >
            {busyAction === 'save-participant' ? 'Salvando...' : 'Salvar e Publicar'}
          </button>
        </div>
      </form>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}

interface GroupEditorModalProps {
  open: boolean;
  editingGroup: Group | null;
  setEditingGroup: React.Dispatch<React.SetStateAction<Group | null>>;
  busyAction: string | null;
  onClose: () => void;
  onSaveGroup: (e: React.FormEvent) => Promise<void>;
}

export function GroupEditorModal({
  open,
  editingGroup,
  setEditingGroup,
  busyAction,
  onClose,
  onSaveGroup,
}: GroupEditorModalProps) {
  if (!open || !editingGroup) return null;

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[78] bg-black/85 sm:backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
    >
      <form
        data-preserve-dark="true"
        onSubmit={(e) => void onSaveGroup(e)}
        className="w-full max-w-md border border-zinc-800 bg-[#0b0b0f] text-zinc-100 rounded-2xl p-5 sm:p-6 space-y-4 max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain shadow-2xl"
      >
        <h2 className="font-display text-xl font-semibold text-white">Configurar Grupo</h2>

        <div className="grid grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block text-zinc-400 mb-1">Letra *</label>
            <input
              type="text"
              required
              maxLength={4}
              value={editingGroup.letter}
              onChange={(e) =>
                setEditingGroup({ ...editingGroup, letter: e.target.value.toUpperCase() })
              }
              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
          </div>
          <div>
            <label className="block text-zinc-400 mb-1">Ordem *</label>
            <input
              type="number"
              min={1}
              max={64}
              required
              value={editingGroup.order}
              onChange={(e) =>
                setEditingGroup({ ...editingGroup, order: Number(e.target.value) || 1 })
              }
              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
            />
          </div>
        </div>

        <div className="text-xs">
          <label className="block text-zinc-400 mb-1">Nome de exibição *</label>
          <input
            type="text"
            required
            value={editingGroup.name}
            onChange={(e) => setEditingGroup({ ...editingGroup, name: e.target.value })}
            className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
          />
        </div>

        <div className="text-xs">
          <label className="block text-zinc-400 mb-1">Vagas de classificação no grupo</label>
          <input
            type="number"
            min={1}
            max={16}
            required
            value={editingGroup.qualifiedCount}
            onChange={(e) =>
              setEditingGroup({
                ...editingGroup,
                qualifiedCount: Number(e.target.value) || 2,
              })
            }
            className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
          />
        </div>

        <div className="flex justify-end gap-3 pt-3 border-t border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs text-zinc-300 border border-zinc-800 rounded-sm"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={Boolean(busyAction)}
            className="px-5 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
          >
            Salvar Grupo
          </button>
        </div>
      </form>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
