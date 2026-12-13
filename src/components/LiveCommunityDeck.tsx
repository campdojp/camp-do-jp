import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  Heart,
  Lock,
  Megaphone,
  MessageSquare,
  Pin,
  Send,
  ShieldCheck,
  Tag,
  Trash2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from '../context/RouterContext';
import {
  banChatUser,
  deleteLiveChatMessage,
  fetchChatCommunityState,
  getCachedLikedAnnouncementIds,
  getChatSlowModeRemainingSec,
  getSavedChatChannelProfile,
  likeLiveAnnouncement,
  muteChatUser,
  saveChatChannelProfile,
  sendLiveChatMessage,
  setUserChatRoles,
  subscribeLiveAnnouncements,
  subscribeLiveChatMessages,
  verifyLikedAnnouncementIds,
} from '../services/communityService';
import type {
  AuthSessionState,
  ChampionshipConfig,
  ChatRole,
  ChatUserRoleAssignment,
  LiveAnnouncement,
  LiveChatMessage,
  ModerationStatusSummary,
} from '../types/championship';
import {
  ChatRoleBadge,
  OrganizerRoleBadge,
  normalizeChatTargetKey,
  resolveRolesForMessage,
} from './ChatRoleBadges';

interface LiveCommunityDeckProps {
  config: ChampionshipConfig;
  authSession: AuthSessionState;
}

function formatMessageTime(ts: unknown, fallbackMs?: number): string {
  let ms = typeof fallbackMs === 'number' && fallbackMs > 0 ? fallbackMs : 0;
  if (!ms && ts) {
    if (typeof ts === 'string') {
      ms = Date.parse(ts);
    } else if (
      typeof ts === 'object' &&
      ts !== null &&
      'toDate' in ts &&
      typeof (ts as { toDate: () => Date }).toDate === 'function'
    ) {
      ms = (ts as { toDate: () => Date }).toDate().getTime();
    }
  }
  if (!ms || Number.isNaN(ms)) return 'agora';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function formatModerationExpiry(expiresAtMs: number, permanent: boolean): string {
  if (permanent) return 'Permanente';
  if (!expiresAtMs) return 'Temporário';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(expiresAtMs));
}

export function LiveCommunityDeck({ config, authSession }: LiveCommunityDeckProps) {
  const { navigate } = useRouter();
  const [announcements, setAnnouncements] = useState<LiveAnnouncement[]>([]);
  const [likedIds, setLikedIds] = useState<Set<string>>(() => getCachedLikedAnnouncementIds());
  const [likingId, setLikingId] = useState<string | null>(null);

  const [chatMessages, setChatMessages] = useState<LiveChatMessage[]>([]);
  const [roles, setRoles] = useState<ChatRole[]>([]);
  const [userRoles, setUserRoles] = useState<ChatUserRoleAssignment[]>([]);
  const [serverChatConfig, setServerChatConfig] = useState<{
    liveChatEnabled: boolean;
    liveChatLocked: boolean;
    liveChatSlowModeSeconds: number;
  } | null>(null);
  const [moderationStatus, setModerationStatus] = useState<ModerationStatusSummary>({
    muted: false,
    banned: false,
  });

  const [channelName, setChannelName] = useState<string>(() =>
    authSession.isAdmin
      ? 'JP Edits (@JPEdits00)'
      : getSavedChatChannelProfile().channelName,
  );
  const [messageInput, setMessageInput] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatSuccess, setChatSuccess] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Quick admin moderation drawer for a selected message
  const [modTargetMsg, setModTargetMsg] = useState<LiveChatMessage | null>(null);
  const [modReason, setModReason] = useState('');
  const [modDurationMin, setModDurationMin] = useState<number>(15);
  const [modPermanent, setModPermanent] = useState(false);
  const [modBusy, setModBusy] = useState(false);

  useEffect(() => {
    if (authSession.isAdmin && !channelName.trim()) {
      setChannelName('JP Edits (@JPEdits00)');
    }
  }, [authSession.isAdmin, channelName]);

  const syncCommunityState = useCallback(async () => {
    try {
      const data = await fetchChatCommunityState(channelName);
      setRoles(data.roles || []);
      setUserRoles(data.userRoles || []);
      setServerChatConfig(data.chatConfig);
      setModerationStatus(data.moderation || { muted: false, banned: false });
      if (Array.isArray(data.messages) && data.messages.length > 0) {
        setChatMessages((prev) => (prev.length === 0 ? data.messages : prev));
      }
    } catch {
      // Fallback gracefully to Firestore snapshot
    }
  }, [channelName]);

  useEffect(() => {
    const unsubAnn = subscribeLiveAnnouncements((items) => {
      setAnnouncements(items);
      if (items.length > 0) {
        void verifyLikedAnnouncementIds(items.map((i) => i.id)).then((verified) => {
          setLikedIds(new Set(verified));
        });
      }
    });

    const unsubChat = subscribeLiveChatMessages((msgs) => {
      setChatMessages(msgs);
    });

    void syncCommunityState();
    const pollId = window.setInterval(() => {
      void syncCommunityState();
    }, 15_000);

    return () => {
      unsubAnn();
      unsubChat();
      window.clearInterval(pollId);
    };
  }, [syncCommunityState]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages.length]);

  const effectiveChatEnabled =
    serverChatConfig !== null ? serverChatConfig.liveChatEnabled : config.liveChatEnabled !== false;
  const effectiveChatLocked =
    serverChatConfig !== null ? serverChatConfig.liveChatLocked : Boolean(config.liveChatLocked);
  const effectiveSlowModeSeconds =
    serverChatConfig !== null
      ? serverChatConfig.liveChatSlowModeSeconds
      : Math.max(0, Number(config.liveChatSlowModeSeconds) || 0);

  useEffect(() => {
    if (authSession.isAdmin || effectiveSlowModeSeconds <= 0) {
      setCooldownSec(0);
      return;
    }
    const tick = () => {
      setCooldownSec(getChatSlowModeRemainingSec(effectiveSlowModeSeconds));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [effectiveSlowModeSeconds, authSession.isAdmin, chatMessages.length]);

  const handleLike = async (ann: LiveAnnouncement) => {
    if (likedIds.has(ann.id) || likingId === ann.id) return;
    setLikingId(ann.id);
    setLikedIds((prev) => new Set(prev).add(ann.id));
    setAnnouncements((prev) =>
      prev.map((item) =>
        item.id === ann.id
          ? { ...item, likesCount: (item.likesCount || 0) + 1 }
          : item,
      ),
    );
    try {
      await likeLiveAnnouncement(ann.id);
    } catch {
      // Reload clean state on next snapshot if conflict
    } finally {
      setLikingId(null);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    setChatError(null);
    setChatSuccess(null);
    setSendingMsg(true);
    try {
      await sendLiveChatMessage({
        channelName,
        message: messageInput,
        isAdmin: authSession.isAdmin,
        config,
      });
      setMessageInput('');
      setChatSuccess('Mensagem enviada e salva no servidor.');
      window.setTimeout(() => setChatSuccess(null), 2500);
      setCooldownSec(authSession.isAdmin ? 0 : effectiveSlowModeSeconds);
      void syncCommunityState();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Falha ao enviar mensagem.');
      void syncCommunityState();
    } finally {
      setSendingMsg(false);
    }
  };

  const getTargetKeyForMsg = (msg: LiveChatMessage): string => {
    if (msg.senderUid) return normalizeChatTargetKey(`uid:${msg.senderUid}`);
    if (msg.senderDeviceId) return normalizeChatTargetKey(`dev:${msg.senderDeviceId}`);
    return normalizeChatTargetKey(`ch:${msg.channelName}`);
  };

  const handleQuickMute = async () => {
    if (!modTargetMsg) return;
    setModBusy(true);
    setChatError(null);
    try {
      await muteChatUser({
        targetKey: getTargetKeyForMsg(modTargetMsg),
        targetLabel: modTargetMsg.channelName,
        reason: modReason.trim() || 'Silenciado pela moderação do chat',
        permanent: modPermanent,
        durationMinutes: modDurationMin,
      });
      setChatSuccess(`${modTargetMsg.channelName} silenciado com sucesso.`);
      setModTargetMsg(null);
      setModReason('');
      await syncCommunityState();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Falha ao silenciar usuário.');
    } finally {
      setModBusy(false);
    }
  };

  const handleQuickBan = async () => {
    if (!modTargetMsg) return;
    setModBusy(true);
    setChatError(null);
    try {
      await banChatUser({
        targetKey: getTargetKeyForMsg(modTargetMsg),
        targetLabel: modTargetMsg.channelName,
        reason: modReason.trim() || 'Banido pela moderação do chat',
        permanent: modPermanent,
        durationMinutes: modDurationMin,
      });
      setChatSuccess(`${modTargetMsg.channelName} banido com sucesso.`);
      setModTargetMsg(null);
      setModReason('');
      await syncCommunityState();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Falha ao banir usuário.');
    } finally {
      setModBusy(false);
    }
  };

  const handleToggleQuickRole = async (msg: LiveChatMessage, roleId: string) => {
    const targetKey = getTargetKeyForMsg(msg);
    const currentRoles = resolveRolesForMessage(
      {
        senderDeviceId: msg.senderDeviceId,
        senderUid: msg.senderUid,
        channelName: msg.channelName,
      },
      roles,
      userRoles,
    ).map((r) => r.id);

    const nextRoleIds = currentRoles.includes(roleId)
      ? currentRoles.filter((id) => id !== roleId)
      : [...currentRoles, roleId];

    setModBusy(true);
    try {
      await setUserChatRoles({
        targetKey,
        targetLabel: msg.channelName,
        roleIds: nextRoleIds,
      });
      await syncCommunityState();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Falha ao atualizar cargos.');
    } finally {
      setModBusy(false);
    }
  };

  const chatDisabled = !effectiveChatEnabled;
  const chatLocked = effectiveChatLocked;
  const isBlockedByModeration =
    !authSession.isAdmin && (moderationStatus.banned || moderationStatus.muted);
  const canPost =
    authSession.isAdmin || (!chatDisabled && !chatLocked && !isBlockedByModeration && cooldownSec === 0);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-block w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
          <h2 className="font-display text-lg sm:text-xl font-bold text-white">
            Avisos ao Vivo &amp; Chat dos Canais
          </h2>
        </div>
        <span className="text-xs text-zinc-400">Tempo real · @JPEdits00</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* LEFT: LIVE ANNOUNCEMENTS WITH LIKES */}
        <div className="lg:col-span-6 studio-panel rounded-sm flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Megaphone className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Anúncios ao Vivo</span>
            </div>
            <span className="font-mono-tabular text-[11px] text-zinc-400">
              {announcements.length} {announcements.length === 1 ? 'aviso' : 'avisos'}
            </span>
          </div>

          <div className="p-4 sm:p-5 space-y-3 flex-1 max-h-[460px] overflow-y-auto">
            {announcements.length > 0 ? (
              announcements.map((ann) => {
                const isLiked = likedIds.has(ann.id);
                return (
                  <article
                    key={ann.id}
                    className={`border rounded-sm p-4 space-y-2.5 transition-colors ${
                      ann.pinned
                        ? 'border-amber-400/50 bg-[#14130f]'
                        : 'border-zinc-800/90 bg-[#101014]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2 min-w-0">
                        {ann.pinned && (
                          <span className="inline-flex items-center gap-1 text-amber-300 font-semibold shrink-0">
                            <Pin className="w-3 h-3" />
                            <span>Fixado</span>
                          </span>
                        )}
                        <span className="font-mono-tabular uppercase tracking-wider text-amber-400 truncate">
                          {ann.badge || 'Aviso Oficial'}
                        </span>
                      </div>
                      <span className="font-mono-tabular text-zinc-500 shrink-0">
                        {formatMessageTime(ann.createdAt)}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <h3 className="font-display text-sm sm:text-base font-bold text-white leading-snug">
                        {ann.title}
                      </h3>
                      {ann.message && (
                        <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-line">
                          {ann.message}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-zinc-800/70">
                      <button
                        type="button"
                        disabled={isLiked || likingId === ann.id}
                        onClick={() => void handleLike(ann)}
                        className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap shrink-0 ${
                          isLiked
                            ? 'border-amber-400/60 bg-amber-400/15 text-amber-300'
                            : 'border-zinc-700 bg-[#15151a] text-zinc-200 hover:border-amber-400/60 hover:text-white'
                        }`}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${isLiked ? 'fill-amber-400 text-amber-400' : ''}`}
                        />
                        <span className="font-mono-tabular">{ann.likesCount || 0}</span>
                        <span>{isLiked ? 'Curtido' : 'Curtir'}</span>
                      </button>

                      {ann.ctaLabel && ann.ctaRoute && (
                        <button
                          type="button"
                          onClick={() => navigate(ann.ctaRoute)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-zinc-950 bg-zinc-100 hover:bg-white rounded-sm transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>{ann.ctaLabel}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            ) : (
              <div className="border border-dashed border-zinc-800 bg-[#08080a] p-8 rounded-sm text-center space-y-1.5">
                <Megaphone className="w-5 h-5 text-zinc-500 mx-auto" />
                <p className="text-xs text-zinc-300 font-medium">
                  Nenhum aviso ao vivo publicado ainda
                </p>
                <p className="text-[11px] text-zinc-500">
                  Assim que a organização publicar novidades de abertura, votação ou mata-mata, elas
                  aparecem aqui em tempo real com curtidas.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: LIVE CHAT WITH ROLE BADGES & MODERATION */}
        <div className="lg:col-span-6 studio-panel rounded-sm flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <MessageSquare className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Chat ao Vivo</span>
            </div>

            <div className="flex items-center gap-2 text-[11px] font-mono-tabular">
              {chatDisabled ? (
                <span className="text-red-300">Desativado</span>
              ) : chatLocked ? (
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <Lock className="w-3 h-3" />
                  <span>Somente leitura</span>
                </span>
              ) : effectiveSlowModeSeconds > 0 ? (
                <span className="inline-flex items-center gap-1 text-zinc-400">
                  <Clock className="w-3 h-3 text-amber-400" />
                  <span>Limite {effectiveSlowModeSeconds}s</span>
                </span>
              ) : (
                <span className="text-emerald-300">Aberto</span>
              )}
            </div>
          </div>

          {/* Messages Stream */}
          <div
            ref={chatScrollRef}
            className="p-4 space-y-2.5 flex-1 min-h-[250px] max-h-[340px] overflow-y-auto bg-[#08080a]"
          >
            {chatDisabled ? (
              <div className="h-full min-h-[210px] flex flex-col items-center justify-center text-center px-4 space-y-1.5">
                <Lock className="w-5 h-5 text-zinc-500" />
                <p className="text-xs font-medium text-zinc-300">
                  O chat ao vivo está pausado pelo organizador.
                </p>
              </div>
            ) : chatMessages.length > 0 ? (
              chatMessages.map((msg) => {
                const msgRoles = resolveRolesForMessage(
                  {
                    senderDeviceId: msg.senderDeviceId,
                    senderUid: msg.senderUid,
                    channelName: msg.channelName,
                  },
                  roles,
                  userRoles,
                );
                return (
                  <div
                    key={msg.id}
                    className={`px-3 py-2 rounded-sm border text-xs flex items-start justify-between gap-2 ${
                      msg.isAdminBadge
                        ? 'border-amber-400/45 bg-amber-500/10'
                        : 'border-zinc-800/70 bg-[#111115]'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {msg.isAdminBadge && <OrganizerRoleBadge />}
                        {msgRoles.map((role) => (
                          <ChatRoleBadge key={role.id} role={role} />
                        ))}
                        <span
                          className={`font-semibold truncate ${
                            msg.isAdminBadge ? 'text-amber-300' : 'text-white'
                          }`}
                        >
                          {msg.channelName}
                        </span>
                        <span className="font-mono-tabular text-zinc-500">
                          · {formatMessageTime(msg.createdAt, msg.createdAtMs)}
                        </span>
                      </div>
                      <p className="text-zinc-200 leading-relaxed break-words">{msg.message}</p>
                    </div>

                    {authSession.isAdmin && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setModTargetMsg(modTargetMsg?.id === msg.id ? null : msg);
                            setModReason('');
                          }}
                          aria-label={`Moderar ${msg.channelName}`}
                          title="Moderar / Cargos"
                          className="p-1.5 text-zinc-500 hover:text-amber-300 shrink-0"
                        >
                          <Tag className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteLiveChatMessage(msg.id)}
                          aria-label={`Remover mensagem de ${msg.channelName}`}
                          title="Apagar mensagem"
                          className="p-1.5 text-zinc-500 hover:text-red-400 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="h-full min-h-[210px] flex flex-col items-center justify-center text-center px-4 space-y-1">
                <MessageSquare className="w-5 h-5 text-zinc-600" />
                <p className="text-xs text-zinc-400">
                  Seja o primeiro a mandar mensagem com o nome do seu canal!
                </p>
              </div>
            )}
          </div>

          {/* Quick Inline Admin Moderation Drawer */}
          {authSession.isAdmin && modTargetMsg && (
            <div className="p-3 border-t border-amber-500/40 bg-[#14120c] text-xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-amber-300 truncate">
                  Moderação rápida: {modTargetMsg.channelName}
                </span>
                <button
                  type="button"
                  onClick={() => setModTargetMsg(null)}
                  className="p-1 text-zinc-400 hover:text-white"
                  aria-label="Fechar moderação rápida"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {roles.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] text-zinc-400">Cargos decorativos (clique para alternar):</p>
                  <div className="flex flex-wrap gap-1.5">
                    {roles.map((r) => {
                      const assigned = resolveRolesForMessage(
                        {
                          senderDeviceId: modTargetMsg.senderDeviceId,
                          senderUid: modTargetMsg.senderUid,
                          channelName: modTargetMsg.channelName,
                        },
                        roles,
                        userRoles,
                      ).some((ar) => ar.id === r.id);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          disabled={modBusy}
                          onClick={() => void handleToggleQuickRole(modTargetMsg, r.id)}
                          className={`px-2 py-1 rounded-sm border text-[11px] transition-opacity ${
                            assigned ? 'opacity-100 ring-1 ring-white/40' : 'opacity-55 hover:opacity-90'
                          }`}
                          style={{
                            color: r.color,
                            backgroundColor: `${r.color}20`,
                            borderColor: `${r.color}70`,
                          }}
                        >
                          {assigned ? '✓ ' : '+ '}
                          {r.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={modReason}
                  onChange={(e) => setModReason(e.target.value)}
                  placeholder="Motivo da punição (opcional)"
                  className="sm:col-span-6 px-2.5 py-1.5 bg-[#0d0d11] border border-zinc-800 rounded-sm text-white placeholder:text-zinc-500"
                />
                <select
                  value={modPermanent ? 'perm' : String(modDurationMin)}
                  onChange={(e) => {
                    if (e.target.value === 'perm') {
                      setModPermanent(true);
                    } else {
                      setModPermanent(false);
                      setModDurationMin(Number(e.target.value) || 15);
                    }
                  }}
                  className="sm:col-span-3 px-2 py-1.5 bg-[#0d0d11] border border-zinc-800 rounded-sm text-white"
                >
                  <option value="5">5 min</option>
                  <option value="15">15 min</option>
                  <option value="60">1 hora</option>
                  <option value="1440">24 horas</option>
                  <option value="perm">Permanente</option>
                </select>
                <div className="sm:col-span-3 flex gap-1.5">
                  <button
                    type="button"
                    disabled={modBusy}
                    onClick={() => void handleQuickMute()}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 rounded-sm"
                  >
                    <VolumeX className="w-3 h-3" />
                    <span>Mutar</span>
                  </button>
                  <button
                    type="button"
                    disabled={modBusy}
                    onClick={() => void handleQuickBan()}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 bg-red-500/20 hover:bg-red-500/30 border border-red-400/50 text-red-200 rounded-sm"
                  >
                    <Ban className="w-3 h-3" />
                    <span>Banir</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Composer */}
          {!chatDisabled && (
            <form
              onSubmit={(e) => void handleSendChat(e)}
              className="p-3.5 sm:p-4 border-t border-zinc-800/80 bg-[#0d0d11] space-y-2.5 text-xs"
            >
              {!authSession.isAdmin && moderationStatus.banned && moderationStatus.banRecord ? (
                <div className="flex items-start gap-2 text-red-300 bg-red-950/30 border border-red-900/50 p-2.5 rounded-sm">
                  <Ban className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      Você está banido ({formatModerationExpiry(moderationStatus.banRecord.expiresAtMs, moderationStatus.banRecord.permanent)}).
                    </p>
                    <p className="text-[11px] text-red-200/80">
                      Motivo: {moderationStatus.banRecord.reason}
                    </p>
                  </div>
                </div>
              ) : !authSession.isAdmin && moderationStatus.muted && moderationStatus.muteRecord ? (
                <div className="flex items-start gap-2 text-amber-300 bg-amber-950/30 border border-amber-900/50 p-2.5 rounded-sm">
                  <VolumeX className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      Você está silenciado ({formatModerationExpiry(moderationStatus.muteRecord.expiresAtMs, moderationStatus.muteRecord.permanent)}).
                    </p>
                    <p className="text-[11px] text-amber-200/80">
                      Motivo: {moderationStatus.muteRecord.reason}
                    </p>
                  </div>
                </div>
              ) : chatLocked && !authSession.isAdmin ? (
                <div className="flex items-center gap-2 text-amber-300 py-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Chat temporariamente em modo somente leitura pelo organizador @JPEdits00.
                  </span>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5">
                      <label htmlFor="live-chat-channel" className="sr-only">
                        Nome do seu Canal
                      </label>
                      <input
                        id="live-chat-channel"
                        type="text"
                        maxLength={50}
                        value={channelName}
                        onChange={(e) => {
                          setChannelName(e.target.value);
                          saveChatChannelProfile({ channelName: e.target.value });
                        }}
                        placeholder="Nome do seu canal (ex: @SeuCanal)"
                        className="w-full min-h-[42px] px-3 py-2 bg-[#141419] border border-zinc-800 focus:border-amber-400/60 rounded-sm text-white placeholder:text-zinc-500"
                      />
                    </div>
                    <div className="sm:col-span-7 flex gap-2">
                      <label htmlFor="live-chat-msg" className="sr-only">
                        Sua mensagem
                      </label>
                      <input
                        id="live-chat-msg"
                        type="text"
                        maxLength={280}
                        disabled={!canPost || sendingMsg}
                        value={messageInput}
                        onChange={(e) => setMessageInput(e.target.value)}
                        placeholder={
                          cooldownSec > 0
                            ? `Aguarde ${cooldownSec}s...`
                            : 'Escreva sua mensagem no chat...'
                        }
                        className="flex-1 min-w-0 min-h-[42px] px-3 py-2 bg-[#141419] border border-zinc-800 focus:border-amber-400/60 rounded-sm text-white placeholder:text-zinc-500 disabled:opacity-50"
                      />
                      <button
                        type="submit"
                        disabled={!canPost || sendingMsg || !messageInput.trim()}
                        aria-label="Enviar mensagem no chat"
                        className="min-h-[42px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm transition-colors whitespace-nowrap shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">
                          {cooldownSec > 0 ? `${cooldownSec}s` : 'Enviar'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {authSession.isAdmin && (
                    <p className="text-[11px] text-amber-300 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>Enviando com selo oficial de Organizador (sem limite de tempo).</span>
                    </p>
                  )}

                  {chatSuccess && (
                    <p className="text-[11px] text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{chatSuccess}</span>
                    </p>
                  )}

                  {chatError && <p className="text-[11px] text-red-300">{chatError}</p>}
                </>
              )}
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
