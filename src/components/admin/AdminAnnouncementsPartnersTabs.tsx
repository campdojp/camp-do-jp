import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Crown,
  Edit2,
  ExternalLink,
  EyeOff,
  Heart,
  Lock,
  Megaphone,
  MessageSquare,
  Pin,
  RefreshCw,
  Sparkles,
  Trash2,
  Unlock,
  Youtube,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { isSafeHttpUrl } from '../../config/constants';
import { useRouter } from '../../context/RouterContext';
import {
  ensureChampionshipInitialized,
  saveChampionshipConfig,
} from '../../services/championshipService';
import {
  clearAllLiveChatMessages,
  closeLiveAnnouncement,
  createLiveAnnouncement,
  deleteLiveAnnouncement,
  deleteLiveChatMessage,
  reopenLiveAnnouncement,
  subscribeLiveAnnouncements,
  subscribeLiveChatMessages,
  togglePinLiveAnnouncement,
  updateLiveAnnouncement,
} from '../../services/communityService';
import { lookupYouTubeMetadata } from '../../services/youtubeLookupService';
import type {
  ChampionshipConfig,
  LiveAnnouncement,
  LiveChatMessage,
  PartnerYouTuber,
} from '../../types/championship';
import { AnnouncementBanner } from '../AnnouncementBanner';
import { ParticipantAvatar } from '../ParticipantAvatar';
import {
  type AdminActionRunner,
  type AdminNavigateFn,
  looksLikeYouTubeInput,
  parseDatetimeLocalInput,
  toDatetimeLocalValue,
} from './adminUtils';

interface AdminPartnersTabProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  isPreviewDemo: boolean;
  busyAction: string | null;
  runAction: AdminActionRunner;
  onSyncAllAvatars: (scope?: 'all' | 'partners') => Promise<void>;
}

export function AdminPartnersTab({
  configDraft,
  setConfigDraft,
  isPreviewDemo,
  busyAction,
  runAction,
  onSyncAllAvatars,
}: AdminPartnersTabProps) {
  const { navigate } = useRouter();
  const partners = configDraft.partnerYoutubers || [];

  const [editingPartnerId, setEditingPartnerId] = useState<string | null>(null);
  const [partnerChannelInput, setPartnerChannelInput] = useState('');
  const [partnerNameInput, setPartnerNameInput] = useState('');
  const [partnerAvatarInput, setPartnerAvatarInput] = useState('');
  const [partnerRoleInput, setPartnerRoleInput] = useState('Parceiro Oficial');
  const [partnerIsOrganizerInput, setPartnerIsOrganizerInput] = useState(false);
  const [partnerHighlightNoteInput, setPartnerHighlightNoteInput] = useState('');
  const [partnerLookupBusy, setPartnerLookupBusy] = useState(false);
  const [partnerLookupError, setPartnerLookupError] = useState<string | null>(null);
  const [partnerListFilter, setPartnerListFilter] = useState<'all' | 'organizers' | 'partners'>('all');
  const partnerLastLookedUpRef = useRef<string>('');

  useEffect(() => {
    const raw = partnerChannelInput.trim();
    if (!looksLikeYouTubeInput(raw)) return;
    if (raw === partnerLastLookedUpRef.current) return;

    const timer = window.setTimeout(() => {
      void (async () => {
        setPartnerLookupBusy(true);
        setPartnerLookupError(null);
        try {
          const normalized = raw.startsWith('@') ? `https://www.youtube.com/${raw}` : raw;
          const res = await lookupYouTubeMetadata({ channelUrl: normalized });
          partnerLastLookedUpRef.current = res.channelUrl || raw;
          if (res.channelName) {
            setPartnerNameInput((prev) => prev.trim() || res.channelName || '');
          }
          if (res.avatarUrl) {
            setPartnerAvatarInput((prev) => prev.trim() || res.avatarUrl || '');
          }
          if (res.channelUrl) {
            setPartnerChannelInput(res.channelUrl);
          }
        } catch {
          // Silent auto-lookup; admin can click "Puxar Foto e Nome" manually
        } finally {
          setPartnerLookupBusy(false);
        }
      })();
    }, 650);

    return () => window.clearTimeout(timer);
  }, [partnerChannelInput]);

  const resolvePartnerChannelInput = async (rawInput: string, overwriteExisting = false) => {
    const trimmed = rawInput.trim();
    if (!trimmed) return null;
    setPartnerLookupBusy(true);
    setPartnerLookupError(null);
    try {
      const normalizedInput = trimmed.startsWith('@')
        ? `https://www.youtube.com/${trimmed}`
        : trimmed;
      const res = await lookupYouTubeMetadata({ channelUrl: normalizedInput });
      if (res.channelName && (overwriteExisting || !partnerNameInput.trim())) {
        setPartnerNameInput(res.channelName);
      }
      if (res.avatarUrl && (overwriteExisting || !partnerAvatarInput.trim())) {
        setPartnerAvatarInput(res.avatarUrl);
      }
      if (res.channelUrl) {
        setPartnerChannelInput(res.channelUrl);
        partnerLastLookedUpRef.current = res.channelUrl;
      }
      return res;
    } catch (err) {
      setPartnerLookupError(
        err instanceof Error
          ? err.message
          : 'Não foi possível reconhecer o canal automaticamente.',
      );
      return null;
    } finally {
      setPartnerLookupBusy(false);
    }
  };

  const resetPartnerForm = () => {
    setEditingPartnerId(null);
    setPartnerChannelInput('');
    setPartnerNameInput('');
    setPartnerAvatarInput('');
    setPartnerRoleInput('Parceiro Oficial');
    setPartnerIsOrganizerInput(false);
    setPartnerHighlightNoteInput('');
    setPartnerLookupError(null);
    partnerLastLookedUpRef.current = '';
  };

  const startEditPartner = (p: PartnerYouTuber) => {
    setEditingPartnerId(p.id);
    setPartnerChannelInput(p.channelUrl || '');
    setPartnerNameInput(p.name || '');
    setPartnerAvatarInput(p.avatarUrl || '');
    setPartnerRoleInput(p.role || 'Parceiro Oficial');
    setPartnerIsOrganizerInput(Boolean(p.isOrganizer));
    setPartnerHighlightNoteInput(p.highlightNote || '');
    setPartnerLookupError(null);
    partnerLastLookedUpRef.current = p.channelUrl || '';
  };

  const handleFillOrganizerSpotlight = async () => {
    const orgUrl = 'https://www.youtube.com/@JPEdits00';
    setPartnerChannelInput(orgUrl);
    setPartnerRoleInput('Organizador do Camp');
    setPartnerIsOrganizerInput(true);
    if (!partnerHighlightNoteInput.trim()) {
      setPartnerHighlightNoteInput('Criador e apresentador oficial do campeonato');
    }
    const res = await resolvePartnerChannelInput(orgUrl, true);
    if (res && !res.channelName) {
      setPartnerNameInput('JP Edits');
    }
  };

  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partnerChannelInput.trim() && !partnerNameInput.trim()) return;

    let finalUrl = partnerChannelInput.trim();
    if (finalUrl.startsWith('@')) {
      finalUrl = `https://www.youtube.com/${finalUrl}`;
    }
    let finalName = partnerNameInput.trim();
    let finalAvatar = partnerAvatarInput.trim();

    if (finalUrl && (!finalName || !finalAvatar)) {
      const looked = await resolvePartnerChannelInput(finalUrl, false);
      if (looked) {
        finalName = finalName || looked.channelName || '';
        finalAvatar = finalAvatar || looked.avatarUrl || '';
        finalUrl = looked.channelUrl || finalUrl;
      }
    }

    const fallbackHandle = partnerChannelInput.trim().replace(/^@/, '');
    const resolvedName = finalName || fallbackHandle || 'YouTuber Parceiro';

    const partnerPayload: PartnerYouTuber = {
      id: editingPartnerId || `partner_${Date.now()}`,
      name: resolvedName,
      channelUrl: finalUrl,
      avatarUrl: finalAvatar,
      role:
        partnerRoleInput.trim() ||
        (partnerIsOrganizerInput ? 'Organizador do Camp' : 'Parceiro Oficial'),
      isOrganizer: partnerIsOrganizerInput,
      highlightNote: partnerHighlightNoteInput.trim().slice(0, 120),
    };

    const isEditing = Boolean(editingPartnerId);
    const nextList = isEditing
      ? partners.map((item) => (item.id === editingPartnerId ? partnerPayload : item))
      : [...partners, partnerPayload].slice(0, 16);

    const nextConfig: ChampionshipConfig = {
      ...configDraft,
      partnerYoutubers: nextList,
    };
    setConfigDraft(nextConfig);

    await runAction(
      isEditing ? `edit-partner-${partnerPayload.id}` : 'add-partner-youtuber',
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false, nextConfig);
        } else {
          await saveChampionshipConfig(nextConfig);
        }
      },
      isEditing
        ? `Parceiro "${partnerPayload.name}" atualizado com sucesso!`
        : `YouTuber parceiro "${partnerPayload.name}" adicionado na página inicial e na faixa de parceiros!`,
    );

    resetPartnerForm();
  };

  const handleMovePartner = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= partners.length) return;
    const nextList = [...partners];
    const [moved] = nextList.splice(index, 1);
    nextList.splice(target, 0, moved);
    const nextConfig: ChampionshipConfig = {
      ...configDraft,
      partnerYoutubers: nextList,
    };
    setConfigDraft(nextConfig);
    await runAction(
      'reorder-partners',
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false, nextConfig);
        } else {
          await saveChampionshipConfig(nextConfig);
        }
      },
      'Ordem dos YouTubers Parceiros atualizada.',
    );
  };

  const handleRemovePartner = async (partnerId: string, partnerName: string) => {
    const nextList = partners.filter((p) => p.id !== partnerId);
    const nextConfig: ChampionshipConfig = {
      ...configDraft,
      partnerYoutubers: nextList,
    };
    setConfigDraft(nextConfig);
    if (editingPartnerId === partnerId) resetPartnerForm();
    await runAction(
      `del-partner-${partnerId}`,
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false, nextConfig);
        } else {
          await saveChampionshipConfig(nextConfig);
        }
      },
      `Parceiro "${partnerName}" removido da vitrine.`,
    );
  };

  const handleToggleOrganizerQuick = async (partner: PartnerYouTuber) => {
    const nextIsOrg = !partner.isOrganizer;
    const nextList = partners.map((item) =>
      item.id === partner.id
        ? {
            ...item,
            isOrganizer: nextIsOrg,
            role:
              nextIsOrg && (!item.role || item.role === 'Parceiro Oficial')
                ? 'Organizador do Camp'
                : !nextIsOrg && item.role === 'Organizador do Camp'
                  ? 'Parceiro Oficial'
                  : item.role,
          }
        : item,
    );
    const nextConfig: ChampionshipConfig = {
      ...configDraft,
      partnerYoutubers: nextList,
    };
    setConfigDraft(nextConfig);
    await runAction(
      `toggle-org-${partner.id}`,
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false, nextConfig);
        } else {
          await saveChampionshipConfig(nextConfig);
        }
      },
      nextIsOrg
        ? `"${partner.name}" promovido para Organizador em Destaque na Home!`
        : `"${partner.name}" movido para Parceiro Oficial.`,
    );
  };

  const organizerCount = partners.filter((p) => Boolean(p.isOrganizer)).length;
  const regularPartnerCount = partners.length - organizerCount;
  const filteredPartners = partners.filter((p) => {
    if (partnerListFilter === 'organizers') return Boolean(p.isOrganizer);
    if (partnerListFilter === 'partners') return !p.isOrganizer;
    return true;
  });

  const previewName = partnerNameInput.trim() || partnerChannelInput.trim() || 'JP Edits';
  const previewRole =
    partnerRoleInput.trim() ||
    (partnerIsOrganizerInput ? 'Organizador do Camp' : 'Parceiro Oficial');

  return (
    <div className="space-y-6">
      <div className="studio-panel p-5 sm:p-6 rounded-sm space-y-6">
        {/* Top Executive Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <Youtube className="w-4 h-4 shrink-0" />
              <span>Vitrine Oficial · Organizador em Destaque &amp; Criadores Parceiros</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
              Central de Parceiros &amp; Organização
            </h2>
            <p className="text-xs text-zinc-400 max-w-2xl leading-relaxed">
              Gerencie quem apresenta e apoia o campeonato. Canais marcados como{' '}
              <span className="text-amber-300 font-medium">Organizador</span> ganham card especial no
              topo da vitrine na Home; parceiros comuns aparecem na grade e no rodapé.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {partners.some((partner) => Boolean(partner.channelUrl?.trim())) && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void onSyncAllAvatars('partners')}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-zinc-700 hover:border-amber-400/60 bg-[#121216] text-zinc-100 rounded-sm whitespace-nowrap disabled:opacity-45"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-amber-400 ${busyAction === 'sync-avatars-partners' ? 'animate-spin' : ''}`}
                />
                <span>
                  {busyAction === 'sync-avatars-partners' ? 'Sincronizando...' : 'Atualizar Fotos'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/')}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-300 border border-amber-400/40 bg-amber-400/10 hover:bg-amber-400/20 rounded-sm whitespace-nowrap"
            >
              <span>Ver na Home</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip + Footer Corner Switch */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-3.5">
            <p className="text-[11px] text-zinc-400">Capacidade da Vitrine</p>
            <p className="font-mono-tabular text-lg font-bold text-white mt-0.5">
              {partners.length}
              <span className="text-zinc-500 text-xs font-normal"> / 16</span>
            </p>
          </div>
          <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-3.5">
            <p className="text-[11px] text-zinc-400">Organizadores</p>
            <p className="font-mono-tabular text-lg font-bold text-amber-400 mt-0.5">
              {organizerCount}
            </p>
          </div>
          <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-3.5">
            <p className="text-[11px] text-zinc-400">Parceiros Oficiais</p>
            <p className="font-mono-tabular text-lg font-bold text-white mt-0.5">
              {regularPartnerCount}
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => {
              const nextVal = configDraft.showPartnersCorner === false;
              const nextConfig: ChampionshipConfig = {
                ...configDraft,
                showPartnersCorner: nextVal,
              };
              setConfigDraft(nextConfig);
              void runAction(
                'toggle-partners-corner',
                async () => {
                  if (isPreviewDemo) {
                    await ensureChampionshipInitialized(false, nextConfig);
                  } else {
                    await saveChampionshipConfig(nextConfig);
                  }
                },
                nextVal
                  ? 'Faixa de parceiros ativada no rodapé das páginas.'
                  : 'Faixa de parceiros no rodapé ocultada (vitrine da Home mantida).',
              );
            }}
            className={`border rounded-sm p-3.5 text-left transition-colors disabled:opacity-45 ${
              configDraft.showPartnersCorner !== false
                ? 'border-emerald-700/50 bg-emerald-950/20 hover:border-emerald-500/70'
                : 'border-zinc-800/80 bg-[#0b0b0e] hover:border-zinc-600'
            }`}
          >
            <p className="text-[11px] text-zinc-400">Faixa no Rodapé</p>
            <p
              className={`font-mono-tabular text-sm font-bold mt-1 flex items-center gap-1.5 ${
                configDraft.showPartnersCorner !== false ? 'text-emerald-300' : 'text-zinc-400'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{configDraft.showPartnersCorner !== false ? 'Visível' : 'Oculta'}</span>
            </p>
          </button>
        </div>

        {/* Workspace 2-Column: Form + Live Public Showcase Preview */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={(e) => void handleSavePartner(e)}
            className={`xl:col-span-7 border rounded-sm p-4 sm:p-5 space-y-4 ${
              editingPartnerId ? 'border-amber-500/60 bg-[#121216]' : 'border-zinc-800/80 bg-[#08080a]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/70 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <h3 className="font-display text-sm font-bold text-white">
                  {editingPartnerId ? `Editando: ${previewName}` : 'Adicionar Novo Canal'}
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={partnerLookupBusy}
                  onClick={() => void handleFillOrganizerSpotlight()}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-400/15 hover:bg-amber-400/25 text-amber-300 border border-amber-400/50 rounded-sm transition-colors"
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>Preencher @JPEdits00</span>
                </button>
                {editingPartnerId && (
                  <button
                    type="button"
                    onClick={resetPartnerForm}
                    className="min-h-[38px] px-3 py-1.5 text-xs text-zinc-300 hover:text-white border border-zinc-700 rounded-sm"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div className="sm:col-span-2">
                <label className="block text-zinc-400 mb-1.5">Link ou @ do YouTube</label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={partnerChannelInput}
                    onChange={(e) => setPartnerChannelInput(e.target.value)}
                    placeholder="Ex: https://www.youtube.com/@NomeDoCanal ou @Canal"
                    className="flex-1 min-w-0 px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                  />
                  <button
                    type="button"
                    disabled={partnerLookupBusy || !partnerChannelInput.trim()}
                    onClick={() => void resolvePartnerChannelInput(partnerChannelInput, true)}
                    className="min-h-[42px] px-4 py-2 text-xs font-semibold border border-zinc-700 hover:border-amber-400/60 bg-[#16161c] text-zinc-100 rounded-sm disabled:opacity-45 shrink-0 whitespace-nowrap"
                  >
                    {partnerLookupBusy ? 'Buscando...' : 'Puxar Foto e Nome'}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-zinc-400 mb-1.5">Nome Exibido *</label>
                <input
                  type="text"
                  maxLength={100}
                  value={partnerNameInput}
                  onChange={(e) => setPartnerNameInput(e.target.value)}
                  placeholder="Ex: JP Edits"
                  className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>

              <div>
                <label className="block text-zinc-400 mb-1.5">URL da Foto (opcional)</label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={partnerAvatarInput}
                    onChange={(e) => setPartnerAvatarInput(e.target.value)}
                    placeholder="Automática do YouTube ou URL"
                    className="flex-1 min-w-0 px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                  />
                  {partnerAvatarInput && (
                    <button
                      type="button"
                      onClick={() => setPartnerAvatarInput('')}
                      className="px-3 py-2 text-xs text-zinc-400 hover:text-white border border-zinc-800 rounded-sm shrink-0"
                    >
                      Limpar
                    </button>
                  )}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-zinc-400 mb-1.5">Cargo / Etiqueta</label>
                <input
                  type="text"
                  maxLength={80}
                  value={partnerRoleInput}
                  onChange={(e) => setPartnerRoleInput(e.target.value)}
                  placeholder="Parceiro Oficial"
                  className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {['Organizador do Camp', 'Parceiro Oficial', 'Divulgação', 'Streamer', 'Apoio'].map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setPartnerRoleInput(preset);
                          setPartnerIsOrganizerInput(preset === 'Organizador do Camp');
                        }}
                        className={`min-h-[32px] px-2.5 py-1 text-[11px] rounded-sm border transition-colors ${
                          partnerRoleInput === preset
                            ? 'border-amber-400/60 bg-amber-400/15 text-amber-300 font-semibold'
                            : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {preset}
                      </button>
                    ),
                  )}
                </div>
              </div>
            </div>

            {/* Organizer Spotlight Options */}
            <div className="border border-zinc-800/80 bg-[#0b0b0e] p-3.5 rounded-sm space-y-3 text-xs">
              <label className="inline-flex items-start gap-2.5 cursor-pointer text-zinc-200">
                <input
                  type="checkbox"
                  checked={partnerIsOrganizerInput}
                  onChange={(e) => setPartnerIsOrganizerInput(e.target.checked)}
                  className="accent-amber-400 w-4 h-4 mt-0.5 shrink-0"
                />
                <span>
                  <span className="font-semibold text-amber-300 block">
                    Destacar como Organizador do Camp
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    Coloca o canal em cartão especial dourado acima dos parceiros comuns.
                  </span>
                </span>
              </label>

              {partnerIsOrganizerInput && (
                <div>
                  <label className="block text-zinc-400 mb-1">
                    Frase de destaque na Home (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={partnerHighlightNoteInput}
                    onChange={(e) => setPartnerHighlightNoteInput(e.target.value)}
                    placeholder="Ex: Criador e apresentador oficial do campeonato"
                    className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                  />
                </div>
              )}
            </div>

            {partnerLookupError && <p className="text-xs text-amber-300">{partnerLookupError}</p>}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="submit"
                disabled={
                  Boolean(busyAction) ||
                  partnerLookupBusy ||
                  (!editingPartnerId && partners.length >= 16) ||
                  (!partnerChannelInput.trim() && !partnerNameInput.trim())
                }
                className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm whitespace-nowrap transition-colors"
              >
                {editingPartnerId ? 'Salvar Alterações do Parceiro' : 'Adicionar à Vitrine'}
              </button>
            </div>
          </form>

          {/* Live Home/Footer Preview Column */}
          <div className="xl:col-span-5 border border-zinc-800/80 bg-[#08080a] rounded-sm p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
              <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                Prévia ao Vivo na Home
              </p>
              <span className="text-[11px] text-zinc-500">
                {partnerIsOrganizerInput ? 'Cartão Organizador' : 'Cartão Parceiro'}
              </span>
            </div>

            {partnerIsOrganizerInput ? (
              <div className="studio-panel-accent rounded-sm p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="ring-2 ring-amber-400/80 rounded-full shrink-0">
                    <ParticipantAvatar
                      name={previewName}
                      channelName={previewName}
                      avatarUrl={partnerAvatarInput}
                      channelUrl={partnerChannelInput}
                      sizeClass="w-14 h-14"
                    />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="inline-flex items-center gap-1 text-[10px] font-mono-tabular uppercase text-amber-300 font-semibold">
                      <Crown className="w-3 h-3 shrink-0" />
                      <span className="truncate">{previewRole}</span>
                    </p>
                    <p className="font-display text-base font-extrabold text-white truncate">
                      {previewName}
                    </p>
                    {partnerHighlightNoteInput.trim() && (
                      <p className="text-[11px] text-zinc-300 line-clamp-2">
                        {partnerHighlightNoteInput.trim()}
                      </p>
                    )}
                  </div>
                </div>
                <span className="px-2.5 py-1.5 text-[10px] font-bold bg-amber-400 text-zinc-950 rounded-sm shrink-0">
                  Canal Oficial
                </span>
              </div>
            ) : (
              <div className="studio-panel rounded-sm p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ParticipantAvatar
                    name={previewName}
                    channelName={previewName}
                    avatarUrl={partnerAvatarInput}
                    channelUrl={partnerChannelInput}
                    sizeClass="w-11 h-11"
                  />
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-white truncate">
                      {previewName}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">{previewRole}</p>
                  </div>
                </div>
                <span className="p-2 border border-zinc-800 bg-[#0b0b0e] rounded-sm shrink-0">
                  <Youtube className="w-4 h-4 text-red-400" />
                </span>
              </div>
            )}

            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Dica: cole apenas o <span className="text-zinc-300 font-mono-tabular">@handle</span> do
              canal que o sistema busca automaticamente o nome e a foto de perfil oficial do YouTube.
            </p>
          </div>
        </div>

        {/* Categorized Saved Partners List */}
        <div className="border-t border-zinc-800/80 pt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-sm font-bold text-white">
              Canais Cadastrados ({filteredPartners.length})
            </h3>
            <div className="inline-flex items-center p-1 border border-zinc-800 bg-[#0b0b0e] rounded-sm text-xs">
              {(
                [
                  { id: 'all', label: `Todos (${partners.length})` },
                  { id: 'organizers', label: `Organizadores (${organizerCount})` },
                  { id: 'partners', label: `Parceiros (${regularPartnerCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPartnerListFilter(tab.id)}
                  className={`px-3 py-1.5 min-h-[34px] rounded-sm font-medium transition-colors whitespace-nowrap ${
                    partnerListFilter === tab.id
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredPartners.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredPartners.map((p) => {
                const realIdx = partners.findIndex((x) => x.id === p.id);
                return (
                  <div
                    key={p.id}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 border rounded-sm text-xs transition-colors ${
                      editingPartnerId === p.id
                        ? 'border-amber-400/70 bg-[#141418]'
                        : p.isOrganizer
                          ? 'border-amber-400/45 bg-[#12110e]'
                          : 'border-zinc-800/80 bg-[#121216]'
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className={p.isOrganizer ? 'ring-2 ring-amber-400/75 rounded-full shrink-0' : 'shrink-0'}>
                        <ParticipantAvatar
                          name={p.name}
                          channelName={p.name}
                          avatarUrl={p.avatarUrl}
                          channelUrl={p.channelUrl}
                          sizeClass="w-12 h-12"
                        />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-[10px] font-mono-tabular text-amber-400 uppercase truncate flex items-center gap-1">
                          {p.isOrganizer && <Crown className="w-3 h-3 text-amber-300 shrink-0" />}
                          <span>
                            {p.isOrganizer ? 'ORGANIZADOR' : `#${realIdx + 1}`} ·{' '}
                            {p.role || 'Parceiro Oficial'}
                          </span>
                        </p>
                        <p className="font-display text-sm font-semibold text-white truncate">
                          {p.name}
                        </p>
                        {p.highlightNote && (
                          <p className="text-[11px] text-amber-200/80 truncate">{p.highlightNote}</p>
                        )}
                        {p.channelUrl && isSafeHttpUrl(p.channelUrl) ? (
                          <a
                            href={p.channelUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white underline underline-offset-2 truncate max-w-[220px]"
                          >
                            <span className="truncate">{p.channelUrl}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ) : (
                          <p className="text-[11px] text-zinc-500">Sem link de canal</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => void handleToggleOrganizerQuick(p)}
                        title={
                          p.isOrganizer
                            ? 'Remover destaque de Organizador'
                            : 'Destacar como Organizador'
                        }
                        aria-label={
                          p.isOrganizer
                            ? `Remover destaque de organizador de ${p.name}`
                            : `Destacar ${p.name} como organizador`
                        }
                        className={`min-h-[40px] min-w-[40px] px-2.5 py-2 inline-flex items-center justify-center gap-1 border rounded-sm transition-colors ${
                          p.isOrganizer
                            ? 'border-amber-400/60 bg-amber-400/15 text-amber-300 hover:bg-amber-400/25'
                            : 'border-zinc-800 text-zinc-400 hover:text-amber-300 hover:border-amber-400/50'
                        }`}
                      >
                        <Crown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction) || realIdx <= 0}
                        onClick={() => void handleMovePartner(realIdx, -1)}
                        aria-label={`Subir ${p.name}`}
                        title="Subir na lista"
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-zinc-400 hover:text-white border border-zinc-800 rounded-sm disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction) || realIdx === -1 || realIdx >= partners.length - 1}
                        onClick={() => void handleMovePartner(realIdx, 1)}
                        aria-label={`Descer ${p.name}`}
                        title="Descer na lista"
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-zinc-400 hover:text-white border border-zinc-800 rounded-sm disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => startEditPartner(p)}
                        aria-label={`Editar parceiro ${p.name}`}
                        title="Editar nome, foto ou canal"
                        className="min-h-[40px] inline-flex items-center gap-1 px-3 py-2 text-zinc-200 hover:text-white border border-zinc-700 hover:border-zinc-500 rounded-sm"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => void handleRemovePartner(p.id, p.name)}
                        aria-label={`Remover parceiro ${p.name}`}
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="border border-dashed border-zinc-800 bg-[#08080a] p-8 rounded-sm text-center text-xs text-zinc-500">
              {partners.length === 0
                ? 'Nenhum canal cadastrado ainda. Use o formulário acima para divulgar o Organizador e os Parceiros na Página Inicial e no rodapé.'
                : 'Nenhum canal encontrado neste filtro.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface AdminAnnouncementsTabProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  isPreviewDemo: boolean;
  busyAction: string | null;
  runAction: AdminActionRunner;
  onNavigateTab: AdminNavigateFn;
}

export function AdminAnnouncementsTab({
  configDraft,
  setConfigDraft,
  isPreviewDemo,
  busyAction,
  runAction,
  onNavigateTab,
}: AdminAnnouncementsTabProps) {
  const [confirmDeleteAnnouncement, setConfirmDeleteAnnouncement] = useState(false);

  // Live Feed Announcements (with Likes, Edit, Expiration, Active/Closed History)
  const [liveFeed, setLiveFeed] = useState<LiveAnnouncement[]>([]);
  const [liveEditingId, setLiveEditingId] = useState<string | null>(null);
  const [liveBadge, setLiveBadge] = useState('Ao Vivo');
  const [liveTitle, setLiveTitle] = useState('');
  const [liveMessage, setLiveMessage] = useState('');
  const [liveCtaLabel, setLiveCtaLabel] = useState('Votar Agora');
  const [liveCtaRoute, setLiveCtaRoute] = useState('/grupos');
  const [liveExpiresAt, setLiveExpiresAt] = useState('');
  const [livePinned, setLivePinned] = useState(false);
  const [feedFilter, setFeedFilter] = useState<'active' | 'closed'>('active');

  // Live Chat Stream (Moderation)
  const [chatMessages, setChatMessages] = useState<LiveChatMessage[]>([]);
  const [confirmClearChat, setConfirmClearChat] = useState(false);

  useEffect(() => {
    const unsubAnn = subscribeLiveAnnouncements(setLiveFeed);
    const unsubChat = subscribeLiveChatMessages(setChatMessages);
    return () => {
      unsubAnn();
      unsubChat();
    };
  }, []);

  const ann = configDraft.announcement || {
    enabled: false,
    badge: 'Novidade Oficial',
    title: '',
    message: '',
    ctaLabel: '',
    ctaRoute: '/grupos',
    updatedAtIso: '',
  };

  const updateAnn = (patch: Partial<typeof ann>) => {
    setConfigDraft((prev) => ({
      ...prev,
      announcement: {
        enabled: prev.announcement?.enabled ?? false,
        badge: prev.announcement?.badge ?? 'Novidade Oficial',
        title: prev.announcement?.title ?? '',
        message: prev.announcement?.message ?? '',
        ctaLabel: prev.announcement?.ctaLabel ?? '',
        ctaRoute: prev.announcement?.ctaRoute ?? '/grupos',
        updatedAtIso: prev.announcement?.updatedAtIso ?? '',
        ...patch,
      },
    }));
  };

  const applyPreset = (preset: {
    badge: string;
    title: string;
    message: string;
    ctaLabel: string;
    ctaRoute: string;
  }) => {
    updateAnn({
      ...preset,
      enabled: true,
    });
  };

  const saveAnnouncement = async (forceEnabled?: boolean) => {
    const nextAnn = {
      ...ann,
      enabled: typeof forceEnabled === 'boolean' ? forceEnabled : ann.enabled,
      updatedAtIso: new Date().toISOString(),
    };
    const nextConfig: ChampionshipConfig = {
      ...configDraft,
      announcement: nextAnn,
    };
    setConfigDraft(nextConfig);
    await runAction(
      'save-announcement',
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false, nextConfig);
        } else {
          await saveChampionshipConfig(nextConfig);
        }
      },
      nextAnn.enabled
        ? 'Anúncio publicado em destaque no topo do site! Nenhuma inscrição ou participante foi alterado.'
        : 'Anúncio ocultado do site público.',
    );
  };

  const deleteAnnouncement = async () => {
    const emptyAnn = {
      enabled: false,
      badge: 'Novidade Oficial',
      title: '',
      message: '',
      ctaLabel: '',
      ctaRoute: '/grupos',
      updatedAtIso: '',
    };
    const nextConfig: ChampionshipConfig = {
      ...configDraft,
      announcement: emptyAnn,
    };
    setConfigDraft(nextConfig);
    setConfirmDeleteAnnouncement(false);
    await runAction(
      'delete-announcement',
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false, nextConfig);
        } else {
          await saveChampionshipConfig(nextConfig);
        }
      },
      'Anúncio excluído e removido do site público.',
    );
  };

  const hasAnnouncementContent = Boolean(
    ann.enabled || ann.title.trim() || ann.message.trim() || ann.ctaLabel.trim(),
  );

  return (
    <div className="space-y-6">
      <div className="studio-panel p-6 rounded-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <Megaphone className="w-4 h-4" />
              <span>Comunicados em Destaque no Topo do Site</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">Central de Anúncios</h2>
            <p className="text-xs text-zinc-400 max-w-2xl">
              Publique, oculte ou exclua avisos em destaque para todos os visitantes (ex: sorteio
              dos grupos, abertura de votação ou novidades). Totalmente seguro: não altera inscrições
              nem participantes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {ann.enabled && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void saveAnnouncement(false)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-300 border border-zinc-700 hover:border-zinc-500 rounded-sm disabled:opacity-45"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>Ocultar do Site</span>
              </button>
            )}
            {hasAnnouncementContent &&
              (confirmDeleteAnnouncement ? (
                <div className="inline-flex items-center gap-1.5 border border-red-800/70 bg-red-950/30 px-2.5 py-1.5 rounded-sm text-xs">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void deleteAnnouncement()}
                    className="px-2.5 py-1 font-semibold bg-red-500 hover:bg-red-400 text-white rounded-sm"
                  >
                    Confirmar Exclusão
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAnnouncement(false)}
                    className="px-2 py-1 text-zinc-300 hover:text-white"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => setConfirmDeleteAnnouncement(true)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-300 border border-red-900/50 hover:border-red-700 rounded-sm disabled:opacity-45"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Excluir Anúncio</span>
                </button>
              ))}
            <button
              type="button"
              disabled={Boolean(busyAction) || (!ann.title.trim() && !ann.message.trim())}
              onClick={() => void saveAnnouncement(true)}
              className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm transition-colors"
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>
                {busyAction === 'save-announcement'
                  ? 'Publicando...'
                  : 'Publicar Anúncio em Destaque'}
              </span>
            </button>
          </div>
        </div>

        {/* Quick 1-click announcement templates */}
        <div className="space-y-2 text-xs">
          <p className="text-zinc-400">Modelos rápidos (clique para preencher):</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                applyPreset({
                  badge: 'Sorteio dos Grupos',
                  title: 'Sorteio oficial dos grupos realizado!',
                  message:
                    'As chaves A–H foram definidas! Confira em qual grupo cada editor caiu e prepare-se para a votação.',
                  ctaLabel: 'Ver Grupos Sorteados',
                  ctaRoute: '/grupos',
                })
              }
              className="px-3 py-1.5 border border-zinc-800 bg-[#121216] hover:border-amber-400/60 text-zinc-200 rounded-sm transition-colors"
            >
              Sorteio dos Grupos Realizado
            </button>
            <button
              type="button"
              onClick={() =>
                applyPreset({
                  badge: 'Aviso ao Vivo',
                  title: 'Sorteio dos grupos hoje!',
                  message:
                    'Em breve vamos realizar o sorteio oficial das chaves A–H. Garanta sua inscrição antes do encerramento.',
                  ctaLabel: 'Ir para Inscrição',
                  ctaRoute: '/inscricao',
                })
              }
              className="px-3 py-1.5 border border-zinc-800 bg-[#121216] hover:border-amber-400/60 text-zinc-200 rounded-sm transition-colors"
            >
              Aviso de Sorteio em Breve
            </button>
            <button
              type="button"
              onClick={() =>
                applyPreset({
                  badge: 'Votação Aberta',
                  title: 'Votação oficial liberada em todos os grupos!',
                  message:
                    'Assista às edições e registre seu voto em cada grupo aberto (1 voto por dispositivo).',
                  ctaLabel: 'Votar Agora',
                  ctaRoute: '/grupos',
                })
              }
              className="px-3 py-1.5 border border-zinc-800 bg-[#121216] hover:border-amber-400/60 text-zinc-200 rounded-sm transition-colors"
            >
              Votação Aberta
            </button>
            <button
              type="button"
              onClick={() =>
                applyPreset({
                  badge: 'Mata-Mata',
                  title: 'Chaveamento das Oitavas atualizado!',
                  message:
                    'Os classificados da Fase de Grupos já estão no mata-mata (1º × 2º). Confira os duelos e vote!',
                  ctaLabel: 'Abrir Chaveamento',
                  ctaRoute: '/chaveamento',
                })
              }
              className="px-3 py-1.5 border border-zinc-800 bg-[#121216] hover:border-amber-400/60 text-zinc-200 rounded-sm transition-colors"
            >
              Chaveamento Atualizado
            </button>
            <button
              type="button"
              onClick={() =>
                applyPreset({
                  badge: 'Edição Ano Novo',
                  title: 'Pré-inscrição da Edição de Ano Novo aberta!',
                  message:
                    'Quem ainda não participou desta temporada recebe prioridade na fila da próxima edição. Garanta seu lugar!',
                  ctaLabel: 'Fazer Pré-Inscrição',
                  ctaRoute: '/inscricao',
                })
              }
              className="px-3 py-1.5 border border-zinc-800 bg-[#121216] hover:border-amber-400/60 text-zinc-200 rounded-sm transition-colors"
            >
              Pré-Inscrição Ano Novo
            </button>
          </div>
        </div>

        {/* Form Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block text-zinc-400 mb-1.5">Etiqueta de destaque</label>
            <input
              type="text"
              maxLength={40}
              value={ann.badge}
              onChange={(e) => updateAnn({ badge: e.target.value })}
              placeholder="Ex: Sorteio dos Grupos, Novidade Oficial..."
              className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
          </div>
          <div>
            <label className="block text-zinc-400 mb-1.5">Título principal do anúncio *</label>
            <input
              type="text"
              maxLength={120}
              value={ann.title}
              onChange={(e) => updateAnn({ title: e.target.value })}
              placeholder="Ex: Sorteio dos grupos acontece hoje às 20h!"
              className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
          </div>
        </div>

        <div className="text-xs">
          <label className="block text-zinc-400 mb-1.5">Mensagem / Detalhes</label>
          <textarea
            rows={3}
            maxLength={500}
            value={ann.message}
            onChange={(e) => updateAnn({ message: e.target.value })}
            placeholder="Escreva a novidade que aparecerá em destaque para quem abrir o site..."
            className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block text-zinc-400 mb-1.5">Texto do botão (opcional)</label>
            <input
              type="text"
              maxLength={40}
              value={ann.ctaLabel}
              onChange={(e) => updateAnn({ ctaLabel: e.target.value })}
              placeholder="Ex: Ver Grupos Sorteados (deixe vazio p/ sem botão)"
              className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
          </div>
          <div>
            <label className="block text-zinc-400 mb-1.5">Página de destino do botão</label>
            <select
              value={ann.ctaRoute}
              onChange={(e) => updateAnn({ ctaRoute: e.target.value })}
              className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            >
              <option value="/grupos">Grupos e Votação (/grupos)</option>
              <option value="/chaveamento">Chaveamento Mata-Mata (/chaveamento)</option>
              <option value="/inscricao">Inscrição (/inscricao)</option>
              <option value="/resultados">Resultados (/resultados)</option>
              <option value="/regulamento">Regulamento (/regulamento)</option>
              <option value="">Sem link</option>
            </select>
          </div>
        </div>

        <label className="inline-flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={ann.enabled}
            onChange={(e) => updateAnn({ enabled: e.target.checked })}
            className="accent-amber-400 w-4 h-4"
          />
          <span>Exibir este anúncio em destaque no topo do site público</span>
        </label>
      </div>

      {/* Live Preview */}
      <div className="space-y-2.5">
        <p className="text-xs text-zinc-400 font-medium">
          Prévia de como aparecerá em destaque na tela:
        </p>
        {ann.title.trim() || ann.message.trim() ? (
          <AnnouncementBanner announcement={ann} previewMode />
        ) : (
          <div className="border border-dashed border-zinc-800 bg-[#08080a] p-6 rounded-sm text-center text-xs text-zinc-500">
            Preencha um título ou clique em um dos modelos acima para visualizar o destaque.
          </div>
        )}
      </div>

      {/* LIVE ANNOUNCEMENTS WITH LIKES */}
      <div className="studio-panel p-6 rounded-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <Heart className="w-4 h-4" />
              <span>Feed em Tempo Real com Curtidas · Página Inicial</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              Anúncios ao Vivo (com Curtidas)
            </h2>
            <p className="text-xs text-zinc-400">
              Publique atualizações ao vivo durante o campeonato. Visitantes podem curtir cada aviso
              sem recarregar a página.
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-zinc-400 shrink-0">
            {liveFeed.length} {liveFeed.length === 1 ? 'anúncio' : 'anúncios'} no feed
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!liveTitle.trim() || !liveMessage.trim()) return;
            void runAction(
              liveEditingId ? `edit-live-ann-${liveEditingId}` : 'create-live-ann',
              async () => {
                if (isPreviewDemo) await ensureChampionshipInitialized(false);
                if (liveEditingId) {
                  await updateLiveAnnouncement({
                    announcementId: liveEditingId,
                    badge: liveBadge,
                    title: liveTitle,
                    message: liveMessage,
                    ctaLabel: liveCtaLabel,
                    ctaRoute: liveCtaRoute,
                    pinned: livePinned,
                    expiresAt: liveExpiresAt || undefined,
                  });
                } else {
                  await createLiveAnnouncement({
                    badge: liveBadge,
                    title: liveTitle,
                    message: liveMessage,
                    ctaLabel: liveCtaLabel,
                    ctaRoute: liveCtaRoute,
                    pinned: livePinned,
                    expiresAt: liveExpiresAt || undefined,
                  });
                }
                setLiveEditingId(null);
                setLiveTitle('');
                setLiveMessage('');
                setLiveExpiresAt('');
                setLivePinned(false);
              },
              liveEditingId
                ? 'Anúncio ao vivo atualizado com sucesso!'
                : 'Anúncio ao vivo publicado com curtidas ativadas!',
            );
          }}
          className="border border-zinc-800/80 bg-[#08080a] p-4 rounded-sm space-y-4 text-xs"
        >
          {liveEditingId && (
            <div className="flex items-center justify-between gap-2 text-amber-300 border-b border-zinc-800 pb-2">
              <span className="font-semibold">Editando anúncio existente</span>
              <button
                type="button"
                onClick={() => {
                  setLiveEditingId(null);
                  setLiveTitle('');
                  setLiveMessage('');
                  setLiveExpiresAt('');
                  setLivePinned(false);
                }}
                className="text-zinc-400 hover:text-white"
              >
                Cancelar edição
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-zinc-400 mb-1">Etiqueta</label>
              <input
                type="text"
                maxLength={40}
                value={liveBadge}
                onChange={(e) => setLiveBadge(e.target.value)}
                placeholder="Ex: Ao Vivo, Grupo A..."
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-zinc-400 mb-1">Título do aviso ao vivo *</label>
              <input
                type="text"
                required
                maxLength={120}
                value={liveTitle}
                onChange={(e) => setLiveTitle(e.target.value)}
                placeholder="Ex: Votação do Grupo A e B já começou! Corram pra assistir"
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">Mensagem / Detalhes *</label>
            <textarea
              rows={2}
              required
              maxLength={500}
              value={liveMessage}
              onChange={(e) => setLiveMessage(e.target.value)}
              placeholder="Detalhes do aviso para aparecer no feed ao vivo..."
              className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-zinc-400 mb-1">Texto do botão (opcional)</label>
              <input
                type="text"
                maxLength={40}
                value={liveCtaLabel}
                onChange={(e) => setLiveCtaLabel(e.target.value)}
                placeholder="Ex: Votar Agora"
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Destino do botão</label>
              <select
                value={liveCtaRoute}
                onChange={(e) => setLiveCtaRoute(e.target.value)}
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              >
                <option value="/grupos">Grupos (/grupos)</option>
                <option value="/chaveamento">Chaveamento (/chaveamento)</option>
                <option value="/resultados">Resultados (/resultados)</option>
                <option value="">Sem link</option>
              </select>
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Expira em (opcional)</label>
              <input
                type="datetime-local"
                value={toDatetimeLocalValue(liveExpiresAt)}
                onChange={(e) => setLiveExpiresAt(parseDatetimeLocalInput(e.target.value).iso)}
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={livePinned}
                  onChange={(e) => setLivePinned(e.target.checked)}
                  className="accent-amber-400 w-4 h-4"
                />
                <span>Fixar</span>
              </label>
              <button
                type="submit"
                disabled={Boolean(busyAction) || !liveTitle.trim() || !liveMessage.trim()}
                className="min-h-[40px] px-4 py-2 font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm whitespace-nowrap"
              >
                {liveEditingId ? 'Salvar Edição' : 'Publicar no Feed'}
              </button>
            </div>
          </div>
        </form>

        {/* Active vs Closed Switcher */}
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setFeedFilter('active')}
            className={`px-3 py-1.5 rounded-sm font-semibold ${
              feedFilter === 'active'
                ? 'bg-zinc-100 text-zinc-950'
                : 'border border-zinc-800 text-zinc-400 hover:text-white'
            }`}
          >
            Ativos ({liveFeed.filter((i) => i.status !== 'closed').length})
          </button>
          <button
            type="button"
            onClick={() => setFeedFilter('closed')}
            className={`px-3 py-1.5 rounded-sm font-semibold ${
              feedFilter === 'closed'
                ? 'bg-zinc-100 text-zinc-950'
                : 'border border-zinc-800 text-zinc-400 hover:text-white'
            }`}
          >
            Encerrados ({liveFeed.filter((i) => i.status === 'closed').length})
          </button>
        </div>

        {liveFeed.filter((i) => (feedFilter === 'closed' ? i.status === 'closed' : i.status !== 'closed'))
          .length > 0 && (
          <div className="space-y-2.5">
            {liveFeed
              .filter((i) => (feedFilter === 'closed' ? i.status === 'closed' : i.status !== 'closed'))
              .map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 border border-zinc-800/80 bg-[#111115] rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-mono-tabular text-amber-400 uppercase">
                        {item.badge}
                      </span>
                      <span className="text-zinc-600">·</span>
                      <span className="inline-flex items-center gap-1 font-mono-tabular text-zinc-300">
                        <Heart className="w-3 h-3 text-amber-400 fill-amber-400" />
                        {item.likesCount || 0} curtidas
                      </span>
                      {item.pinned && (
                        <>
                          <span className="text-zinc-600">·</span>
                          <span className="text-amber-300 font-semibold">Fixado</span>
                        </>
                      )}
                      {item.expiresAt && (
                        <>
                          <span className="text-zinc-600">·</span>
                          <span className="text-zinc-400 font-mono-tabular">
                            Expira: {new Date(item.expiresAt).toLocaleString('pt-BR')}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="font-semibold text-white truncate">{item.title}</p>
                    {item.message && <p className="text-zinc-400 line-clamp-2">{item.message}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setLiveEditingId(item.id);
                        setLiveBadge(item.badge);
                        setLiveTitle(item.title);
                        setLiveMessage(item.message);
                        setLiveCtaLabel(item.ctaLabel || '');
                        setLiveCtaRoute(item.ctaRoute || '/grupos');
                        setLiveExpiresAt(item.expiresAt || '');
                        setLivePinned(Boolean(item.pinned));
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 border border-zinc-700 text-zinc-200 hover:border-zinc-500 rounded-sm"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>

                    {item.status === 'closed' ? (
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() =>
                          void runAction(
                            `reopen-ann-${item.id}`,
                            () => reopenLiveAnnouncement(item.id),
                            'Anúncio reaberto ao vivo!',
                          )
                        }
                        className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 border border-emerald-700/60 text-emerald-300 hover:border-emerald-500 rounded-sm"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reabrir</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runAction(
                              `pin-ann-${item.id}`,
                              () => togglePinLiveAnnouncement(item, !item.pinned),
                              item.pinned ? 'Aviso desafixado.' : 'Aviso fixado no topo do feed!',
                            )
                          }
                          className={`min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 border rounded-sm ${
                            item.pinned
                              ? 'border-amber-400/60 bg-amber-400/15 text-amber-300'
                              : 'border-zinc-700 text-zinc-300 hover:border-zinc-500'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                          <span>{item.pinned ? 'Fixado' : 'Fixar'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runAction(
                              `close-ann-${item.id}`,
                              () => closeLiveAnnouncement(item.id),
                              'Anúncio movido para encerrados.',
                            )
                          }
                          className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 border border-zinc-700 text-zinc-300 hover:border-amber-400/60 rounded-sm"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Encerrar</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          `del-ann-${item.id}`,
                          () => deleteLiveAnnouncement(item.id),
                          'Aviso removido do feed.',
                        )
                      }
                      aria-label={`Excluir ${item.title}`}
                      className="min-h-[36px] p-2 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>

      {/* LIVE CHAT MODERATION & RATE-LIMIT CONTROLS */}
      <div className="studio-panel p-6 rounded-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <MessageSquare className="w-4 h-4" />
              <span>Moderação e Limite de Tempo do Chat</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">Controle do Chat ao Vivo</h2>
            <p className="text-xs text-zinc-400">
              Ative ou desative o chat na Página Inicial, trave em modo somente leitura ou defina o
              limite de segundos entre mensagens por visitante.
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-zinc-400 shrink-0">
            {chatMessages.length} mensagens recentes
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-2">
            <p className="text-zinc-400 font-medium">Visibilidade do Chat</p>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                const nextConfig: ChampionshipConfig = {
                  ...configDraft,
                  liveChatEnabled: configDraft.liveChatEnabled === false,
                };
                setConfigDraft(nextConfig);
                void runAction(
                  'toggle-chat-enabled',
                  async () => {
                    if (isPreviewDemo) {
                      await ensureChampionshipInitialized(false, nextConfig);
                    } else {
                      await saveChampionshipConfig(nextConfig);
                    }
                  },
                  nextConfig.liveChatEnabled
                    ? 'Chat ao vivo ativado na Página Inicial.'
                    : 'Chat ao vivo desativado na Página Inicial.',
                );
              }}
              className={`w-full min-h-[42px] px-3 py-2 font-semibold rounded-sm border transition-colors ${
                configDraft.liveChatEnabled !== false
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200'
                  : 'border-zinc-700 bg-[#121216] text-zinc-300'
              }`}
            >
              {configDraft.liveChatEnabled !== false
                ? 'Chat Ativo no Site'
                : 'Chat Desativado (Clique p/ Ativar)'}
            </button>
          </div>

          <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-2">
            <p className="text-zinc-400 font-medium">Trava de Mensagens</p>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                const nextConfig: ChampionshipConfig = {
                  ...configDraft,
                  liveChatLocked: !configDraft.liveChatLocked,
                };
                setConfigDraft(nextConfig);
                void runAction(
                  'toggle-chat-locked',
                  async () => {
                    if (isPreviewDemo) {
                      await ensureChampionshipInitialized(false, nextConfig);
                    } else {
                      await saveChampionshipConfig(nextConfig);
                    }
                  },
                  nextConfig.liveChatLocked
                    ? 'Chat travado: visitantes só leem mensagens (Organizador ainda envia).'
                    : 'Chat destravado: público liberado para falar informando o nome do canal.',
                );
              }}
              className={`w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 font-semibold rounded-sm border transition-colors ${
                configDraft.liveChatLocked
                  ? 'border-amber-400/60 bg-amber-400/15 text-amber-200'
                  : 'border-zinc-700 bg-[#121216] text-zinc-200 hover:border-zinc-500'
              }`}
            >
              {configDraft.liveChatLocked ? (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>Travado (Somente Leitura)</span>
                </>
              ) : (
                <>
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Liberado para Falar</span>
                </>
              )}
            </button>
          </div>

          <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-2">
            <label htmlFor="chat-slow-select" className="block text-zinc-400 font-medium">
              Limite entre mensagens (Slow Mode)
            </label>
            <select
              id="chat-slow-select"
              disabled={Boolean(busyAction)}
              value={String(configDraft.liveChatSlowModeSeconds ?? 10)}
              onChange={(e) => {
                const sec = Number(e.target.value) || 0;
                const nextConfig: ChampionshipConfig = {
                  ...configDraft,
                  liveChatSlowModeSeconds: sec,
                };
                setConfigDraft(nextConfig);
                void runAction(
                  'save-chat-slowmode',
                  async () => {
                    if (isPreviewDemo) {
                      await ensureChampionshipInitialized(false, nextConfig);
                    } else {
                      await saveChampionshipConfig(nextConfig);
                    }
                  },
                  sec === 0
                    ? 'Chat configurado sem limite de tempo entre mensagens (Livre).'
                    : `Modo lento do chat ajustado para ${sec} segundos.`,
                );
              }}
              className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            >
              <option value="0">Sem limite (Livre)</option>
              <option value="5">5 segundos</option>
              <option value="10">10 segundos (Recomendado)</option>
              <option value="30">30 segundos</option>
              <option value="60">1 minuto (60s)</option>
              <option value="120">2 minutos (120s)</option>
              <option value="300">5 minutos (300s)</option>
            </select>
          </div>
        </div>

        {/* Moderation Message List + Clear */}
        <div className="space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-zinc-400">Moderação rápida das mensagens recentes:</p>
            {chatMessages.length > 0 &&
              (confirmClearChat ? (
                <div className="inline-flex items-center gap-2 border border-red-800/70 bg-red-950/30 px-2.5 py-1 rounded-sm">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => {
                      setConfirmClearChat(false);
                      void runAction(
                        'clear-all-chat',
                        async () => {
                          await clearAllLiveChatMessages();
                        },
                        'Todas as mensagens do chat foram limpas.',
                      );
                    }}
                    className="px-2.5 py-1 font-semibold bg-red-500 hover:bg-red-400 text-white rounded-sm"
                  >
                    Confirmar Limpeza
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(false)}
                    className="px-2 py-1 text-zinc-300"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => setConfirmClearChat(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-red-300 border border-red-900/50 hover:border-red-700 rounded-sm"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Limpar Todo o Chat</span>
                </button>
              ))}
          </div>

          {chatMessages.length > 0 ? (
            <div className="max-h-56 overflow-y-auto space-y-1.5 border border-zinc-800/80 bg-[#08080a] p-3 rounded-sm">
              {chatMessages
                .slice()
                .reverse()
                .map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#121216] border border-zinc-800/60 rounded-sm"
                  >
                    <p className="min-w-0 truncate text-zinc-200">
                      <span className="font-semibold text-amber-300">{m.channelName}:</span>{' '}
                      <span>{m.message}</span>
                    </p>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          `del-chat-${m.id}`,
                          () => deleteLiveChatMessage(m.id),
                          'Mensagem removida do chat.',
                        )
                      }
                      aria-label={`Apagar mensagem de ${m.channelName}`}
                      className="p-1 text-zinc-500 hover:text-red-400 shrink-0 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
            </div>
          ) : (
            <p className="text-zinc-500 text-xs">Nenhuma mensagem enviada no chat ainda.</p>
          )}
        </div>
      </div>

      {/* Shortcut to Dedicated Parceiros Tab */}
      <div className="studio-panel p-5 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
            <Youtube className="w-4 h-4" />
            <span>
              {(configDraft.partnerYoutubers || []).length}/16 parceiros cadastrados
            </span>
          </div>
          <p className="text-sm font-semibold text-white">
            YouTubers Parceiros & Organizador ficam na aba ao lado
          </p>
          <p className="text-xs text-zinc-400">
            Edite nomes, destaque seu canal como Organizador, puxe foto/rosto do canal e reordene a
            lista em um só lugar.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigateTab('chat')}
            className="min-h-[40px] px-4 py-2.5 text-xs font-semibold border border-zinc-700 hover:border-zinc-500 text-zinc-100 rounded-sm whitespace-nowrap"
          >
            Abrir Aba Chat →
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('settings', 'partners')}
            className="min-h-[40px] px-4 py-2.5 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap"
          >
            Parceiros em Config. Gerais →
          </button>
        </div>
      </div>
    </div>
  );
}
