import {
  ArrowDown,
  ArrowRight,
  Ban,
  Check,
  Copy,
  Crown,
  Heart,
  Lock,
  Megaphone,
  MessageCircle,
  MessageSquarePlus,
  Pencil,
  Pin,
  Send,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Trash2,
  User,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from '../context/RouterContext';
import { fetchAdminChatRoles } from '../services/adminApiClient';
import {
  clearAllLiveChatMessages,
  deleteLiveChatMessage,
  getChatSlowModeRemainingSec,
  getCommunitySnapshot,
  getSavedChatChannelProfile,
  likeLiveAnnouncement,
  saveChatChannelProfile,
  sendLiveChatMessage,
  subscribeCommunityFeed,
  type CommunityFeedSnapshot,
} from '../services/communityService';
import type {
  AuthSessionState,
  ChampionshipConfig,
  ChatRole,
  LiveAnnouncement,
  LiveChatMessage,
} from '../types/championship';
import { InlineModeratorModal } from './chat/InlineModeratorModal';
import { InlineTagManagerModal } from './chat/InlineTagManagerModal';

interface LiveCommunityDeckProps {
  config: ChampionshipConfig;
  authSession: AuthSessionState;
}

function extractHandleFromChannelName(name: string): string | null {
  const match = name.match(/@([a-zA-Z0-9._-]{2,40})/);
  if (match && match[1]) return match[1];
  return null;
}

function extractHandleFromUrl(url?: string): string | null {
  if (!url) return null;
  const match = url.match(/youtube\.com\/@([a-zA-Z0-9._-]{2,40})/i);
  if (match && match[1]) return match[1];
  return null;
}

function normalizeHandleInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const fromUrl = extractHandleFromUrl(trimmed);
  if (fromUrl) return fromUrl.slice(0, 40);
  return trimmed
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 40);
}

function buildYouTubeChannelUrl(handle: string): string {
  const clean = normalizeHandleInput(handle);
  return clean.length >= 2 ? `https://www.youtube.com/@${clean}` : '';
}

function buildYouTubeAvatarUrl(handle: string, autoEnabled: boolean): string {
  const clean = normalizeHandleInput(handle);
  if (!autoEnabled || clean.length < 2) return '';
  return `https://unavatar.io/youtube/${encodeURIComponent(clean)}?fallback=false`;
}

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

function getInitials(name: string): string {
  const clean = name.replace(/@/g, '').replace(/[()]/g, '').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function ChatHandleAvatar({
  channelName,
  channelUrl,
  avatarUrl: explicitAvatarUrl,
  autoEnabled,
  isAdminBadge,
  size = 28,
}: {
  channelName: string;
  channelUrl?: string;
  avatarUrl?: string;
  autoEnabled: boolean;
  isAdminBadge?: boolean;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  const handle = autoEnabled
    ? extractHandleFromUrl(channelUrl) || extractHandleFromChannelName(channelName)
    : null;
  const resolvedSrc =
    autoEnabled && !failed
      ? isSafeHttpUrl(explicitAvatarUrl)
        ? explicitAvatarUrl!.trim()
        : handle
          ? `https://unavatar.io/youtube/${encodeURIComponent(handle)}?fallback=false`
          : null
      : null;

  useEffect(() => {
    setFailed(false);
  }, [explicitAvatarUrl, handle]);

  return (
    <span
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-full overflow-hidden inline-flex items-center justify-center font-mono-tabular text-[10px] font-bold select-none border ${
        isAdminBadge
          ? 'border-amber-400/70 bg-amber-400/20 text-amber-200'
          : 'border-zinc-700/80 bg-zinc-900 text-zinc-300'
      }`}
      aria-hidden="true"
    >
      {resolvedSrc ? (
        <img
          src={resolvedSrc}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span>{getInitials(channelName)}</span>
      )}
    </span>
  );
}

function formatMessageTime(ts: unknown): string {
  if (!ts) return 'agora';
  const ms = typeof ts === 'string' ? Date.parse(ts) : 0;
  if (!ms || Number.isNaN(ms)) return 'agora';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function formatExpiryPt(iso: string | null | undefined): string {
  if (!iso) return 'permanente';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function sanitizeRoleColor(hex: string | undefined): string {
  return hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#fbbf24';
}

interface LikeBurstButtonProps {
  liked: boolean;
  count: number;
  burstKey: number;
  onClick: () => void;
  compact?: boolean;
}

function LikeBurstButton({ liked, count, burstKey, onClick, compact }: LikeBurstButtonProps) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.9 }}
      aria-pressed={liked}
      className={`relative ${
        compact ? 'min-h-[32px] px-2.5 text-[11px]' : 'min-h-[36px] px-3.5 text-xs'
      } inline-flex items-center gap-1.5 rounded-full font-semibold border transition-colors touch-manipulation select-none ${
        liked
          ? 'border-amber-400/70 bg-amber-400/15 text-amber-300'
          : 'border-zinc-800 bg-[#14141a] text-zinc-200 hover:border-amber-400/50 hover:text-white'
      }`}
    >
      {/* Floating heart burst particles on fresh like */}
      <AnimatePresence>
        {burstKey > 0 && liked && (
          <span
            key={burstKey}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
          >
            {[
              { x: -12, y: -18, r: -18 },
              { x: 0, y: -24, r: 0 },
              { x: 12, y: -18, r: 18 },
            ].map((p, idx) => (
              <motion.span
                key={idx}
                initial={{ opacity: 1, x: 0, y: 0, scale: 0.4, rotate: 0 }}
                animate={{ opacity: 0, x: p.x, y: p.y, scale: 1.05, rotate: p.r }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                className="absolute text-amber-400"
              >
                <Heart className="w-2.5 h-2.5 fill-amber-400" />
              </motion.span>
            ))}
          </span>
        )}
      </AnimatePresence>

      <motion.span
        key={`${liked ? 'on' : 'off'}-${burstKey}`}
        initial={burstKey > 0 ? { scale: 0.7 } : false}
        animate={{ scale: [1, 1.35, 1] }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="inline-flex"
      >
        <Heart
          className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} transition-colors ${
            liked ? 'fill-amber-400 text-amber-400' : 'text-zinc-400'
          }`}
        />
      </motion.span>
      <motion.span
        key={count}
        initial={burstKey > 0 ? { y: -4, opacity: 0.4 } : false}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.2 }}
        className="font-mono-tabular"
      >
        {count}
      </motion.span>
    </motion.button>
  );
}

export function LiveCommunityDeck({ config, authSession }: LiveCommunityDeckProps) {
  const { navigate } = useRouter();
  const [feed, setFeed] = useState<CommunityFeedSnapshot>(() => getCommunitySnapshot());
  const [annTab, setAnnTab] = useState<'active' | 'closed'>('active');
  const [mobilePane, setMobilePane] = useState<'chat' | 'announcements'>('chat');
  const [likeBursts, setLikeBursts] = useState<Record<string, number>>({});
  const [likeError, setLikeError] = useState<string | null>(null);
  const [copiedUuid, setCopiedUuid] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [adminRoles, setAdminRoles] = useState<ChatRole[]>([]);
  const [modTarget, setModTarget] = useState<LiveChatMessage | null>(null);
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);

  const [channelName, setChannelName] = useState<string>(() => {
    const saved = getSavedChatChannelProfile();
    const cleanSaved = saved.channelName.trim();
    if (cleanSaved) {
      return cleanSaved.replace(/\s*\(@[a-zA-Z0-9._-]+\)\s*$/, '').trim() || cleanSaved;
    }
    return authSession.isAdmin ? 'JP Edits' : '';
  });
  const [channelHandle, setChannelHandle] = useState<string>(() => {
    const saved = getSavedChatChannelProfile();
    const fromUrl = extractHandleFromUrl(saved.channelUrl);
    if (fromUrl) return fromUrl;
    const fromName = extractHandleFromChannelName(saved.channelName);
    if (fromName) return fromName;
    return authSession.isAdmin ? 'JPEdits00' : '';
  });
  const [messageInput, setMessageInput] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const userNearBottomRef = useRef(true);
  const adminDefaultAppliedRef = useRef(false);

  const loadAdminRoles = useCallback(async () => {
    if (!authSession.isAdmin) return;
    try {
      const roles = await fetchAdminChatRoles();
      setAdminRoles(roles);
    } catch {
      // silent fallback
    }
  }, [authSession.isAdmin]);

  useEffect(() => {
    if (!authSession.isAdmin) return;
    void loadAdminRoles();
  }, [authSession.isAdmin, loadAdminRoles]);

  useEffect(() => {
    if (!authSession.isAdmin || adminDefaultAppliedRef.current) return;
    adminDefaultAppliedRef.current = true;
    const saved = getSavedChatChannelProfile();
    if (!saved.channelName.trim() && !channelName.trim()) {
      setChannelName('JP Edits');
    }
    if (!saved.channelUrl?.trim() && !channelHandle.trim()) {
      setChannelHandle('JPEdits00');
    }
  }, [authSession.isAdmin, channelName, channelHandle]);

  useEffect(() => {
    return subscribeCommunityFeed((snap) => {
      setFeed(snap);
    });
  }, []);

  const lastMessageId =
    feed.chatMessages.length > 0 ? feed.chatMessages[feed.chatMessages.length - 1].id : '';

  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    if (userNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setShowScrollBottom(false);
    } else {
      setShowScrollBottom(true);
    }
  }, [feed.chatMessages.length, lastMessageId]);

  const effectiveSlowModeSeconds = Math.max(
    0,
    Number(feed.chatSettings.liveChatSlowModeSeconds ?? config.liveChatSlowModeSeconds ?? 0),
  );
  const canBypassSlowMode =
    authSession.isAdmin || Boolean(feed.userStatus?.permissions?.canBypassSlowMode);

  useEffect(() => {
    if (canBypassSlowMode || effectiveSlowModeSeconds <= 0) {
      setCooldownSec(0);
      return;
    }
    const tick = () => {
      setCooldownSec(getChatSlowModeRemainingSec(effectiveSlowModeSeconds));
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [effectiveSlowModeSeconds, canBypassSlowMode, feed.chatMessages.length]);

  const handleCopyUuid = () => {
    const uuid = feed.visitorUuid;
    if (!uuid) return;
    navigator.clipboard?.writeText(uuid).catch(() => undefined);
    setCopiedUuid(true);
    window.setTimeout(() => setCopiedUuid(false), 1800);
  };

  const handleLike = (ann: LiveAnnouncement) => {
    setLikeError(null);
    setLikeBursts((prev) => ({ ...prev, [ann.id]: (prev[ann.id] || 0) + 1 }));

    void likeLiveAnnouncement(ann.id).catch((err) => {
      setLikeError(
        err instanceof Error ? err.message : 'Não foi possível salvar sua curtida agora.',
      );
      window.setTimeout(() => setLikeError(null), 3200);
    });
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const draft = messageInput;
    if (!draft.trim()) return;
    const cleanName = channelName.trim();
    const cleanHandle = normalizeHandleInput(channelHandle);
    if (cleanName.length < 2) {
      setChatError('Digite seu nome (mínimo 2 letras) acima antes de enviar.');
      return;
    }
    const channelUrl = buildYouTubeChannelUrl(cleanHandle);
    const avatarUrl = buildYouTubeAvatarUrl(
      cleanHandle,
      config.chatAutoAvatarByHandle !== false,
    );
    saveChatChannelProfile({ channelName: cleanName, channelUrl });

    setChatError(null);
    setChatNotice(null);
    setMessageInput('');
    userNearBottomRef.current = true;
    setShowScrollBottom(false);
    setCooldownSec(canBypassSlowMode ? 0 : effectiveSlowModeSeconds);
    try {
      const res = await sendLiveChatMessage({
        channelName: cleanName,
        channelUrl,
        avatarUrl,
        message: draft,
        isAdmin: authSession.isAdmin,
        config,
      });
      if (res?.heldForReview) {
        setChatNotice(
          `Em revisão pelo organizador: ${res.reason || 'A moderação vai avaliar sua mensagem em breve.'}`,
        );
        window.setTimeout(() => setChatNotice(null), 9000);
      }
    } catch (err) {
      setMessageInput((cur) => (cur ? cur : draft));
      setCooldownSec(canBypassSlowMode ? 0 : getChatSlowModeRemainingSec(effectiveSlowModeSeconds));
      setChatError(err instanceof Error ? err.message : 'Falha ao enviar mensagem.');
    }
  };

  const handleClearChatFromHome = async () => {
    setClearingChat(true);
    setChatError(null);
    try {
      const removed = await clearAllLiveChatMessages();
      setConfirmClearOpen(false);
      setChatNotice(
        removed > 0
          ? `Chat limpo (${removed} mensagen${removed === 1 ? '' : 's'} removida${removed === 1 ? '' : 's'}).`
          : 'Chat limpo com sucesso.',
      );
      window.setTimeout(() => setChatNotice(null), 5000);
    } catch (err) {
      setConfirmClearOpen(false);
      setChatError(err instanceof Error ? err.message : 'Não foi possível limpar o chat agora.');
    } finally {
      setClearingChat(false);
    }
  };

  const scrollToLatest = () => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    userNearBottomRef.current = true;
    setShowScrollBottom(false);
  };

  const chatClosed =
    feed.chatSettings.liveChatEnabled === false ||
    feed.chatSettings.liveChatOpen === false ||
    config.liveChatEnabled === false ||
    config.liveChatOpen === false;
  const chatLocked = Boolean(feed.chatSettings.liveChatLocked || config.liveChatLocked);
  const canSendWhenLocked =
    authSession.isAdmin || Boolean(feed.userStatus?.permissions?.canSendWhenLocked);
  const activeMute = feed.userStatus?.activeMute || null;
  const activeBan = feed.userStatus?.activeBan || null;
  const isPunished = !authSession.isAdmin && Boolean(activeMute || activeBan);

  const canPost =
    authSession.isAdmin ||
    (!chatClosed && (!chatLocked || canSendWhenLocked) && !isPunished && cooldownSec === 0);

  const displayedAnnouncements =
    annTab === 'active' ? feed.announcements : feed.closedAnnouncements;
  const pinnedAnnouncement = useMemo(
    () => feed.announcements.find((a) => a.pinned) || feed.announcements[0] || null,
    [feed.announcements],
  );
  const likedSet = useMemo(
    () => new Set(feed.likedAnnouncementIds),
    [feed.likedAnnouncementIds],
  );
  const nameReady = channelName.trim().length >= 2;

  return (
    <section id="campjp-live-community" className="space-y-4 scroll-mt-20">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-zinc-800/80 pb-3">
        <div>
          <p className="text-xs font-mono-tabular text-amber-400">
            Comunidade · {feed.announcements.length} aviso
            {feed.announcements.length === 1 ? '' : 's'} · {feed.chatMessages.length} mensagens
          </p>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white leading-tight">
            Chat ao Vivo &amp; Avisos
          </h2>
        </div>

        {feed.visitorUuid && (
          <button
            type="button"
            onClick={handleCopyUuid}
            title="Copiar seu ID neste aparelho"
            className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 rounded-sm font-mono-tabular text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            <span>ID {feed.visitorUuid.slice(0, 8)}</span>
            {copiedUuid ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        )}
      </div>

      {/* Mobile Tab Switcher with Smooth Sliding Pill */}
      <div className="grid grid-cols-2 gap-1 p-1 border border-zinc-800 bg-[#08080a] rounded-xl lg:hidden relative">
        {(
          [
            { id: 'chat', label: 'Chat ao Vivo', icon: MessageCircle },
            { id: 'announcements', label: `Avisos (${feed.announcements.length})`, icon: Megaphone },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = mobilePane === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobilePane(tab.id)}
              className={`relative min-h-[42px] inline-flex items-center justify-center gap-1.5 text-xs font-bold rounded-lg transition-colors touch-manipulation ${
                active ? 'text-zinc-950' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="community-mobile-pane"
                  transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                  className="absolute inset-0 rounded-lg bg-amber-400"
                />
              )}
              <Icon className="w-3.5 h-3.5 shrink-0 relative z-10" />
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* MAIN: CLEAN BROADCAST CHAT */}
        <div
          className={`lg:col-span-7 studio-panel rounded-xl border border-amber-400/20 flex-col overflow-hidden min-h-[480px] max-h-[560px] relative shadow-[0_18px_48px_-32px_rgba(251,191,36,0.35)] ${
            mobilePane === 'chat' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* Top Bar */}
          <div className="px-4 py-3 border-b border-zinc-800/80 bg-[#0e0e13] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <MessageCircle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-display text-sm font-bold text-white truncate">
                Chat dos Canais
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {authSession.isAdmin && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTagModalOpen(true)}
                    className="min-h-[30px] inline-flex items-center gap-1 px-2.5 rounded-md border border-amber-400/45 bg-amber-400/12 hover:bg-amber-400/20 text-[11px] font-bold text-amber-200 transition-colors"
                  >
                    <Tag className="w-3 h-3" />
                    <span>Minha tag</span>
                  </button>
                  <button
                    type="button"
                    disabled={feed.chatMessages.length === 0 || clearingChat}
                    onClick={() => setConfirmClearOpen(true)}
                    title="Limpar todas as mensagens do chat"
                    aria-label="Limpar chat"
                    className="min-h-[30px] inline-flex items-center gap-1 px-2.5 rounded-md border border-zinc-700 bg-zinc-900/80 hover:border-red-500/50 hover:bg-red-500/15 hover:text-red-200 disabled:opacity-40 text-[11px] font-semibold text-zinc-300 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span className="hidden sm:inline">Limpar</span>
                  </button>
                </div>
              )}
              <span className="font-mono-tabular text-[11px] text-zinc-400">
                {chatClosed
                  ? 'Fechado'
                  : chatLocked
                    ? 'Leitura'
                    : effectiveSlowModeSeconds > 0
                      ? `${effectiveSlowModeSeconds}s`
                      : 'Aberto'}
              </span>
            </div>
          </div>

          {/* Pinned Announcement inside Chat */}
          <AnimatePresence initial={false}>
            {pinnedAnnouncement && (
              <motion.div
                key={pinnedAnnouncement.id}
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="px-4 py-2.5 border-b border-amber-400/25 bg-amber-400/[0.06] flex items-center justify-between gap-3 shrink-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Pin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {pinnedAnnouncement.title}
                    </p>
                    {pinnedAnnouncement.message && (
                      <p className="text-[11px] text-zinc-300 truncate">
                        {pinnedAnnouncement.message}
                      </p>
                    )}
                  </div>
                </div>
                <LikeBurstButton
                  compact
                  liked={likedSet.has(pinnedAnnouncement.id)}
                  count={pinnedAnnouncement.likesCount || 0}
                  burstKey={likeBursts[pinnedAnnouncement.id] || 0}
                  onClick={() => handleLike(pinnedAnnouncement)}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Message Feed — Clean Text Bubbles, ZERO Fake Profile Circles */}
          <div
            ref={chatScrollRef}
            onScroll={(e) => {
              const target = e.currentTarget;
              const distanceFromBottom =
                target.scrollHeight - target.scrollTop - target.clientHeight;
              const nearBottom = distanceFromBottom < 80;
              userNearBottomRef.current = nearBottom;
              setShowScrollBottom(!nearBottom);
            }}
            className="flex-1 overflow-y-auto overscroll-contain p-3.5 sm:p-4 space-y-2.5"
          >
            {chatClosed ? (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-6 space-y-2">
                <Lock className="w-6 h-6 text-zinc-600" />
                <p className="text-sm font-medium text-zinc-300">
                  O chat ao vivo está fechado pelo organizador.
                </p>
              </div>
            ) : feed.chatMessages.length > 0 ? (
              <div className="space-y-2.5">
                {feed.chatMessages.map((msg) => {
                  const isMine =
                    Boolean(feed.visitorUuid && msg.userUuid && msg.userUuid === feed.visitorUuid) ||
                    msg.id.startsWith('opt_');
                  const isOptimistic = msg.id.startsWith('opt_');
                  const roles = Array.isArray(msg.roles) ? msg.roles : [];

                  return (
                    <motion.div
                      key={msg.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      className={`flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'} ${
                        isOptimistic ? 'opacity-70' : ''
                      }`}
                    >
                      {!isMine && (
                        <ChatHandleAvatar
                          channelName={msg.channelName}
                          channelUrl={msg.channelUrl}
                          avatarUrl={msg.avatarUrl}
                          autoEnabled={config.chatAutoAvatarByHandle !== false}
                          isAdminBadge={msg.isAdminBadge}
                          size={28}
                        />
                      )}
                      <div
                        className={`max-w-[85%] sm:max-w-[78%] rounded-2xl px-3.5 py-2.5 space-y-0.5 transition-shadow ${
                          msg.isAdminBadge
                            ? 'bg-gradient-to-br from-amber-400/18 to-amber-500/8 border border-amber-400/55 shadow-[0_6px_24px_-12px_rgba(251,191,36,0.55)]'
                            : isMine
                              ? 'bg-zinc-100 text-zinc-950 shadow-sm'
                              : 'bg-[#14141b] border border-zinc-800/85 text-zinc-100 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]">
                          {msg.isAdminBadge && (
                            <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                          )}
                          <span
                            className={`font-bold truncate max-w-[180px] ${
                              msg.isAdminBadge
                                ? 'text-amber-300'
                                : isMine
                                  ? 'text-zinc-900'
                                  : 'text-amber-400'
                            }`}
                          >
                            {msg.channelName}
                          </span>
                          {(() => {
                            const msgHandle = extractHandleFromUrl(msg.channelUrl);
                            if (!msgHandle || msg.channelName.includes(`@${msgHandle}`)) return null;
                            const safeHref = isSafeHttpUrl(msg.channelUrl)
                              ? msg.channelUrl!
                              : buildYouTubeChannelUrl(msgHandle);
                            return (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`font-mono-tabular text-[10px] hover:underline truncate max-w-[120px] ${
                                  isMine && !msg.isAdminBadge
                                    ? 'text-zinc-600 hover:text-zinc-900'
                                    : 'text-zinc-400 hover:text-amber-300'
                                }`}
                              >
                                @{msgHandle}
                              </a>
                            );
                          })()}
                          {msg.isAdminBadge && (
                            <span className="font-mono-tabular text-[10px] text-amber-300/90 font-semibold">
                              · Organizador
                            </span>
                          )}
                          {roles.map((role) => (
                            <span
                              key={role.id}
                              style={{ color: sanitizeRoleColor(role.color) }}
                              className="font-mono-tabular text-[10px] font-semibold"
                            >
                              · {role.displayTag || role.name}
                            </span>
                          ))}
                          <span
                            className={`font-mono-tabular text-[10px] ml-auto pl-1 ${
                              isMine && !msg.isAdminBadge ? 'text-zinc-500' : 'text-zinc-500'
                            }`}
                          >
                            {isOptimistic ? 'enviando' : formatMessageTime(msg.createdAt)}
                          </span>
                          {authSession.isAdmin && !isOptimistic && msg.userUuid && (
                            <button
                              type="button"
                              onClick={() => setModTarget(msg)}
                              title="Histórico, mutar e tags"
                              aria-label={`Moderar ${msg.channelName}`}
                              className="text-zinc-400 hover:text-amber-300 transition-colors pl-1"
                            >
                              <ShieldAlert className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {authSession.isAdmin && !isOptimistic && (
                            <button
                              type="button"
                              onClick={() => void deleteLiveChatMessage(msg.id)}
                              aria-label={`Apagar mensagem de ${msg.channelName}`}
                              className="text-zinc-500 hover:text-red-400 transition-colors pl-1"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <p
                          className={`text-[13px] leading-relaxed break-words ${
                            isMine && !msg.isAdminBadge ? 'text-zinc-950 font-medium' : 'text-zinc-100'
                          }`}
                        >
                          {msg.message}
                        </p>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            ) : (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-6 space-y-1.5">
                <MessageCircle className="w-6 h-6 text-zinc-700" />
                <p className="text-sm font-medium text-zinc-300">
                  Mande a primeira mensagem do chat!
                </p>
                <p className="text-xs text-zinc-500">
                  Coloque o nome do seu canal abaixo e comece a conversa.
                </p>
              </div>
            )}
          </div>

          {/* Floating New Messages Button */}
          <AnimatePresence>
            {showScrollBottom && (
              <motion.button
                type="button"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                onClick={scrollToLatest}
                className="absolute bottom-[132px] left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-amber-400 text-zinc-950 text-[11px] font-bold shadow-lg inline-flex items-center gap-1 whitespace-nowrap z-10"
              >
                <ArrowDown className="w-3.5 h-3.5" />
                <span>Novas mensagens</span>
              </motion.button>
            )}
          </AnimatePresence>

          {/* Always-Clear Composer (Name input NEVER disappears while typing!) */}
          {!chatClosed && (
            <form
              onSubmit={(e) => void handleSendChat(e)}
              className="p-3.5 border-t border-zinc-800/80 bg-[#0e0e13] space-y-2.5 shrink-0"
            >
              {activeBan && !authSession.isAdmin ? (
                <div className="flex items-center gap-2 text-xs text-red-300 px-1 py-1">
                  <Ban className="w-4 h-4 shrink-0" />
                  <span>
                    Você está banido do chat ({formatExpiryPt(activeBan.expiresAt)}).
                  </span>
                </div>
              ) : activeMute && !authSession.isAdmin ? (
                <div className="flex items-center gap-2 text-xs text-amber-200 px-1 py-1">
                  <VolumeX className="w-4 h-4 shrink-0 text-amber-400" />
                  <span>
                    Você está silenciado ({formatExpiryPt(activeMute.expiresAt)}).
                  </span>
                </div>
              ) : chatLocked && !canSendWhenLocked ? (
                <div className="flex items-center gap-2 text-xs text-amber-300 px-1 py-1">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Chat temporariamente em modo somente leitura.</span>
                </div>
              ) : (
                <>
                  {/* Clear Two-Field Profile Row: Nome + @canal (live YouTube photo preview) */}
                  <div className="flex items-center gap-2">
                    <ChatHandleAvatar
                      channelName={channelName || (authSession.isAdmin ? 'JP' : '?')}
                      channelUrl={buildYouTubeChannelUrl(channelHandle)}
                      autoEnabled={config.chatAutoAvatarByHandle !== false}
                      isAdminBadge={authSession.isAdmin}
                      size={36}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 min-w-0">
                      <div className="relative min-w-0">
                        <label htmlFor="chat-channel-name-input" className="sr-only">
                          {authSession.isAdmin ? 'Nome (ORG)' : 'Seu nome'}
                        </label>
                        {authSession.isAdmin ? (
                          <Pencil className="w-3.5 h-3.5 text-amber-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        ) : (
                          <User className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        )}
                        <input
                          id="chat-channel-name-input"
                          type="text"
                          maxLength={48}
                          value={channelName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setChannelName(val);
                            saveChatChannelProfile({
                              channelName: val,
                              channelUrl: buildYouTubeChannelUrl(channelHandle),
                            });
                          }}
                          placeholder={authSession.isAdmin ? 'Nome (ex: JP Edits)' : 'Seu nome'}
                          className="w-full min-h-[38px] pl-8 pr-7 py-1.5 bg-[#16161d] border border-zinc-700/80 focus:border-amber-400 rounded-lg text-base sm:text-xs text-white placeholder:text-zinc-500 focus:outline-none transition-colors"
                        />
                        {nameReady && (
                          <Check
                            aria-label="Nome salvo"
                            className="w-3.5 h-3.5 text-emerald-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none"
                          />
                        )}
                      </div>

                      <div className="relative min-w-0">
                        <label htmlFor="chat-channel-handle-input" className="sr-only">
                          @ do canal no YouTube para carregar sua foto
                        </label>
                        <span
                          aria-hidden="true"
                          className="font-mono-tabular text-xs font-bold text-amber-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        >
                          @
                        </span>
                        <input
                          id="chat-channel-handle-input"
                          type="text"
                          maxLength={80}
                          value={channelHandle}
                          onChange={(e) => {
                            const nextHandle = normalizeHandleInput(e.target.value);
                            setChannelHandle(nextHandle);
                            saveChatChannelProfile({
                              channelName,
                              channelUrl: buildYouTubeChannelUrl(nextHandle),
                            });
                          }}
                          placeholder="seuCanal (foto do YT)"
                          title={
                            config.chatAutoAvatarByHandle === false
                              ? 'Foto automática desativada pelo organizador no momento'
                              : 'Coloque o @ do seu canal no YouTube para puxar sua foto automaticamente'
                          }
                          className="w-full min-h-[38px] pl-7 pr-8 py-1.5 bg-[#16161d] border border-zinc-700/80 focus:border-amber-400 rounded-lg text-base sm:text-xs text-white placeholder:text-zinc-500 focus:outline-none transition-colors font-mono-tabular"
                        />
                        {channelHandle && (
                          <button
                            type="button"
                            onClick={() => {
                              setChannelHandle('');
                              saveChatChannelProfile({ channelName, channelUrl: '' });
                            }}
                            aria-label="Limpar @ do canal"
                            className="w-6 h-6 rounded-md text-zinc-500 hover:text-white inline-flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Message Input + Animated Send Button */}
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={280}
                      disabled={!canPost}
                      value={messageInput}
                      onChange={(e) => setMessageInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && e.nativeEvent.isComposing) {
                          e.preventDefault();
                        }
                      }}
                      placeholder={
                        cooldownSec > 0
                          ? `Aguarde ${cooldownSec}s para enviar...`
                          : 'Escreva sua mensagem...'
                      }
                      aria-label="Sua mensagem no chat"
                      className="flex-1 min-w-0 min-h-[44px] px-4 py-2 bg-[#16161d] border border-zinc-700/80 focus:border-amber-400 rounded-full text-base sm:text-sm text-white placeholder:text-zinc-500 disabled:opacity-50 focus:outline-none transition-colors"
                    />
                    <motion.button
                      type="submit"
                      whileTap={{ scale: 0.88 }}
                      disabled={!canPost || !messageInput.trim()}
                      aria-label="Enviar mensagem"
                      className="w-11 h-11 rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-zinc-950 inline-flex items-center justify-center shrink-0 transition-colors touch-manipulation"
                    >
                      {cooldownSec > 0 ? (
                        <span className="font-mono-tabular text-xs font-bold">{cooldownSec}</span>
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                    </motion.button>
                  </div>

                  {authSession.isAdmin && (
                    <p className="text-[11px] text-amber-300/90 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Organizador verificado · Você pode editar seu nome acima quando quiser (sem limite de tempo)
                      </span>
                    </p>
                  )}

                  {chatNotice && (
                    <p className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-400/35 rounded-lg px-3 py-1.5">
                      {chatNotice}
                    </p>
                  )}
                  {chatError && <p className="text-[11px] text-red-300">{chatError}</p>}
                </>
              )}
            </form>
          )}
        </div>

        {/* SIDE: OFFICIAL ANNOUNCEMENTS */}
        <div
          className={`lg:col-span-5 studio-panel rounded-xl flex-col overflow-hidden min-h-[400px] max-h-[560px] ${
            mobilePane === 'announcements' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="px-3.5 py-3 border-b border-zinc-800/80 bg-[#0e0e13] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-xs font-bold text-white min-w-0">
              <Megaphone className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">Avisos Oficiais</span>
            </div>

            <div className="inline-flex items-center p-0.5 rounded-md border border-zinc-800 bg-[#08080a] text-[10px] sm:text-[11px]">
              <button
                type="button"
                onClick={() => setAnnTab('active')}
                className={`min-h-[28px] px-2.5 rounded-sm font-medium transition-colors whitespace-nowrap ${
                  annTab === 'active'
                    ? 'bg-zinc-100 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Ativos ({feed.announcements.length})
              </button>
              <button
                type="button"
                onClick={() => setAnnTab('closed')}
                className={`min-h-[28px] px-2.5 rounded-sm font-medium transition-colors whitespace-nowrap ${
                  annTab === 'closed'
                    ? 'bg-zinc-100 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Arquivo ({feed.closedAnnouncements.length})
              </button>
            </div>
          </div>

          <>
              {likeError && (
                <div className="px-4 py-2 bg-red-950/40 border-b border-red-900/50 text-[11px] text-red-200">
                  {likeError}
                </div>
              )}

              <div className="flex-1 overflow-y-auto overscroll-contain divide-y divide-zinc-800/75">
                {displayedAnnouncements.length > 0 ? (
                  <div>
                    {displayedAnnouncements.map((ann) => {
                      const isLiked = likedSet.has(ann.id);
                      const isClosed = ann.status === 'closed';
                      return (
                        <motion.article
                          key={ann.id}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                          className={`p-4 space-y-2.5 border-b border-zinc-800/75 last:border-b-0 ${
                            isClosed ? 'opacity-70' : ann.pinned ? 'bg-amber-400/[0.04]' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {ann.pinned && !isClosed && (
                                <Pin className="w-3 h-3 text-amber-400 shrink-0" />
                              )}
                              <span className="font-mono-tabular text-amber-400 font-semibold truncate">
                                {ann.badge || 'Aviso'}
                              </span>
                            </div>
                            <span className="font-mono-tabular text-zinc-500 shrink-0">
                              {isClosed ? 'Encerrado' : formatMessageTime(ann.createdAt)}
                            </span>
                          </div>

                          <div className="space-y-1">
                            <h3 className="font-display text-sm font-bold text-white leading-snug">
                              {ann.title}
                            </h3>
                            {ann.message && (
                              <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-line">
                                {ann.message}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <LikeBurstButton
                              liked={isLiked}
                              count={ann.likesCount || 0}
                              burstKey={likeBursts[ann.id] || 0}
                              onClick={() => handleLike(ann)}
                            />

                            {ann.ctaLabel && ann.ctaRoute && !isClosed && (
                              <button
                                type="button"
                                onClick={() => navigate(ann.ctaRoute)}
                                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 rounded-full text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 transition-colors"
                              >
                                <span>{ann.ctaLabel}</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </motion.article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center p-8 space-y-2">
                    <Megaphone className="w-6 h-6 text-zinc-700" />
                    <p className="text-xs text-zinc-400">
                      {annTab === 'active'
                        ? 'Nenhum aviso ao vivo publicado agora.'
                        : 'Nenhum aviso encerrado ainda.'}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      Novos avisos aparecem como notificação no topo da tela.
                    </p>
                  </div>
                )}
              </div>
              <div className="px-4 py-2.5 border-t border-zinc-800/80 bg-[#0b0b10] flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] text-zinc-400 truncate">
                  Sugestão ou alerta de voto?
                </span>
                <button
                  type="button"
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent('campjp:open-quick-center', {
                        detail: { tab: 'feedback' },
                      }),
                    )
                  }
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-300 hover:text-amber-200 whitespace-nowrap"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>Abrir Central</span>
                </button>
              </div>
          </>
        </div>
      </div>

      {/* Inline Admin-only Chat Moderation & Tag Modals */}
      {authSession.isAdmin && (
        <>
          <InlineModeratorModal
            target={modTarget}
            availableRoles={adminRoles}
            onClose={() => setModTarget(null)}
            onRolesChanged={() => void loadAdminRoles()}
          />
          <InlineTagManagerModal
            open={tagModalOpen}
            myUuid={feed.visitorUuid}
            myCurrentRoles={feed.userStatus?.roles || []}
            availableRoles={adminRoles}
            onClose={() => setTagModalOpen(false)}
            onRolesUpdated={loadAdminRoles}
          />
          {typeof document !== 'undefined' &&
            createPortal(
              <AnimatePresence>
                {confirmClearOpen && (
                  <motion.div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Confirmar limpeza do chat"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.14 }}
                    onClick={(e) => {
                      if (e.target === e.currentTarget && !clearingChat) {
                        setConfirmClearOpen(false);
                      }
                    }}
                    className="fixed inset-0 z-[82] bg-black/84 sm:backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
                  >
                    <motion.div
                      data-preserve-dark="true"
                      initial={{ opacity: 0, y: 12, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.97 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-[#0c0c11] text-zinc-100 p-5 space-y-4 shadow-2xl"
                    >
                      <div className="space-y-1.5">
                        <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                          <Trash2 className="w-4 h-4 text-red-400 shrink-0" />
                          <span>Limpar chat ao vivo?</span>
                        </h3>
                        <p className="text-xs text-zinc-400 leading-relaxed">
                          Isso apaga todas as {feed.chatMessages.length} mensagens visíveis para
                          todo mundo agora. Essa ação não pode ser desfeita.
                        </p>
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={clearingChat}
                          onClick={() => setConfirmClearOpen(false)}
                          className="min-h-[40px] px-4 rounded-xl border border-zinc-800 text-xs font-medium text-zinc-300 hover:text-white hover:border-zinc-600 transition-colors"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={clearingChat}
                          onClick={() => void handleClearChatFromHome()}
                          className="min-h-[40px] px-4 rounded-xl bg-red-500 hover:bg-red-400 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                        >
                          {clearingChat ? 'Limpando...' : 'Limpar tudo'}
                        </button>
                      </div>
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>,
              document.body,
            )}
        </>
      )}
    </section>
  );
}
