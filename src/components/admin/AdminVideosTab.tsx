import {
  AlertTriangle,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_STAGE_VIDEO_RULES,
  getYouTubeThumbnailUrl,
  isSafeHttpUrl,
  resolveParticipantVideoForStage,
} from '../../config/constants';
import {
  batchUpdateParticipantVideos,
  ensureChampionshipInitialized,
  saveChampionshipConfig,
} from '../../services/championshipService';
import { lookupYouTubeMetadata } from '../../services/youtubeLookupService';
import type {
  ChampionshipConfig,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  StageVideoOverride,
} from '../../types/championship';
import { getKnockoutStageLabel } from '../../utils/votingRules';
import { ParticipantAvatar } from '../ParticipantAvatar';
import { VideoThumbnail } from '../VideoThumbnail';
import { YouTubePlayer } from '../YouTubePlayer';
import type { AdminActionRunner } from './adminUtils';

interface AdminVideosTabProps {
  groups: Group[];
  participants: Participant[];
  matchups?: Matchup[];
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  requestedStage?: VideoStageScope | null;
  isPreviewDemo: boolean;
  busyAction: string | null;
  runAction: AdminActionRunner;
}

type VideoStageScope = 'groups' | KnockoutStage;

interface DraftVideoEntry {
  youtubeUrl: string;
  editTitle: string;
  thumbnailUrl?: string;
}

export function AdminVideosTab({
  groups,
  participants,
  matchups = [],
  configDraft,
  setConfigDraft,
  requestedStage,
  isPreviewDemo,
  busyAction,
  runAction,
}: AdminVideosTabProps) {
  const [selectedStage, setSelectedStage] = useState<VideoStageScope>(() =>
    requestedStage ||
    (configDraft.knockoutUnlocked || configDraft.votingFocusScope === 'round_of_16'
      ? 'round_of_16'
      : 'groups'),
  );
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [onlyMissing, setOnlyMissing] = useState<boolean>(false);
  const [onlyStageCompetitors, setOnlyStageCompetitors] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [drafts, setDrafts] = useState<Record<string, DraftVideoEntry>>({});
  const [stageDrafts, setStageDrafts] = useState<
    Partial<Record<KnockoutStage, Record<string, DraftVideoEntry>>>
  >({});
  const [lookingUpId, setLookingUpId] = useState<string | null>(null);
  const [previewParticipant, setPreviewParticipant] = useState<Participant | null>(null);
  const [previewStageLabel, setPreviewStageLabel] = useState<string>('Fase de Grupos');
  const [lookupFeedback, setLookupFeedback] = useState<string | null>(null);

  const stageRules = useMemo(
    () => ({
      ...DEFAULT_STAGE_VIDEO_RULES,
      ...(configDraft.stageVideoRules || {}),
    }),
    [configDraft.stageVideoRules],
  );

  const stageVideoMap = useMemo(
    () => configDraft.participantStageVideos || {},
    [configDraft.participantStageVideos],
  );

  const availableStages = useMemo<Array<{ id: VideoStageScope; label: string; short: string }>>(() => {
    const stages: Array<{ id: VideoStageScope; label: string; short: string }> = [
      { id: 'groups', label: 'Fase de Grupos (Base)', short: 'Grupos' },
    ];
    if (configDraft.tournamentFormat === '64_8x8') {
      stages.push({ id: 'round_of_32', label: '16-avos de Final', short: '16-avos' });
    }
    stages.push(
      { id: 'round_of_16', label: 'Oitavas de Final', short: 'Oitavas' },
      { id: 'quarterfinals', label: 'Quartas de Final', short: 'Quartas' },
      { id: 'semifinals', label: 'Semifinais', short: 'Semis' },
      { id: 'final', label: 'Grande Final', short: 'Final' },
    );
    return stages;
  }, [configDraft.tournamentFormat]);

  const stageCompetitorIds = useMemo(() => {
    if (selectedStage === 'groups') return new Set<string>();
    const ids = new Set<string>();
    for (const m of matchups) {
      if (m.stage === selectedStage) {
        if (m.participantAId) ids.add(m.participantAId);
        if (m.participantBId) ids.add(m.participantBId);
      }
    }
    return ids;
  }, [matchups, selectedStage]);

  useEffect(() => {
    if (requestedStage) {
      setSelectedStage(requestedStage);
    }
  }, [requestedStage]);

  // If no competitors are populated yet for the selected knockout stage, show all editors by default
  useEffect(() => {
    if (selectedStage !== 'groups') {
      setOnlyStageCompetitors(stageCompetitorIds.size > 0);
    }
  }, [selectedStage, stageCompetitorIds.size]);

  const realParticipants = useMemo(
    () => participants.filter((p) => !p.isDemo),
    [participants],
  );
  const pool = realParticipants.length > 0 ? realParticipants : participants;

  const isGroupStage = selectedStage === 'groups';

  const countStageOverrides = (st: KnockoutStage): number => {
    let total = 0;
    for (const p of pool) {
      const ov = stageVideoMap[p.id]?.[st];
      if (ov?.mode !== 'keep' && ov?.youtubeUrl?.trim()) total += 1;
    }
    return total;
  };

  const countStageKept = (st: KnockoutStage): number => {
    let total = 0;
    for (const p of pool) {
      if (stageVideoMap[p.id]?.[st]?.mode === 'keep') total += 1;
    }
    return total;
  };

  const activeStagePool = useMemo(() => {
    if (isGroupStage || !onlyStageCompetitors || stageCompetitorIds.size === 0) return pool;
    return pool.filter((p) => stageCompetitorIds.has(p.id));
  }, [isGroupStage, onlyStageCompetitors, stageCompetitorIds, pool]);

  const stageSummary = useMemo(() => {
    if (isGroupStage) {
      const linked = pool.filter((p) => Boolean(p.youtubeUrl?.trim())).length;
      return { swapped: linked, kept: 0, pending: pool.length - linked };
    }
    let swapped = 0;
    let kept = 0;
    for (const p of activeStagePool) {
      const ov = stageVideoMap[p.id]?.[selectedStage];
      if (ov?.mode === 'keep') {
        kept += 1;
      } else if (ov?.youtubeUrl?.trim()) {
        swapped += 1;
      }
    }
    return { swapped, kept, pending: Math.max(0, activeStagePool.length - swapped - kept) };
  }, [isGroupStage, pool, activeStagePool, stageVideoMap, selectedStage]);

  const linkedCount = useMemo(() => {
    if (isGroupStage) {
      return pool.filter((p) => Boolean(p.youtubeUrl?.trim())).length;
    }
    return countStageOverrides(selectedStage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, isGroupStage, selectedStage, stageVideoMap]);

  const missingCount = pool.length - linkedCount;

  const filteredList = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return pool
      .filter((p) => {
        if (!isGroupStage && onlyStageCompetitors && stageCompetitorIds.size > 0) {
          if (!stageCompetitorIds.has(p.id)) return false;
        }
        if (groupFilter !== 'all' && p.groupId !== groupFilter) return false;

        if (isGroupStage) {
          const currentUrl = drafts[p.id]?.youtubeUrl ?? p.youtubeUrl ?? '';
          if (onlyMissing && currentUrl.trim()) return false;
        } else {
          const exactOverride = stageVideoMap[p.id]?.[selectedStage];
          const currentStageUrl = stageDrafts[selectedStage]?.[p.id]?.youtubeUrl ?? exactOverride?.youtubeUrl ?? '';
          const hasDecision = exactOverride?.mode === 'keep' || Boolean(currentStageUrl.trim());
          if (onlyMissing && hasDecision) return false;
        }

        if (q) {
          const hay = `${p.name} ${p.channelName || ''} ${p.editTitle || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.groupId.localeCompare(b.groupId) || a.slotOrder - b.slotOrder);
  }, [
    pool,
    isGroupStage,
    onlyStageCompetitors,
    stageCompetitorIds,
    groupFilter,
    onlyMissing,
    searchTerm,
    drafts,
    stageDrafts,
    stageVideoMap,
    selectedStage,
  ]);

  const getBaseDraft = (p: Participant): DraftVideoEntry =>
    drafts[p.id] || {
      youtubeUrl: p.youtubeUrl || '',
      editTitle: p.editTitle || '',
      thumbnailUrl: p.thumbnailUrl || '',
    };

  const getStageDraft = (p: Participant, st: KnockoutStage): DraftVideoEntry => {
    const inMem = stageDrafts[st]?.[p.id];
    if (inMem) return inMem;
    const saved = stageVideoMap[p.id]?.[st];
    return {
      youtubeUrl: saved?.youtubeUrl || '',
      editTitle: saved?.editTitle || '',
      thumbnailUrl: saved?.thumbnailUrl || '',
    };
  };

  const setActiveField = (p: Participant, patch: Partial<DraftVideoEntry>) => {
    if (isGroupStage) {
      const base = getBaseDraft(p);
      setDrafts((prev) => ({
        ...prev,
        [p.id]: { ...base, ...patch },
      }));
      return;
    }
    const base = getStageDraft(p, selectedStage);
    setStageDrafts((prev) => ({
      ...prev,
      [selectedStage]: {
        ...(prev[selectedStage] || {}),
        [p.id]: { ...base, ...patch },
      },
    }));
  };

  const dirtyGroupIds = useMemo(() => {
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

  const dirtyStageIds = useMemo(() => {
    if (isGroupStage) return [];
    const currentMap = stageDrafts[selectedStage] || {};
    return Object.keys(currentMap).filter((id) => {
      const saved = stageVideoMap[id]?.[selectedStage];
      const d = currentMap[id];
      return (
        d.youtubeUrl.trim() !== (saved?.youtubeUrl || '').trim() ||
        d.editTitle.trim() !== (saved?.editTitle || '').trim() ||
        (d.thumbnailUrl || '').trim() !== (saved?.thumbnailUrl || '').trim()
      );
    });
  }, [isGroupStage, selectedStage, stageDrafts, stageVideoMap]);

  const handleToggleHomeShowcase = async () => {
    const currentlyHidden = configDraft.hideHomeVideosShowcase !== false;
    const nextConfig: ChampionshipConfig = {
      ...configDraft,
      hideHomeVideosShowcase: !currentlyHidden,
    };
    setConfigDraft(nextConfig);
    await runAction(
      'toggle-home-videos-showcase',
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false, nextConfig);
        } else {
          await saveChampionshipConfig(nextConfig);
        }
      },
      !currentlyHidden
        ? 'Vitrine de vídeos ocultada na Página Inicial (evita favorecer o Grupo A).'
        : 'Vitrine de vídeos liberada na Página Inicial com ordem justa entre grupos.',
    );
  };

  const handleAutoFetchVideoMeta = async (p: Participant) => {
    const current = isGroupStage ? getBaseDraft(p) : getStageDraft(p, selectedStage);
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
      const stageSuffix = isGroupStage ? '' : ` · ${getKnockoutStageLabel(selectedStage)}`;
      setActiveField(p, {
        youtubeUrl: url,
        editTitle: res.videoTitle || current.editTitle || `Edição${stageSuffix} — ${p.name}`,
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
        setActiveField(p, { thumbnailUrl: fallbackThumb });
      }
    } finally {
      setLookingUpId(null);
    }
  };

  const persistStageOverridesPatch = async (
    nextParticipantStageVideos: NonNullable<ChampionshipConfig['participantStageVideos']>,
    actionId: string,
    successMessage: string,
    clearIds?: string[],
  ) => {
    const nextConfig: ChampionshipConfig = {
      ...configDraft,
      participantStageVideos: nextParticipantStageVideos,
    };
    setConfigDraft(nextConfig);
    await runAction(
      actionId,
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false, nextConfig);
        } else {
          await saveChampionshipConfig(nextConfig);
        }
        if (!isGroupStage && clearIds && clearIds.length > 0) {
          setStageDrafts((prev) => {
            const stMap = { ...(prev[selectedStage] || {}) };
            for (const cid of clearIds) {
              delete stMap[cid];
            }
            return { ...prev, [selectedStage]: stMap };
          });
        }
      },
      successMessage,
    );
  };

  const handleSaveSingle = async (p: Participant) => {
    if (isGroupStage) {
      const d = getBaseDraft(p);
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
        `Vídeo base (Fase de Grupos) de "${p.name}" salvo com sucesso!`,
      );
      return;
    }

    const d = getStageDraft(p, selectedStage);
    const nextMap = { ...stageVideoMap };
    const existingForPlayer = { ...(nextMap[p.id] || {}) };
    const trimmedUrl = d.youtubeUrl.trim();
    if (!trimmedUrl) {
      delete existingForPlayer[selectedStage];
    } else {
      const override: StageVideoOverride = {
        mode: 'swap',
        youtubeUrl: trimmedUrl,
        editTitle: d.editTitle.trim(),
        thumbnailUrl: (d.thumbnailUrl || '').trim() || getYouTubeThumbnailUrl(trimmedUrl) || '',
        updatedAtIso: new Date().toISOString(),
      };
      existingForPlayer[selectedStage] = override;
    }

    if (Object.keys(existingForPlayer).length === 0) {
      delete nextMap[p.id];
    } else {
      nextMap[p.id] = existingForPlayer;
    }

    await persistStageOverridesPatch(
      nextMap,
      `save-stage-video-${selectedStage}-${p.id}`,
      trimmedUrl
        ? `Edit de ${getKnockoutStageLabel(selectedStage)} para "${p.name}" salva!`
        : `Troca de ${getKnockoutStageLabel(selectedStage)} removida — "${p.name}" voltou para a edit herdada.`,
      [p.id],
    );
  };

  const handleMarkKeepBase = async (p: Participant) => {
    if (isGroupStage) return;
    const nextMap = { ...stageVideoMap };
    const existingForPlayer = { ...(nextMap[p.id] || {}) };
    existingForPlayer[selectedStage] = {
      mode: 'keep',
      youtubeUrl: '',
      editTitle: '',
      thumbnailUrl: '',
      updatedAtIso: new Date().toISOString(),
    };
    nextMap[p.id] = existingForPlayer;

    await persistStageOverridesPatch(
      nextMap,
      `keep-stage-video-${selectedStage}-${p.id}`,
      `"${p.name}" marcado para MANTER a edit base em ${getKnockoutStageLabel(selectedStage)}.`,
      [p.id],
    );
  };

  const handleClearStageOverride = async (p: Participant) => {
    if (isGroupStage) return;
    const nextMap = { ...stageVideoMap };
    const existingForPlayer = { ...(nextMap[p.id] || {}) };
    delete existingForPlayer[selectedStage];
    if (Object.keys(existingForPlayer).length === 0) {
      delete nextMap[p.id];
    } else {
      nextMap[p.id] = existingForPlayer;
    }

    await persistStageOverridesPatch(
      nextMap,
      `clear-stage-video-${selectedStage}-${p.id}`,
      `"${p.name}" voltou a usar a edit herdada em ${getKnockoutStageLabel(selectedStage)}.`,
      [p.id],
    );
  };

  const handleSaveAllDirty = async () => {
    if (isGroupStage) {
      if (dirtyGroupIds.length === 0) return;
      const updates = dirtyGroupIds.map((id) => {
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
        `${updates.length} vídeo(s) da Fase de Grupos salvos com sucesso!`,
      );
      return;
    }

    if (dirtyStageIds.length === 0) return;
    const currentMap = stageDrafts[selectedStage] || {};
    const nextMap = { ...stageVideoMap };
    for (const id of dirtyStageIds) {
      const d = currentMap[id];
      const existingForPlayer = { ...(nextMap[id] || {}) };
      const trimmedUrl = d.youtubeUrl.trim();
      if (!trimmedUrl) {
        delete existingForPlayer[selectedStage];
      } else {
        existingForPlayer[selectedStage] = {
          mode: 'swap',
          youtubeUrl: trimmedUrl,
          editTitle: d.editTitle.trim(),
          thumbnailUrl: (d.thumbnailUrl || '').trim() || getYouTubeThumbnailUrl(trimmedUrl) || '',
          updatedAtIso: new Date().toISOString(),
        };
      }
      if (Object.keys(existingForPlayer).length === 0) {
        delete nextMap[id];
      } else {
        nextMap[id] = existingForPlayer;
      }
    }

    await persistStageOverridesPatch(
      nextMap,
      `save-stage-videos-batch-${selectedStage}`,
      `${dirtyStageIds.length} troca(s) de edit em ${getKnockoutStageLabel(selectedStage)} publicadas no site!`,
      dirtyStageIds,
    );
  };

  const isHomeShowcaseHidden = configDraft.hideHomeVideosShowcase !== false;
  const activeDirtyCount = isGroupStage ? dirtyGroupIds.length : dirtyStageIds.length;

  return (
    <div className="space-y-6">
      {/* Home Showcase Impartiality Quick Banner */}
      <div
        className={`border rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
          isHomeShowcaseHidden
            ? 'border-emerald-500/35 bg-emerald-500/5'
            : 'border-amber-500/40 bg-amber-500/10'
        }`}
      >
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            {isHomeShowcaseHidden ? (
              <EyeOff className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Eye className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span>
              {isHomeShowcaseHidden
                ? 'Vitrine "Edits dos Participantes" oculta na Home (Imparcial)'
                : 'Vitrine "Edits dos Participantes" visível na Home'}
            </span>
          </div>
          <p className="text-[11px] text-zinc-400 leading-relaxed max-w-3xl">
            {isHomeShowcaseHidden
              ? 'Os vídeos não aparecem em grade na Página Inicial para não favorecer o Grupo A. O público assiste normalmente em /grupos, no Foco de Votação, em /chaveamento e no perfil do editor.'
              : 'Quando visível, os vídeos são intercalados entre todos os grupos (A–H) para não privilegiar apenas o primeiro grupo.'}
          </p>
        </div>

        <button
          type="button"
          disabled={Boolean(busyAction)}
          onClick={() => void handleToggleHomeShowcase()}
          className={`min-h-[40px] px-4 py-2 text-xs font-semibold rounded-sm border transition-colors shrink-0 whitespace-nowrap ${
            isHomeShowcaseHidden
              ? 'border-zinc-700 bg-[#121216] hover:border-amber-400/60 text-zinc-200'
              : 'border-emerald-500/50 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200'
          }`}
        >
          {isHomeShowcaseHidden ? 'Reexibir na Home (Ordem Justa)' : 'Ocultar Vitrine na Home'}
        </button>
      </div>

      <div className="studio-panel p-5 sm:p-6 rounded-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <Film className="w-4 h-4" />
              <span>Central de Edições por Fase · Grupos, Oitavas & Grande Final</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              {isGroupStage
                ? 'Vídeos Base (Fase de Grupos)'
                : `Troca de Edits · ${getKnockoutStageLabel(selectedStage)}`}
            </h2>
            <p className="text-xs text-zinc-400 max-w-2xl">
              {isGroupStage
                ? 'Configure a edit principal usada na Fase de Grupos. Se um editor não trocar de vídeo no mata-mata, esta edit continua valendo como base.'
                : 'Cadastre aqui a nova edit de cada classificado para esta fase. Quando a herança está ativa, uma edit colocada nas Oitavas segue para Quartas e Semis até ser substituída na Final.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="px-3 py-2 border border-zinc-800 bg-[#0b0b0e] rounded-sm text-xs font-mono-tabular flex flex-wrap items-center gap-x-2 gap-y-1">
              {isGroupStage ? (
                <>
                  <span className="text-emerald-300 font-semibold">{linkedCount}</span>
                  <span className="text-zinc-400">/ {pool.length} com vídeo</span>
                  {missingCount > 0 && (
                    <span className="text-amber-300">· {missingCount} faltando</span>
                  )}
                </>
              ) : (
                <>
                  <span className="text-emerald-300 font-semibold">{stageSummary.swapped} trocadas</span>
                  <span className="text-zinc-600">·</span>
                  <span className="text-sky-300 font-semibold">{stageSummary.kept} mantidas</span>
                  <span className="text-zinc-600">·</span>
                  <span className="text-amber-300 font-semibold">{stageSummary.pending} pendentes</span>
                </>
              )}
            </div>

            {activeDirtyCount > 0 && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleSaveAllDirty()}
                className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {busyAction?.startsWith('save-videos-batch') ||
                  busyAction?.startsWith('save-stage-videos-batch')
                    ? 'Salvando...'
                    : `Salvar Alterações (${activeDirtyCount})`}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Stage Switcher Bar */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-mono-tabular uppercase tracking-wider text-zinc-400">
              Selecione a fase das edits:
            </span>
            <div className="flex flex-wrap items-center gap-2 text-zinc-400">
              <span
                className={`px-2 py-0.5 rounded-sm border ${
                  stageRules.allowStageVideoSwaps
                    ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                    : 'border-zinc-700 text-zinc-400 bg-zinc-900'
                }`}
              >
                {stageRules.allowStageVideoSwaps ? 'Trocas por fase ativas' : 'Trocas por fase desativadas'}
              </span>
              {stageRules.inheritPreviousStageEdit && (
                <span className="px-2 py-0.5 rounded-sm border border-zinc-700 text-zinc-300 bg-[#121216]">
                  Herança automática ligada
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {availableStages.map((st) => {
              const active = selectedStage === st.id;
              const overrideCount = st.id === 'groups' ? linkedCount : countStageOverrides(st.id);
              const needsNotice =
                (st.id === 'round_of_16' && stageRules.requireNewEditInOitavas) ||
                (st.id === 'final' && stageRules.requireNewEditInFinal);
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSelectedStage(st.id)}
                  className={`min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-sm border text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-amber-400 border-amber-400 text-zinc-950'
                      : 'bg-[#111115] border-zinc-800 text-zinc-300 hover:border-amber-400/50 hover:text-white'
                  }`}
                >
                  <Sparkles className={`w-3.5 h-3.5 ${active ? 'text-zinc-950' : 'text-amber-400'}`} />
                  <span>{st.short}</span>
                  <span
                    className={`font-mono-tabular text-[10px] px-1.5 py-0.5 rounded-sm ${
                      active ? 'bg-zinc-950/15 text-zinc-950' : 'bg-[#09090c] text-zinc-400'
                    }`}
                  >
                    {st.id === 'groups'
                      ? `${overrideCount}/${pool.length}`
                      : `${overrideCount}T · ${countStageKept(st.id)}M`}
                  </span>
                  {needsNotice && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-sm border ${
                        active
                          ? 'border-zinc-950/30 bg-zinc-950/10 text-zinc-950'
                          : 'border-amber-400/40 text-amber-300'
                      }`}
                    >
                      Exige nova edit
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Filters Row */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs pt-1">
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

          <div className="flex flex-wrap items-center gap-3">
            {!isGroupStage && stageCompetitorIds.size > 0 && (
              <label className="inline-flex items-center gap-2 text-amber-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyStageCompetitors}
                  onChange={(e) => setOnlyStageCompetitors(e.target.checked)}
                  className="accent-amber-400 w-3.5 h-3.5"
                />
                <span>Só classificados na fase ({stageCompetitorIds.size})</span>
              </label>
            )}

            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyMissing}
                onChange={(e) => setOnlyMissing(e.target.checked)}
                className="accent-amber-400 w-3.5 h-3.5"
              />
              <span>{isGroupStage ? 'Só sem vídeo' : 'Só sem decisão'}</span>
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
              const group = groups.find((g) => g.id === p.groupId);
              const d = isGroupStage ? getBaseDraft(p) : getStageDraft(p, selectedStage);

              const savedOverride = !isGroupStage ? stageVideoMap[p.id]?.[selectedStage] : undefined;
              const resolvedStageVideo = !isGroupStage
                ? resolveParticipantVideoForStage(p, selectedStage, configDraft)
                : null;

              const isDirty = isGroupStage
                ? d.youtubeUrl.trim() !== (p.youtubeUrl || '').trim() ||
                  d.editTitle.trim() !== (p.editTitle || '').trim() ||
                  (d.thumbnailUrl || '').trim() !== (p.thumbnailUrl || '').trim()
                : d.youtubeUrl.trim() !== (savedOverride?.youtubeUrl || '').trim() ||
                  d.editTitle.trim() !== (savedOverride?.editTitle || '').trim() ||
                  (d.thumbnailUrl || '').trim() !== (savedOverride?.thumbnailUrl || '').trim();

              const effectiveUrl = isGroupStage
                ? d.youtubeUrl
                : d.youtubeUrl.trim() || resolvedStageVideo?.youtubeUrl || '';
              const effectiveTitle = isGroupStage
                ? d.editTitle || p.editTitle
                : d.editTitle.trim() || resolvedStageVideo?.editTitle || p.editTitle;
              const cleanPreviewThumb =
                (d.thumbnailUrl && isSafeHttpUrl(d.thumbnailUrl) ? d.thumbnailUrl : '') ||
                getYouTubeThumbnailUrl(effectiveUrl) ||
                resolvedStageVideo?.thumbnailUrl ||
                '';

              const isMarkedKeep = !isGroupStage && savedOverride?.mode === 'keep';
              const requiresNewEditHere =
                !isGroupStage &&
                !isMarkedKeep &&
                ((selectedStage === 'round_of_16' && stageRules.requireNewEditInOitavas) ||
                  (selectedStage === 'final' && stageRules.requireNewEditInFinal)) &&
                !savedOverride?.youtubeUrl?.trim() &&
                !d.youtubeUrl.trim();

              const stageStatusLabel = isGroupStage
                ? d.youtubeUrl.trim()
                  ? 'Com vídeo'
                  : 'Pendente'
                : isMarkedKeep
                  ? 'Mantida (Base)'
                  : savedOverride?.youtubeUrl?.trim()
                    ? `Trocada · ${getKnockoutStageLabel(selectedStage)}`
                    : resolvedStageVideo?.isStageSwap && resolvedStageVideo.activeStage !== 'groups'
                      ? `Herdando de ${getKnockoutStageLabel(resolvedStageVideo.activeStage)}`
                      : 'Pendente (usando Base)';

              return (
                <div
                  key={`${selectedStage}-${p.id}`}
                  className={`border rounded-sm p-4 transition-colors ${
                    isDirty
                      ? 'border-amber-400/60 bg-[#14130f]'
                      : requiresNewEditHere
                        ? 'border-amber-500/40 bg-[#12100c]'
                        : effectiveUrl.trim()
                          ? 'border-zinc-800/80 bg-[#0d0d11]'
                          : 'border-zinc-800/60 bg-[#09090c]'
                  }`}
                >
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                    {/* Participant + 16:9 Thumbnail */}
                    <div className="lg:col-span-4 flex items-center gap-3.5 min-w-0">
                      <button
                        type="button"
                        disabled={!effectiveUrl.trim()}
                        onClick={() => {
                          setPreviewStageLabel(
                            isGroupStage ? 'Fase de Grupos' : getKnockoutStageLabel(selectedStage),
                          );
                          setPreviewParticipant({
                            ...p,
                            youtubeUrl: effectiveUrl,
                            editTitle: effectiveTitle || p.name,
                            thumbnailUrl: cleanPreviewThumb,
                          });
                        }}
                        className="relative w-28 aspect-video rounded-sm overflow-hidden border border-zinc-800 bg-black shrink-0 group disabled:opacity-60"
                        title={
                          effectiveUrl.trim()
                            ? 'Assistir vídeo da edit no player'
                            : 'Adicione um link de vídeo ao lado'
                        }
                      >
                        <VideoThumbnail
                          participant={{
                            ...p,
                            youtubeUrl: effectiveUrl,
                            editTitle: effectiveTitle || p.name,
                            thumbnailUrl: cleanPreviewThumb,
                          }}
                          compact
                        />
                        {effectiveUrl.trim() && (
                          <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <Play className="w-5 h-5 text-white fill-white" />
                          </span>
                        )}
                      </button>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-tabular text-amber-400">
                          <span>{group ? `Grupo ${group.letter}` : p.groupId}</span>
                          <span className="text-zinc-600">·</span>
                          <span>#{p.slotOrder}</span>
                          <span className="text-zinc-600">·</span>
                          <span
                            className={
                              isMarkedKeep
                                ? 'text-sky-300'
                                : savedOverride?.youtubeUrl?.trim() || (isGroupStage && d.youtubeUrl.trim())
                                  ? 'text-emerald-300'
                                  : requiresNewEditHere
                                    ? 'text-amber-300'
                                    : 'text-zinc-400'
                            }
                          >
                            {stageStatusLabel}
                          </span>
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
                          {requiresNewEditHere && (
                            <span
                              title="Esta fase está marcada para troca obrigatória de edit"
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded-sm border border-amber-400/50 bg-amber-400/10 text-amber-300 shrink-0"
                            >
                              <AlertTriangle className="w-2.5 h-2.5" />
                              <span>Trocar</span>
                            </span>
                          )}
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
                    <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-zinc-400 mb-1">
                          {isGroupStage
                            ? 'Link do Vídeo no YouTube'
                            : `Nova Edit (${getKnockoutStageLabel(selectedStage)})`}
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="url"
                            value={d.youtubeUrl}
                            onChange={(e) => setActiveField(p, { youtubeUrl: e.target.value })}
                            placeholder={
                              isGroupStage
                                ? 'https://www.youtube.com/watch?v=...'
                                : 'Deixe vazio para usar edit herdada'
                            }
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
                        <label className="block text-zinc-400 mb-1">
                          {isGroupStage ? 'Título da Edit' : 'Título da Edit nesta Fase'}
                        </label>
                        <input
                          type="text"
                          maxLength={140}
                          value={d.editTitle}
                          onChange={(e) => setActiveField(p, { editTitle: e.target.value })}
                          placeholder={
                            isGroupStage
                              ? `Edição — ${p.name}`
                              : `Ex: Edit ${getKnockoutStageLabel(selectedStage)} — ${p.name}`
                          }
                          className="w-full px-3 py-2 bg-[#141419] border border-zinc-800 focus:border-amber-400/60 rounded-sm text-white"
                        />
                      </div>
                    </div>

                    {/* Save / Preview / Clear Actions */}
                    <div className="lg:col-span-3 flex flex-wrap items-center justify-end gap-2">
                      {effectiveUrl.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewStageLabel(
                              isGroupStage ? 'Fase de Grupos' : getKnockoutStageLabel(selectedStage),
                            );
                            setPreviewParticipant({
                              ...p,
                              youtubeUrl: effectiveUrl,
                              editTitle: effectiveTitle || p.name,
                              thumbnailUrl: cleanPreviewThumb,
                            });
                          }}
                          className="min-h-[40px] px-3 py-2 text-xs text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm whitespace-nowrap"
                        >
                          Assistir
                        </button>
                      )}

                      {!isGroupStage && !isMarkedKeep && !d.youtubeUrl.trim() && (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleMarkKeepBase(p)}
                          title="Confirmar que este editor vai manter a edit base nesta fase"
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-sky-200 border border-sky-500/45 bg-sky-500/10 hover:bg-sky-500/20 rounded-sm whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Manter Base</span>
                        </button>
                      )}

                      {!isGroupStage && (savedOverride?.youtubeUrl?.trim() || isMarkedKeep) && (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleClearStageOverride(p)}
                          title="Limpar decisão desta fase"
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs text-zinc-300 border border-zinc-700 hover:border-red-400/60 hover:text-red-300 rounded-sm whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Limpar</span>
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
                            <span>{isGroupStage ? 'Salvar Vídeo' : 'Salvar Fase'}</span>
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
          <div className="border border-dashed border-zinc-800 bg-[#08080a] p-8 rounded-sm text-center text-xs text-zinc-500 space-y-2">
            <p>Nenhum participante encontrado para o filtro selecionado.</p>
            {!isGroupStage && onlyStageCompetitors && (
              <button
                type="button"
                onClick={() => setOnlyStageCompetitors(false)}
                className="px-3 py-1.5 border border-zinc-700 text-zinc-200 hover:border-amber-400/60 rounded-sm"
              >
                Mostrar todos os editores para pré-cadastro
              </button>
            )}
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
                  Prévia Oficial · {previewStageLabel} · {previewParticipant.name}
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
