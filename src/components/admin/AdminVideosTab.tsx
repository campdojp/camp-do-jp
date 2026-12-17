import { Check, ExternalLink, Film, Play, RefreshCw, Save, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { getYouTubeThumbnailUrl, isSafeHttpUrl } from '../../config/constants';
import {
  batchUpdateParticipantVideos,
  ensureChampionshipInitialized,
} from '../../services/championshipService';
import { lookupYouTubeMetadata } from '../../services/youtubeLookupService';
import type { Group, Participant } from '../../types/championship';
import { ParticipantAvatar } from '../ParticipantAvatar';
import { VideoThumbnail } from '../VideoThumbnail';
import { YouTubePlayer } from '../YouTubePlayer';
import type { AdminActionRunner } from './adminUtils';

interface AdminVideosTabProps {
  groups: Group[];
  participants: Participant[];
  isPreviewDemo: boolean;
  busyAction: string | null;
  runAction: AdminActionRunner;
}

interface DraftVideoEntry {
  youtubeUrl: string;
  editTitle: string;
  thumbnailUrl?: string;
}

export function AdminVideosTab({
  groups,
  participants,
  isPreviewDemo,
  busyAction,
  runAction,
}: AdminVideosTabProps) {
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [onlyMissing, setOnlyMissing] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [drafts, setDrafts] = useState<Record<string, DraftVideoEntry>>({});
  const [lookingUpId, setLookingUpId] = useState<string | null>(null);
  const [previewParticipant, setPreviewParticipant] = useState<Participant | null>(null);
  const [lookupFeedback, setLookupFeedback] = useState<string | null>(null);

  const realParticipants = useMemo(
    () => participants.filter((p) => !p.isDemo),
    [participants],
  );

  const pool = realParticipants.length > 0 ? realParticipants : participants;
  const linkedCount = pool.filter((p) => Boolean(p.youtubeUrl?.trim())).length;
  const missingCount = pool.length - linkedCount;

  const filteredList = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return pool
      .filter((p) => {
        if (groupFilter !== 'all' && p.groupId !== groupFilter) return false;
        const currentUrl = drafts[p.id]?.youtubeUrl ?? p.youtubeUrl ?? '';
        if (onlyMissing && currentUrl.trim()) return false;
        if (q) {
          const hay = `${p.name} ${p.channelName || ''} ${p.editTitle || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.groupId.localeCompare(b.groupId) || a.slotOrder - b.slotOrder);
  }, [pool, groupFilter, onlyMissing, searchTerm, drafts]);

  const dirtyIds = useMemo(() => {
    return Object.keys(drafts).filter((id) => {
      const orig = participants.find((p) => p.id === id);
      if (!orig) return false;
      const d = drafts[id];
      return (
        d.youtubeUrl.trim() !== (orig.youtubeUrl || '').trim() ||
        d.editTitle.trim() !== (orig.editTitle || '').trim() ||
        (d.thumbnailUrl || '').trim() !== (orig.thumbnailUrl || '').trim()
      );
    });
  }, [drafts, participants]);

  const getDraft = (p: Participant): DraftVideoEntry => {
    return (
      drafts[p.id] || {
        youtubeUrl: p.youtubeUrl || '',
        editTitle: p.editTitle || '',
        thumbnailUrl: p.thumbnailUrl || '',
      }
    );
  };

  const setField = (p: Participant, patch: Partial<DraftVideoEntry>) => {
    const base = getDraft(p);
    setDrafts((prev) => ({
      ...prev,
      [p.id]: {
        ...base,
        ...patch,
      },
    }));
  };

  const handleAutoFetchVideoMeta = async (p: Participant) => {
    const current = getDraft(p);
    const url = current.youtubeUrl.trim();
    if (!url) return;
    setLookingUpId(p.id);
    setLookupFeedback(null);
    try {
      const res = await lookupYouTubeMetadata({
        videoUrl: url,
        channelUrl: p.channelUrl || '',
      });
      const derivedThumb = res.thumbnailUrl || getYouTubeThumbnailUrl(url) || '';
      setField(p, {
        youtubeUrl: url,
        editTitle: res.videoTitle || current.editTitle || `Edição — ${p.name}`,
        thumbnailUrl: derivedThumb,
      });
    } catch (err) {
      setLookupFeedback(
        err instanceof Error
          ? err.message
          : 'Não foi possível puxar o título do vídeo automaticamente (a miniatura padrão foi aplicada).',
      );
      const fallbackThumb = getYouTubeThumbnailUrl(url) || '';
      if (fallbackThumb) {
        setField(p, { thumbnailUrl: fallbackThumb });
      }
    } finally {
      setLookingUpId(null);
    }
  };

  const handleSaveSingle = async (p: Participant) => {
    const d = getDraft(p);
    await runAction(
      `save-video-${p.id}`,
      async () => {
        if (isPreviewDemo) await ensureChampionshipInitialized(false);
        await batchUpdateParticipantVideos(
          [
            {
              id: p.id,
              youtubeUrl: d.youtubeUrl,
              editTitle: d.editTitle,
              thumbnailUrl: d.thumbnailUrl,
            },
          ],
          participants,
        );
        setDrafts((prev) => {
          const next = { ...prev };
          delete next[p.id];
          return next;
        });
      },
      `Vídeo de "${p.name}" salvo e exibido ao vivo no site!`,
    );
  };

  const handleSaveAllDirty = async () => {
    if (dirtyIds.length === 0) return;
    const updates = dirtyIds.map((id) => {
      const d = drafts[id];
      return {
        id,
        youtubeUrl: d.youtubeUrl,
        editTitle: d.editTitle,
        thumbnailUrl: d.thumbnailUrl,
      };
    });
    await runAction(
      'save-videos-batch',
      async () => {
        if (isPreviewDemo) await ensureChampionshipInitialized(false);
        await batchUpdateParticipantVideos(updates, participants);
        setDrafts({});
      },
      `${updates.length} vídeo(s) salvo(s) com sucesso e publicados no site!`,
    );
  };

  return (
    <div className="space-y-6">
      <div className="studio-panel p-6 rounded-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <Film className="w-4 h-4" />
              <span>Central de Edições · Links Oficiais do Campeonato</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              Vídeos dos Participantes
            </h2>
            <p className="text-xs text-zinc-400 max-w-2xl">
              Cole aqui o link do YouTube e o título da edit de cada competidor. Todos os vídeos
              salvos ficam visíveis na Página Inicial, nos Grupos e na página do Participante antes
              e durante a votação.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="px-3 py-2 border border-zinc-800 bg-[#0b0b0e] rounded-sm text-xs font-mono-tabular">
              <span className="text-emerald-300 font-semibold">{linkedCount}</span>
              <span className="text-zinc-500"> / {pool.length} com vídeo</span>
              {missingCount > 0 && (
                <span className="text-amber-300 ml-2">({missingCount} faltando)</span>
              )}
            </div>

            {dirtyIds.length > 0 && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleSaveAllDirty()}
                className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {busyAction === 'save-videos-batch'
                    ? 'Salvando...'
                    : `Salvar Alterações (${dirtyIds.length})`}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Filters Row */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setGroupFilter('all')}
              className={`min-h-[38px] px-3 py-1.5 rounded-sm border whitespace-nowrap ${
                groupFilter === 'all'
                  ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                  : 'bg-[#121216] border-zinc-800 text-zinc-400 hover:text-white'
              }`}
            >
              Todos
            </button>
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGroupFilter(g.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-sm border whitespace-nowrap ${
                  groupFilter === g.id
                    ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                    : 'bg-[#121216] border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                Grupo {g.letter}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyMissing}
                onChange={(e) => setOnlyMissing(e.target.checked)}
                className="accent-amber-400 w-3.5 h-3.5"
              />
              <span>Só sem vídeo</span>
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar editor..."
                className="pl-8 pr-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white w-44"
              />
            </div>
          </div>
        </div>

        {lookupFeedback && (
          <p className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 px-3 py-2 rounded-sm">
            {lookupFeedback}
          </p>
        )}

        {/* Participant Video Cards */}
        {filteredList.length > 0 ? (
          <div className="space-y-3">
            {filteredList.map((p) => {
              const d = getDraft(p);
              const group = groups.find((g) => g.id === p.groupId);
              const isDirty =
                d.youtubeUrl.trim() !== (p.youtubeUrl || '').trim() ||
                d.editTitle.trim() !== (p.editTitle || '').trim() ||
                (d.thumbnailUrl || '').trim() !== (p.thumbnailUrl || '').trim();
              const cleanPreviewThumb =
                (d.thumbnailUrl && isSafeHttpUrl(d.thumbnailUrl) ? d.thumbnailUrl : '') ||
                getYouTubeThumbnailUrl(d.youtubeUrl) ||
                '';

              return (
                <div
                  key={p.id}
                  className={`border rounded-sm p-4 transition-colors ${
                    isDirty
                      ? 'border-amber-400/60 bg-[#14130f]'
                      : d.youtubeUrl.trim()
                        ? 'border-zinc-800/80 bg-[#0d0d11]'
                        : 'border-zinc-800/60 bg-[#09090c]'
                  }`}
                >
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                    {/* Participant + 16:9 Thumbnail */}
                    <div className="lg:col-span-4 flex items-center gap-3.5 min-w-0">
                      <button
                        type="button"
                        disabled={!d.youtubeUrl.trim()}
                        onClick={() =>
                          setPreviewParticipant({
                            ...p,
                            youtubeUrl: d.youtubeUrl,
                            editTitle: d.editTitle || p.editTitle,
                            thumbnailUrl: cleanPreviewThumb,
                          })
                        }
                        className="relative w-28 aspect-video rounded-sm overflow-hidden border border-zinc-800 bg-black shrink-0 group disabled:opacity-60"
                        title={
                          d.youtubeUrl.trim()
                            ? 'Assistir vídeo da edit no player'
                            : 'Adicione um link de vídeo ao lado'
                        }
                      >
                        <VideoThumbnail
                          participant={{
                            ...p,
                            youtubeUrl: d.youtubeUrl,
                            editTitle: d.editTitle || p.name,
                            thumbnailUrl: cleanPreviewThumb,
                          }}
                          compact
                        />
                        {d.youtubeUrl.trim() && (
                          <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <Play className="w-5 h-5 text-white fill-white" />
                          </span>
                        )}
                      </button>

                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 text-[11px] font-mono-tabular text-amber-400">
                          <span>{group ? `Grupo ${group.letter}` : p.groupId}</span>
                          <span className="text-zinc-600">·</span>
                          <span>#{p.slotOrder}</span>
                          {d.youtubeUrl.trim() ? (
                            <span className="text-emerald-300">· Com vídeo</span>
                          ) : (
                            <span className="text-zinc-500">· Pendente</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 min-w-0">
                          <ParticipantAvatar
                            name={p.name}
                            channelName={p.channelName}
                            avatarUrl={p.avatarUrl}
                            channelUrl={p.channelUrl}
                            sizeClass="w-6 h-6"
                          />
                          <p className="font-display text-sm font-bold text-white truncate">
                            {p.name}
                          </p>
                        </div>
                        {p.channelUrl && isSafeHttpUrl(p.channelUrl) && (
                          <a
                            href={p.channelUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white truncate max-w-[200px]"
                          >
                            <span className="truncate">{p.channelName || p.channelUrl}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Video URL & Edit Title Inputs */}
                    <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-zinc-400 mb-1">
                          Link do Vídeo no YouTube
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="url"
                            value={d.youtubeUrl}
                            onChange={(e) => setField(p, { youtubeUrl: e.target.value })}
                            placeholder="https://www.youtube.com/watch?v=..."
                            className="flex-1 min-w-0 px-3 py-2 bg-[#141419] border border-zinc-800 focus:border-amber-400/60 rounded-sm text-white"
                          />
                          <button
                            type="button"
                            disabled={!d.youtubeUrl.trim() || lookingUpId === p.id}
                            onClick={() => void handleAutoFetchVideoMeta(p)}
                            title="Puxar título e capa do YouTube"
                            className="px-2.5 py-2 border border-zinc-700 hover:border-amber-400/60 bg-[#17171d] text-zinc-200 rounded-sm disabled:opacity-40 shrink-0"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${lookingUpId === p.id ? 'animate-spin text-amber-400' : ''}`}
                            />
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-zinc-400 mb-1">Título da Edit</label>
                        <input
                          type="text"
                          maxLength={140}
                          value={d.editTitle}
                          onChange={(e) => setField(p, { editTitle: e.target.value })}
                          placeholder={`Edição — ${p.name}`}
                          className="w-full px-3 py-2 bg-[#141419] border border-zinc-800 focus:border-amber-400/60 rounded-sm text-white"
                        />
                      </div>
                    </div>

                    {/* Save Button */}
                    <div className="lg:col-span-2 flex items-center justify-end gap-2">
                      {d.youtubeUrl.trim() && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewParticipant({
                              ...p,
                              youtubeUrl: d.youtubeUrl,
                              editTitle: d.editTitle || p.editTitle,
                              thumbnailUrl: cleanPreviewThumb,
                            })
                          }
                          className="min-h-[40px] px-3 py-2 text-xs text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm whitespace-nowrap"
                        >
                          Assistir
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={Boolean(busyAction) || !isDirty}
                        onClick={() => void handleSaveSingle(p)}
                        className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap ${
                          isDirty
                            ? 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
                            : 'bg-[#16161b] border border-zinc-800 text-zinc-500'
                        }`}
                      >
                        {isDirty ? (
                          <>
                            <Save className="w-3.5 h-3.5" />
                            <span>Salvar Vídeo</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Salvo</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="border border-dashed border-zinc-800 bg-[#08080a] p-8 rounded-sm text-center text-xs text-zinc-500">
            Nenhum participante encontrado para o filtro selecionado.
          </div>
        )}
      </div>

      {/* Inline Video Player Preview Modal */}
      {previewParticipant && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-3xl border border-zinc-800 bg-[#0b0b0e] rounded-sm overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-mono-tabular text-amber-400 uppercase">
                  Prévia Oficial · {previewParticipant.name}
                </p>
                <p className="font-display text-sm font-bold text-white truncate">
                  {previewParticipant.editTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewParticipant(null)}
                aria-label="Fechar prévia do vídeo"
                className="p-2 text-zinc-400 hover:text-white rounded-sm"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4">
              <YouTubePlayer
                youtubeUrl={previewParticipant.youtubeUrl}
                title={previewParticipant.editTitle || previewParticipant.name}
                participantName={previewParticipant.name}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
