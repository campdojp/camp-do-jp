import {
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  MessageSquare,
  Send,
  ShieldAlert,
  Timer,
  Trash2,
  Unlock,
  UserSearch,
  VolumeX,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { adminAction } from '../../services/adminApiClient';
import { saveChampionshipConfig } from '../../services/championshipService';
import {
  clearAllLiveChatMessages,
  deleteLiveChatMessage,
  getSavedChatChannelProfile,
  saveChatChannelProfile,
} from '../../services/communityService';
import type {
  ChampionshipConfig,
  ChatRole,
  LiveChatMessage,
} from '../../types/championship';
import { type AdminActionRunner, formatTimestamp } from './adminUtils';

interface AdminChatTabProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  chatMessages: LiveChatMessage[];
  chatRoles: ChatRole[];
  busyAction: string | null;
  runAction: AdminActionRunner;
  onInspectUser: (userUuid: string) => void;
}

export function AdminChatTab({
  configDraft,
  setConfigDraft,
  chatMessages,
  busyAction,
  runAction,
  onInspectUser,
}: AdminChatTabProps) {
  const [adminChannelName, setAdminChannelName] = useState(
    () => getSavedChatChannelProfile().channelName.trim() || 'JP Edits (@JPEdits00)',
  );
  const [adminMessageText, setAdminMessageText] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [showDeleted, setShowDeleted] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const chatEnabled = configDraft.liveChatEnabled !== false;
  const chatOpen = configDraft.liveChatOpen !== false;
  const chatLocked = Boolean(configDraft.liveChatLocked);
  const slowModeSeconds = Number(configDraft.liveChatSlowModeSeconds ?? 10);
  const autoAvatarByHandle = configDraft.chatAutoAvatarByHandle !== false;

  const filteredMessages = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return chatMessages
      .filter((m) => {
        if (!showDeleted && m.deletedAt) return false;
        if (!q) return true;
        return (
          m.channelName.toLowerCase().includes(q) ||
          m.message.toLowerCase().includes(q) ||
          (m.userUuid || '').toLowerCase().includes(q)
        );
      })
      .slice()
      .reverse();
  }, [chatMessages, searchFilter, showDeleted]);

  const updateChatConfig = (patch: Partial<ChampionshipConfig>, label: string, key: string) => {
    const nextConfig: ChampionshipConfig = {
      ...configDraft,
      ...patch,
    };
    setConfigDraft(nextConfig);
    void runAction(
      key,
      async () => {
        await saveChampionshipConfig(nextConfig);
      },
      label,
    );
  };

  const handleSendAdminMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMsg = adminMessageText.trim();
    if (!cleanMsg) return;
    void runAction(
      'post-admin-chat',
      async () => {
        await adminAction('post-admin-chat-message', {
          channelName: adminChannelName.trim() || 'JP Edits',
          message: cleanMsg,
        });
        setAdminMessageText('');
      },
      'Mensagem oficial enviada no chat ao vivo.',
    );
  };

  return (
    <div className="space-y-6">
      {/* Header + 4 Core Chat Controls */}
      <div className="studio-panel-accent p-5 sm:p-6 rounded-xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <MessageSquare className="w-4 h-4" />
              <span>Chat ao Vivo · Controles, Modo Lento e Moderação</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">Gerenciamento do Chat</h2>
            <p className="text-xs text-zinc-400">
              Abra, feche, trave em modo somente leitura, ajuste o intervalo entre mensagens e
              modere ou envie mensagens oficiais da organização.
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-zinc-400 shrink-0">
            {chatMessages.filter((m) => !m.deletedAt).length} ativas · {chatMessages.length} total
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
          {/* Visível no Site */}
          <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-2">
            <p className="text-zinc-400 font-medium">Exibição no Site</p>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() =>
                updateChatConfig(
                  { liveChatEnabled: !chatEnabled },
                  !chatEnabled
                    ? 'Bloco do chat ativado na página inicial.'
                    : 'Bloco do chat ocultado da página inicial.',
                  'chat-toggle-enabled',
                )
              }
              className={`w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 font-semibold rounded-sm border transition-colors ${
                chatEnabled
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200'
                  : 'border-zinc-700 bg-[#121216] text-zinc-300'
              }`}
            >
              {chatEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{chatEnabled ? 'Visível na Home' : 'Oculto na Home'}</span>
            </button>
          </div>

          {/* Aberto / Fechado */}
          <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-2">
            <p className="text-zinc-400 font-medium">Estado da Sala</p>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() =>
                updateChatConfig(
                  { liveChatOpen: !chatOpen },
                  !chatOpen ? 'Chat reaberto ao público.' : 'Chat fechado para novos envios.',
                  'chat-toggle-open',
                )
              }
              className={`w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 font-semibold rounded-sm border transition-colors ${
                chatOpen
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200'
                  : 'border-red-900/60 bg-red-950/25 text-red-200'
              }`}
            >
              {chatOpen ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" />
              )}
              <span>{chatOpen ? 'Chat Aberto' : 'Chat Fechado'}</span>
            </button>
          </div>

          {/* Somente Leitura (Locked) */}
          <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-2">
            <p className="text-zinc-400 font-medium">Trava (Cargos / Admin)</p>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() =>
                updateChatConfig(
                  { liveChatLocked: !chatLocked },
                  !chatLocked
                    ? 'Chat travado: apenas admins e cargos com permissão enviam.'
                    : 'Chat destravado para todos os visitantes.',
                  'chat-toggle-locked',
                )
              }
              className={`w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 font-semibold rounded-sm border transition-colors ${
                chatLocked
                  ? 'border-amber-400/60 bg-amber-400/15 text-amber-200'
                  : 'border-zinc-700 bg-[#121216] text-zinc-200'
              }`}
            >
              {chatLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{chatLocked ? 'Somente Leitura' : 'Livre para Todos'}</span>
            </button>
          </div>

          {/* Slow Mode */}
          <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-2">
            <label htmlFor="admin-chat-slowmode" className="flex items-center gap-1.5 text-zinc-400 font-medium">
              <Timer className="w-3.5 h-3.5 text-amber-400" />
              <span>Modo Lento (Slow Mode)</span>
            </label>
            <select
              id="admin-chat-slowmode"
              disabled={Boolean(busyAction)}
              value={String(slowModeSeconds)}
              onChange={(e) => {
                const sec = Number(e.target.value) || 0;
                updateChatConfig(
                  { liveChatSlowModeSeconds: sec },
                  sec === 0
                    ? 'Chat configurado sem intervalo mínimo.'
                    : `Modo lento ajustado para ${sec}s.`,
                  'chat-slowmode',
                );
              }}
              className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            >
              <option value="0">Sem limite (Livre)</option>
              <option value="5">5 segundos</option>
              <option value="10">10 segundos (Padrão)</option>
              <option value="20">20 segundos</option>
              <option value="30">30 segundos</option>
              <option value="60">1 minuto (60s)</option>
              <option value="120">2 minutos (120s)</option>
              <option value="300">5 minutos (300s)</option>
            </select>
          </div>
        </div>

        {/* Foto automática pelo @ do canal */}
        <div className="rounded-xl border border-zinc-800 bg-[#08080a] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <p className="text-xs font-semibold text-white">Foto de perfil automática pelo @ do canal</p>
            <p className="text-[11px] text-zinc-400">
              Quando ativado, quem digitar @canal no chat exibe a foto real do YouTube. Desative para mostrar apenas iniciais.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoAvatarByHandle}
            disabled={Boolean(busyAction)}
            onClick={() =>
              updateChatConfig(
                { chatAutoAvatarByHandle: !autoAvatarByHandle },
                !autoAvatarByHandle
                  ? 'Foto automática pelo @ ativada no chat!'
                  : 'Foto automática pelo @ desativada no chat.',
                'chat-toggle-avatar',
              )
            }
            className={`w-12 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
              autoAvatarByHandle ? 'bg-amber-400 justify-end' : 'bg-zinc-700 justify-start'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-zinc-950 shadow-sm" />
          </button>
        </div>
      </div>

      {/* Send Official Admin Message */}
      <form onSubmit={handleSendAdminMessage} className="studio-panel p-5 rounded-xl space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-white">Enviar Mensagem Oficial no Chat</p>
          <span className="text-[11px] text-amber-300/90">
            Nome sincronizado com o chat público
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <input
            type="text"
            maxLength={48}
            value={adminChannelName}
            onChange={(e) => {
              const val = e.target.value;
              setAdminChannelName(val);
              saveChatChannelProfile({ channelName: val });
            }}
            placeholder="Nome exibido (ex: JP Edits)"
            className="sm:col-span-3 min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 focus:border-amber-400 rounded-lg text-base sm:text-xs text-white focus:outline-none transition-colors"
          />
          <input
            type="text"
            maxLength={280}
            value={adminMessageText}
            onChange={(e) => setAdminMessageText(e.target.value)}
            placeholder="Escreva um recado oficial com selo de Organização..."
            className="sm:col-span-7 min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 focus:border-amber-400 rounded-lg text-base sm:text-xs text-white focus:outline-none transition-colors"
          />
          <button
            type="submit"
            disabled={Boolean(busyAction) || !adminMessageText.trim()}
            className="sm:col-span-2 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-lg disabled:opacity-45 shadow-[0_8px_22px_-10px_rgba(251,191,36,0.65)] transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Enviar</span>
          </button>
        </div>
      </form>

      {/* Live Stream + Quick Moderation */}
      <div className="studio-panel p-5 sm:p-6 rounded-xl space-y-4 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <input
              type="search"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Filtrar por nome, mensagem ou UUID..."
              className="w-full sm:w-72 min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
            <label className="inline-flex items-center gap-2 text-zinc-400 cursor-pointer">
              <input
                type="checkbox"
                checked={showDeleted}
                onChange={(e) => setShowDeleted(e.target.checked)}
                className="accent-amber-400 w-4 h-4"
              />
              <span>Mostrar apagadas</span>
            </label>
          </div>

          {chatMessages.length > 0 &&
            (confirmClearAll ? (
              <div className="inline-flex items-center gap-2 border border-red-800/70 bg-red-950/30 px-2.5 py-1.5 rounded-sm">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => {
                    setConfirmClearAll(false);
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
                  onClick={() => setConfirmClearAll(false)}
                  className="px-2 py-1 text-zinc-300"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => setConfirmClearAll(true)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-red-300 border border-red-900/60 hover:border-red-600 rounded-sm shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Limpar Todo o Chat</span>
              </button>
            ))}
        </div>

        {filteredMessages.length === 0 ? (
          <p className="text-zinc-500 py-6 text-center">Nenhuma mensagem encontrada neste filtro.</p>
        ) : (
          <div className="max-h-[480px] overflow-y-auto space-y-2 pr-1">
            {filteredMessages.map((m) => (
              <div
                key={m.id}
                className={`p-3 border rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  m.deletedAt
                    ? 'border-zinc-800/40 bg-[#08080a] opacity-55'
                    : 'border-zinc-800/80 bg-[#111115]'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-amber-300">{m.channelName}</span>
                    {m.isAdminBadge && (
                      <span className="px-1.5 py-0.5 text-[10px] font-mono-tabular bg-amber-400/20 text-amber-300 rounded-sm">
                        ORG
                      </span>
                    )}
                    {m.roles?.map((r) => (
                      <span
                        key={r.id}
                        style={{ borderColor: r.color, color: r.color }}
                        className="px-1.5 py-0.5 text-[10px] font-mono-tabular border rounded-sm"
                      >
                        {r.displayTag}
                      </span>
                    ))}
                    {m.userUuid && (
                      <span className="font-mono-tabular text-[10px] text-zinc-500">
                        UUID: {m.userUuid.slice(0, 12)}…
                      </span>
                    )}
                    <span className="text-[10px] text-zinc-500 font-mono-tabular">
                      {formatTimestamp(m.createdAt)}
                    </span>
                    {m.deletedAt && (
                      <span className="text-[10px] text-red-400 font-mono-tabular">
                        (Removida por {m.deletedBy || 'mod'})
                      </span>
                    )}
                  </div>
                  <p className="text-zinc-100 break-words">{m.message}</p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {m.userUuid && (
                    <>
                      <button
                        type="button"
                        onClick={() => onInspectUser(m.userUuid!)}
                        title="Ver histórico de nomes e mensagens deste UUID"
                        className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 border border-zinc-700 hover:border-zinc-500 text-zinc-200 rounded-sm"
                      >
                        <UserSearch className="w-3.5 h-3.5" />
                        <span>Histórico</span>
                      </button>

                      {!m.isAdminBadge && (
                        <>
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void runAction(
                                `mute-${m.id}`,
                                async () => {
                                  await adminAction('punish-chat-user', {
                                    userUuid: m.userUuid,
                                    type: 'mute',
                                    durationMinutes: 15,
                                    reason: 'Silenciado via moderação rápida do chat',
                                  });
                                },
                                `Usuário ${m.channelName} silenciado por 15 minutos.`,
                              )
                            }
                            title="Silenciar por 15 min"
                            className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 border border-amber-500/40 text-amber-300 hover:bg-amber-500/10 rounded-sm"
                          >
                            <VolumeX className="w-3.5 h-3.5" />
                            <span>Mute 15m</span>
                          </button>

                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void runAction(
                                `ban-${m.id}`,
                                async () => {
                                  await adminAction('punish-chat-user', {
                                    userUuid: m.userUuid,
                                    type: 'ban',
                                    durationMinutes: 0,
                                    reason: 'Banido via moderação do chat',
                                  });
                                },
                                `Usuário ${m.channelName} banido do chat.`,
                              )
                            }
                            title="Banir permanentemente do chat"
                            className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 border border-red-900/60 text-red-300 hover:bg-red-950/30 rounded-sm"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>Banir</span>
                          </button>
                        </>
                      )}
                    </>
                  )}

                  {!m.deletedAt && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          `del-msg-${m.id}`,
                          () => deleteLiveChatMessage(m.id, false),
                          'Mensagem removida do chat.',
                        )
                      }
                      aria-label={`Apagar mensagem de ${m.channelName}`}
                      className="min-h-[34px] px-2.5 py-1 border border-zinc-800 hover:border-red-700 text-zinc-400 hover:text-red-400 rounded-sm"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
