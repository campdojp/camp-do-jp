import {
  ArrowRight,
  Ban,
  Check,
  Clock,
  Copy,
  Crown,
  Heart,
  Lock,
  Megaphone,
  MessageSquare,
  Pin,
  Send,
  ShieldCheck,
  Trash2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from '../context/RouterContext';
import {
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
  LiveAnnouncement,
} from '../types/championship';

interface LiveCommunityDeckProps {
  config: ChampionshipConfig;
  authSession: AuthSessionState;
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

export function LiveCommunityDeck({ config, authSession }: LiveCommunityDeckProps) {
  const { navigate } = useRouter();
  const [feed, setFeed] = useState<CommunityFeedSnapshot>(() => getCommunitySnapshot());
  const [annTab, setAnnTab] = useState<'active' | 'closed'>('active');
  const [likingId, setLikingId] = useState<string | null>(null);
  const [copiedUuid, setCopiedUuid] = useState(false);

  const [channelName, setChannelName] = useState<string>(() =>
    authSession.isAdmin
      ? 'JP Edits (@JPEdits00)'
      : getSavedChatChannelProfile().channelName,
  );
  const [messageInput, setMessageInput] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (authSession.isAdmin && !channelName.trim()) {
      setChannelName('JP Edits (@JPEdits00)');
    }
  }, [authSession.isAdmin, channelName]);

  useEffect(() => {
    return subscribeCommunityFeed((snap) => {
      setFeed(snap);
    });
  }, []);

  const lastMessageId =
    feed.chatMessages.length > 0 ? feed.chatMessages[feed.chatMessages.length - 1].id : '';

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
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
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [effectiveSlowModeSeconds, canBypassSlowMode, feed.chatMessages.length]);

  const handleCopyUuid = () => {
    const uuid = feed.visitorUuid;
    if (!uuid) return;
    navigator.clipboard?.writeText(uuid).catch(() => undefined);
    setCopiedUuid(true);
    window.setTimeout(() => setCopiedUuid(false), 1800);
  };

  const handleLike = async (ann: LiveAnnouncement) => {
    if (likingId === ann.id) return;
    setLikingId(ann.id);
    try {
      await likeLiveAnnouncement(ann.id);
    } catch {
      // Ignored — next feed refresh preserves server state
    } finally {
      setLikingId(null);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const draft = messageInput;
    if (!draft.trim()) return;
    if (channelName.trim().length < 2) {
      setChatError('Informe o nome do seu canal (mínimo 2 caracteres) para falar no chat.');
      return;
    }
    setChatError(null);
    setMessageInput('');
    setCooldownSec(canBypassSlowMode ? 0 : effectiveSlowModeSeconds);
    try {
      await sendLiveChatMessage({
        channelName,
        message: draft,
        isAdmin: authSession.isAdmin,
        config,
      });
    } catch (err) {
      setMessageInput((cur) => (cur ? cur : draft));
      setCooldownSec(canBypassSlowMode ? 0 : getChatSlowModeRemainingSec(effectiveSlowModeSeconds));
      setChatError(err instanceof Error ? err.message : 'Falha ao enviar mensagem.');
    }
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
  const likedSet = new Set(feed.likedAnnouncementIds);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Status ao vivo"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('campjp:theme-secret', {
                  detail: { theme: 'esmeralda', source: 'community-live-dot' },
                }),
              )
            }
            className="p-1.5 -m-1.5 inline-flex items-center justify-center rounded-full cursor-default"
          >
            <span className="inline-block w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
          </button>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white">
            Avisos ao Vivo &amp; Chat dos Canais
          </h2>
        </div>

        <div className="flex items-center gap-3 text-xs text-zinc-400">
          {feed.visitorUuid && (
            <button
              type="button"
              onClick={handleCopyUuid}
              title="Seu ID persistente neste dispositivo"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 rounded-sm font-mono-tabular text-[11px] text-zinc-300"
            >
              <span>ID: {feed.visitorUuid.slice(0, 10)}</span>
              {copiedUuid ? (
                <Check className="w-3 h-3 text-emerald-400" />
              ) : (
                <Copy className="w-3 h-3 text-zinc-500" />
              )}
            </button>
          )}
          <span className="hidden sm:inline">@JPEdits00</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* LEFT: LIVE ANNOUNCEMENTS WITH HISTORY & LIKES */}
        <div className="lg:col-span-6 studio-panel rounded-sm flex flex-col">
          <div className="px-4 sm:px-5 py-3 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Megaphone className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Anúncios ao Vivo</span>
            </div>

            <div className="inline-flex items-center p-0.5 border border-zinc-800 bg-[#08080a] rounded-sm text-[11px]">
              <button
                type="button"
                onClick={() => setAnnTab('active')}
                className={`px-2.5 py-1 rounded-sm font-medium transition-colors ${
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
                className={`px-2.5 py-1 rounded-sm font-medium transition-colors ${
                  annTab === 'closed'
                    ? 'bg-zinc-100 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Encerrados ({feed.closedAnnouncements.length})
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-3 flex-1 max-h-[460px] overflow-y-auto">
            {displayedAnnouncements.length > 0 ? (
              displayedAnnouncements.map((ann) => {
                const isLiked = likedSet.has(ann.id);
                const isClosed = ann.status === 'closed';
                return (
                  <article
                    key={ann.id}
                    className={`border rounded-sm p-4 space-y-2.5 transition-colors ${
                      isClosed
                        ? 'border-zinc-800/60 bg-[#0b0b0e] opacity-80'
                        : ann.pinned
                          ? 'border-amber-400/50 bg-[#14130f]'
                          : 'border-zinc-800/90 bg-[#101014]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2 min-w-0">
                        {ann.pinned && !isClosed && (
                          <span className="inline-flex items-center gap-1 text-amber-300 font-semibold shrink-0">
                            <Pin className="w-3 h-3" />
                            <span>Fixado</span>
                          </span>
                        )}
                        <span className="font-mono-tabular uppercase tracking-wider text-amber-400 truncate">
                          {ann.badge || 'Aviso Oficial'}
                        </span>
                        {isClosed && (
                          <span className="font-mono-tabular text-[10px] text-zinc-500">
                            · Encerrado
                          </span>
                        )}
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
                        disabled={likingId === ann.id}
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

                      {ann.ctaLabel && ann.ctaRoute && !isClosed && (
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
                  {annTab === 'active'
                    ? 'Nenhum aviso ao vivo ativo no momento'
                    : 'Nenhum anúncio no histórico encerrado'}
                </p>
                <p className="text-[11px] text-zinc-500">
                  {annTab === 'active'
                    ? 'Assim que a organização publicar novidades de abertura, votação ou mata-mata, elas aparecem aqui.'
                    : 'Anúncios encerrados ou expirados ficam salvos aqui para consulta.'}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: LIVE CHAT WITH ROLES, MODERATION & PERSISTENT UUID */}
        <div className="lg:col-span-6 studio-panel rounded-sm flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <MessageSquare className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Chat ao Vivo</span>
            </div>

            <div className="flex items-center gap-2 text-[11px] font-mono-tabular">
              {chatClosed ? (
                <span className="text-red-300">Chat Fechado</span>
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

          <div
            ref={chatScrollRef}
            className="p-4 space-y-2.5 flex-1 min-h-[250px] max-h-[340px] overflow-y-auto bg-[#08080a]"
          >
            {chatClosed ? (
              <div className="h-full min-h-[210px] flex flex-col items-center justify-center text-center px-4 space-y-1.5">
                <Lock className="w-5 h-5 text-zinc-500" />
                <p className="text-xs font-medium text-zinc-300">
                  O chat ao vivo está fechado no momento pelo organizador.
                </p>
              </div>
            ) : feed.chatMessages.length > 0 ? (
              feed.chatMessages.map((msg) => {
                const roles = Array.isArray(msg.roles) ? msg.roles : [];
                const isOptimistic = msg.id.startsWith('opt_');
                return (
                  <div
                    key={msg.id}
                    className={`px-3 py-2 rounded-sm border text-xs flex items-start justify-between gap-2 transition-opacity ${
                      isOptimistic ? 'opacity-80' : ''
                    } ${
                      msg.isAdminBadge
                        ? 'border-amber-400/45 bg-amber-500/10'
                        : 'border-zinc-800/70 bg-[#111115]'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {msg.isAdminBadge && (
                          <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                        )}
                        <span
                          className={`font-semibold truncate ${
                            msg.isAdminBadge ? 'text-amber-300' : 'text-white'
                          }`}
                        >
                          {msg.channelName}
                        </span>
                        {msg.isAdminBadge && (
                          <span className="font-mono-tabular text-[10px] text-amber-400">
                            [Organizador]
                          </span>
                        )}
                        {roles.map((role) => {
                          const c = sanitizeRoleColor(role.color);
                          return (
                            <span
                              key={role.id}
                              style={{
                                color: c,
                                borderColor: `${c}66`,
                                backgroundColor: `${c}18`,
                              }}
                              className="px-1.5 py-0.5 border rounded-sm font-mono-tabular text-[10px] font-semibold leading-none"
                            >
                              {role.displayTag || role.name}
                            </span>
                          );
                        })}
                        <span className="font-mono-tabular text-zinc-500">
                          · {isOptimistic ? 'enviando...' : formatMessageTime(msg.createdAt)}
                        </span>
                      </div>
                      <p className="text-zinc-200 leading-relaxed break-words">{msg.message}</p>
                    </div>

                    {authSession.isAdmin && !isOptimistic && (
                      <button
                        type="button"
                        onClick={() => void deleteLiveChatMessage(msg.id)}
                        aria-label={`Remover mensagem de ${msg.channelName}`}
                        title="Apagar mensagem"
                        className="p-1.5 text-zinc-500 hover:text-red-400 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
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

          {!chatClosed && (
            <form
              onSubmit={(e) => void handleSendChat(e)}
              className="p-3.5 sm:p-4 border-t border-zinc-800/80 bg-[#0d0d11] space-y-2.5 text-xs"
            >
              {activeBan && !authSession.isAdmin ? (
                <div className="flex items-start gap-2 text-red-300 bg-red-950/30 border border-red-900/50 rounded-sm p-2.5">
                  <Ban className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      Você está banido do chat ({formatExpiryPt(activeBan.expiresAt)}).
                    </p>
                    {activeBan.reason && (
                      <p className="text-[11px] text-red-200/80">Motivo: {activeBan.reason}</p>
                    )}
                  </div>
                </div>
              ) : activeMute && !authSession.isAdmin ? (
                <div className="flex items-start gap-2 text-amber-200 bg-amber-500/10 border border-amber-500/35 rounded-sm p-2.5">
                  <VolumeX className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      Você está silenciado (mute) ({formatExpiryPt(activeMute.expiresAt)}).
                    </p>
                    {activeMute.reason && (
                      <p className="text-[11px] text-amber-200/80">Motivo: {activeMute.reason}</p>
                    )}
                  </div>
                </div>
              ) : chatLocked && !canSendWhenLocked ? (
                <div className="flex items-center gap-2 text-amber-300 py-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Chat temporariamente em modo somente leitura pelo organizador @JPEdits00.
                  </span>
                </div>
              ) : (
                <>
                  {feed.userStatus && feed.userStatus.roles.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                      <span>Seus cargos:</span>
                      {feed.userStatus.roles.map((r) => {
                        const c = sanitizeRoleColor(r.color);
                        return (
                          <span
                            key={r.id}
                            style={{ color: c, borderColor: `${c}66`, backgroundColor: `${c}18` }}
                            className="px-1.5 py-0.5 border rounded-sm font-mono-tabular text-[10px] font-semibold"
                          >
                            {r.displayTag || r.name}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5">
                      <label htmlFor="live-chat-channel" className="sr-only">
                        Nome do seu Canal
                      </label>
                      <input
                        id="live-chat-channel"
                        type="text"
                        maxLength={48}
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
                        disabled={!canPost}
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
                        disabled={!canPost || !messageInput.trim()}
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
