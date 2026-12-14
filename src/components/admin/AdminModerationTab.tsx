import {
  History,
  RotateCcw,
  Search,
  ShieldAlert,
  UserSearch,
  VolumeX,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  type ChatUserInspectionResponse,
  adminAction,
  inspectChatUser,
} from '../../services/adminApiClient';
import type { ChatPunishment, ChatUserRecord } from '../../types/championship';
import { type AdminActionRunner, formatTimestamp } from './adminUtils';

interface AdminModerationTabProps {
  chatUsers: ChatUserRecord[];
  chatPunishments: ChatPunishment[];
  inspectedUuid: string;
  setInspectedUuid: (uuid: string) => void;
  busyAction: string | null;
  runAction: AdminActionRunner;
}

export function AdminModerationTab({
  chatUsers,
  chatPunishments,
  inspectedUuid,
  setInspectedUuid,
  busyAction,
  runAction,
}: AdminModerationTabProps) {
  const [userSearch, setUserSearch] = useState('');
  const [targetUuid, setTargetUuid] = useState(inspectedUuid || '');
  const [punishType, setPunishType] = useState<'mute' | 'ban'>('mute');
  const [durationMinutes, setDurationMinutes] = useState<number>(15);
  const [reason, setReason] = useState('');

  const [inspectionData, setInspectionData] = useState<ChatUserInspectionResponse | null>(null);
  const [inspectionLoading, setInspectionLoading] = useState(false);
  const [inspectionError, setInspectionError] = useState<string | null>(null);

  const runInspection = async (uuidToInspect: string) => {
    const clean = uuidToInspect.trim();
    if (!clean) return;
    setInspectionLoading(true);
    setInspectionError(null);
    try {
      const res = await inspectChatUser(clean);
      setInspectionData(res);
    } catch (err) {
      setInspectionError(
        err instanceof Error ? err.message : 'Não foi possível consultar o histórico desse UUID.',
      );
      setInspectionData(null);
    } finally {
      setInspectionLoading(false);
    }
  };

  useEffect(() => {
    if (inspectedUuid) {
      setTargetUuid(inspectedUuid);
      void runInspection(inspectedUuid);
    }
  }, [inspectedUuid]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return chatUsers.filter(
      (u) =>
        !q ||
        u.currentName.toLowerCase().includes(q) ||
        u.userUuid.toLowerCase().includes(q),
    );
  }, [chatUsers, userSearch]);

  const activePunishments = chatPunishments.filter((p) => p.active);

  return (
    <div className="space-y-6 text-xs">
      {/* Apply Mute / Ban Form */}
      <div className="studio-panel p-6 rounded-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-medium text-amber-400">
              <ShieldAlert className="w-4 h-4" />
              <span>Moderação, Punições & Histórico por UUID</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              Silenciar, Banir e Inspecionar Usuários
            </h2>
            <p className="text-zinc-400">
              Todas as punições e alterações de nome ficam vinculadas ao UUID permanente do usuário,
              mesmo se ele trocar o nome do canal no chat.
            </p>
          </div>
          <span className="font-mono-tabular text-zinc-400 shrink-0">
            {activePunishments.length} punição(ões) ativa(s)
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Quick Pick Known Chat User */}
          <div className="lg:col-span-5 space-y-2.5">
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Buscar usuário por nome atual ou UUID..."
              className="w-full min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
            <div className="max-h-60 overflow-y-auto space-y-1.5 border border-zinc-800/80 bg-[#08080a] p-2.5 rounded-sm">
              {filteredUsers.length === 0 ? (
                <p className="text-zinc-500 p-3 text-center">Nenhum usuário no histórico.</p>
              ) : (
                filteredUsers.map((u) => (
                  <div
                    key={u.userUuid}
                    className={`p-2.5 rounded-sm border flex items-center justify-between gap-2 ${
                      targetUuid === u.userUuid
                        ? 'border-amber-400/70 bg-amber-400/10'
                        : 'border-zinc-800/70 bg-[#111115]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setTargetUuid(u.userUuid);
                        setInspectedUuid(u.userUuid);
                      }}
                      className="min-w-0 text-left flex-1"
                    >
                      <p className="font-semibold text-white truncate">
                        {u.currentName || 'Visitante'}
                        {u.activeBan && (
                          <span className="ml-1.5 text-[10px] text-red-400 font-mono-tabular">
                            [BANIDO]
                          </span>
                        )}
                        {u.activeMute && (
                          <span className="ml-1.5 text-[10px] text-amber-300 font-mono-tabular">
                            [MUTADO]
                          </span>
                        )}
                      </p>
                      <p className="font-mono-tabular text-[10px] text-zinc-500 truncate">
                        {u.userUuid}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTargetUuid(u.userUuid);
                        setInspectedUuid(u.userUuid);
                        void runInspection(u.userUuid);
                      }}
                      className="p-1.5 border border-zinc-700 hover:border-amber-400/60 text-zinc-300 rounded-sm shrink-0"
                      title="Inspecionar UUID"
                    >
                      <UserSearch className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Punishment Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!targetUuid.trim()) return;
              void runAction(
                `punish-${punishType}`,
                async () => {
                  await adminAction('punish-chat-user', {
                    userUuid: targetUuid.trim(),
                    type: punishType,
                    durationMinutes,
                    reason: reason.trim(),
                  });
                  setReason('');
                  await runInspection(targetUuid.trim());
                },
                `${punishType === 'ban' ? 'Banimento' : 'Silenciamento'} aplicado em ${targetUuid.trim()}.`,
              );
            }}
            className="lg:col-span-7 border border-zinc-800/80 bg-[#0b0b0e] p-4 rounded-sm space-y-4"
          >
            <div>
              <label className="block text-zinc-400 mb-1.5">UUID do Usuário Alvo *</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={targetUuid}
                  onChange={(e) => setTargetUuid(e.target.value)}
                  placeholder="Cole ou selecione o UUID (ex: usr_...)"
                  className="flex-1 min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                />
                <button
                  type="button"
                  disabled={!targetUuid.trim() || inspectionLoading}
                  onClick={() => void runInspection(targetUuid)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-zinc-700 hover:border-zinc-500 text-zinc-200 rounded-sm shrink-0"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Inspecionar</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-zinc-400 mb-1.5">Tipo de Punição</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPunishType('mute')}
                    className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-sm border font-semibold ${
                      punishType === 'mute'
                        ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                        : 'border-zinc-800 bg-[#121216] text-zinc-400'
                    }`}
                  >
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>Silenciar (Mute)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPunishType('ban')}
                    className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-sm border font-semibold ${
                      punishType === 'ban'
                        ? 'border-red-500 bg-red-950/40 text-red-200'
                        : 'border-zinc-800 bg-[#121216] text-zinc-400'
                    }`}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Banir do Chat</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-zinc-400 mb-1.5">Duração</label>
                <select
                  value={String(durationMinutes)}
                  onChange={(e) => setDurationMinutes(Number(e.target.value) || 0)}
                  className="w-full min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                >
                  <option value="5">5 minutos</option>
                  <option value="15">15 minutos</option>
                  <option value="60">1 hora (60 min)</option>
                  <option value="1440">24 horas</option>
                  <option value="10080">7 dias</option>
                  <option value="0">Permanente</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-zinc-400 mb-1.5">Motivo (opcional)</label>
              <input
                type="text"
                maxLength={240}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ex: Spam repetido no chat ou desrespeito"
                className="w-full min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>

            <button
              type="submit"
              disabled={Boolean(busyAction) || !targetUuid.trim()}
              className={`min-h-[42px] px-5 py-2 font-semibold rounded-sm disabled:opacity-45 ${
                punishType === 'ban'
                  ? 'bg-red-500 hover:bg-red-400 text-white'
                  : 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
              }`}
            >
              {punishType === 'ban' ? 'Aplicar Banimento' : 'Aplicar Silenciamento'}
            </button>
          </form>
        </div>
      </div>

      {/* UUID Inspector Output */}
      <div className="studio-panel p-6 rounded-sm space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
          <div className="flex items-center gap-2 text-amber-400 font-semibold">
            <History className="w-4 h-4" />
            <span>Inspetor de Usuário & Histórico de Nomes por UUID</span>
          </div>
          {targetUuid && (
            <span className="font-mono-tabular text-[11px] text-zinc-500">{targetUuid}</span>
          )}
        </div>

        {inspectionLoading ? (
          <p className="text-zinc-400 py-4">Consultando histórico completo no PostgreSQL...</p>
        ) : inspectionError ? (
          <p className="text-red-300 py-2">{inspectionError}</p>
        ) : inspectionData ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-zinc-800/80 bg-[#08080a] p-4 rounded-sm space-y-3">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-white">
                  Histórico de Trocas de Nome ({inspectionData.nameHistory.length})
                </p>
                {inspectionData.user && (
                  <span className="text-[11px] text-zinc-400">
                    Atual: <strong className="text-amber-300">{inspectionData.user.currentName}</strong>
                  </span>
                )}
              </div>
              {inspectionData.nameHistory.length === 0 ? (
                <p className="text-zinc-500">Nenhuma mudança de nome registrada para este UUID.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {inspectionData.nameHistory.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 bg-[#111115] border border-zinc-800/70 rounded-sm"
                    >
                      <span className="text-zinc-200 truncate">
                        <span className="text-zinc-400">{h.previousName || '(inicial)'}</span>
                        {' → '}
                        <strong className="text-amber-300">{h.newName}</strong>
                      </span>
                      <span className="font-mono-tabular text-[10px] text-zinc-500 shrink-0">
                        {formatTimestamp(h.changedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border border-zinc-800/80 bg-[#08080a] p-4 rounded-sm space-y-3">
              <p className="font-semibold text-white">
                Mensagens e Punições deste UUID ({inspectionData.messages.length} msgs ·{' '}
                {inspectionData.punishments.length} punições)
              </p>
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {inspectionData.messages.slice(0, 20).map((m) => (
                  <div
                    key={m.id}
                    className="px-3 py-2 bg-[#111115] border border-zinc-800/70 rounded-sm"
                  >
                    <div className="flex items-center justify-between text-[10px] text-zinc-500">
                      <span className="text-amber-300 font-semibold">{m.channelName}</span>
                      <span className="font-mono-tabular">{formatTimestamp(m.createdAt)}</span>
                    </div>
                    <p className="text-zinc-200 mt-0.5 break-words">{m.message}</p>
                  </div>
                ))}
                {inspectionData.messages.length === 0 && (
                  <p className="text-zinc-500">Sem mensagens recentes deste UUID.</p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-zinc-500">
            Clique em &ldquo;Inspecionar&rdquo; em qualquer usuário para visualizar todas as trocas de
            nome, mensagens e punições associadas ao UUID dele.
          </p>
        )}
      </div>

      {/* Punishments Table */}
      <div className="studio-panel p-6 rounded-sm space-y-4">
        <h3 className="font-display text-lg font-semibold text-white">
          Registro de Punições ({chatPunishments.length})
        </h3>
        {chatPunishments.length === 0 ? (
          <p className="text-zinc-500">Nenhuma punição aplicada até o momento.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-zinc-800 text-zinc-500 bg-[#08080a]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Tipo</th>
                  <th className="px-4 py-2.5 font-medium">Usuário / UUID</th>
                  <th className="px-4 py-2.5 font-medium">Motivo</th>
                  <th className="px-4 py-2.5 font-medium">Expira</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {chatPunishments.map((p) => {
                  const user = chatUsers.find((u) => u.userUuid === p.userUuid);
                  return (
                    <tr key={p.id} className="hover:bg-[#121216]">
                      <td className="px-4 py-3 font-mono-tabular uppercase">
                        <span
                          className={
                            p.type === 'ban' ? 'text-red-400 font-semibold' : 'text-amber-300 font-semibold'
                          }
                        >
                          {p.type}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-zinc-100 font-medium">{user?.currentName || 'Visitante'}</p>
                        <p className="font-mono-tabular text-[10px] text-zinc-500">{p.userUuid}</p>
                      </td>
                      <td className="px-4 py-3 text-zinc-300">{p.reason || '—'}</td>
                      <td className="px-4 py-3 font-mono-tabular text-zinc-400">
                        {p.expiresAt ? formatTimestamp(p.expiresAt) : 'Permanente'}
                      </td>
                      <td className="px-4 py-3">
                        {p.active ? (
                          <span className="text-emerald-400 font-semibold">Ativa</span>
                        ) : (
                          <span className="text-zinc-500">Encerrada / Revogada</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {p.active && (
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void runAction(
                                `revoke-${p.id}`,
                                async () => {
                                  await adminAction('revoke-punishment', {
                                    punishmentId: p.id,
                                    userUuid: p.userUuid,
                                    type: p.type,
                                  });
                                },
                                'Punição revogada com sucesso.',
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 border border-zinc-700 hover:border-emerald-500/60 text-zinc-200 hover:text-emerald-300 rounded-sm"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Revogar</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
