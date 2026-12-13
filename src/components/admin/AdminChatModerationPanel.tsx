import {
  Ban,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  Unlock,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  banChatUser,
  deleteChatRole,
  fetchModerationDashboard,
  muteChatUser,
  setUserChatRoles,
  unbanChatUser,
  unmuteChatUser,
  upsertChatRole,
  type KnownChatUserSummary,
} from '../../services/communityService';
import type {
  ChatBanRecord,
  ChatMuteRecord,
  ChatRole,
  ChatUserRoleAssignment,
} from '../../types/championship';
import { ChatRoleBadge, normalizeChatTargetKey } from '../ChatRoleBadges';
import type { AdminActionRunner } from './adminUtils';

interface AdminChatModerationPanelProps {
  busyAction: string | null;
  runAction: AdminActionRunner;
}

const ROLE_COLOR_PRESETS = [
  '#f59e0b', // Amber
  '#ef4444', // Red
  '#ec4899', // Pink
  '#a855f7', // Purple
  '#3b82f6', // Blue
  '#06b6d4', // Cyan
  '#10b981', // Emerald
  '#84cc16', // Lime
  '#f97316', // Orange
];

function formatDateTime(ms: number | undefined): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function AdminChatModerationPanel({
  busyAction,
  runAction,
}: AdminChatModerationPanelProps) {
  const [roles, setRoles] = useState<ChatRole[]>([]);
  const [userRoles, setUserRoles] = useState<ChatUserRoleAssignment[]>([]);
  const [mutes, setMutes] = useState<ChatMuteRecord[]>([]);
  const [bans, setBans] = useState<ChatBanRecord[]>([]);
  const [knownUsers, setKnownUsers] = useState<KnownChatUserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // User search & selection
  const [userSearch, setUserSearch] = useState('');
  const [selectedTargetKey, setSelectedTargetKey] = useState('');
  const [selectedTargetLabel, setSelectedTargetLabel] = useState('');

  // Mute / Ban form
  const [punishReason, setPunishReason] = useState('');
  const [punishPermanent, setPunishPermanent] = useState(false);
  const [punishMinutes, setPunishMinutes] = useState(15);

  // Role form
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleName, setRoleName] = useState('');
  const [roleColor, setRoleColor] = useState('#f59e0b');
  const [roleOrder, setRoleOrder] = useState(10);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchModerationDashboard();
      setRoles(data.roles || []);
      setUserRoles(data.userRoles || []);
      setMutes(data.mutes || []);
      setBans(data.bans || []);
      setKnownUsers(data.knownUsers || []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Falha ao carregar moderação.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return knownUsers.slice(0, 30);
    return knownUsers
      .filter(
        (u) =>
          u.label.toLowerCase().includes(q) ||
          u.targetKey.toLowerCase().includes(q) ||
          u.source.toLowerCase().includes(q),
      )
      .slice(0, 30);
  }, [knownUsers, userSearch]);

  const selectedUserAssignedRoleIds = useMemo(() => {
    if (!selectedTargetKey) return new Set<string>();
    const clean = normalizeChatTargetKey(selectedTargetKey);
    const match = userRoles.find((ur) => normalizeChatTargetKey(ur.targetKey) === clean);
    return new Set(match?.roleIds || []);
  }, [selectedTargetKey, userRoles]);

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleName.trim()) return;
    await runAction(
      'upsert-chat-role',
      async () => {
        await upsertChatRole({
          id: editingRoleId || undefined,
          name: roleName.trim(),
          color: roleColor,
          displayOrder: roleOrder,
        });
        setEditingRoleId(null);
        setRoleName('');
        setRoleOrder(10);
        await loadDashboard();
      },
      editingRoleId ? 'Cargo atualizado e salvo com sucesso!' : 'Novo cargo criado e salvo!',
    );
  };

  const handleToggleUserRole = async (roleId: string) => {
    if (!selectedTargetKey) return;
    const next = new Set(selectedUserAssignedRoleIds);
    if (next.has(roleId)) {
      next.delete(roleId);
    } else {
      next.add(roleId);
    }
    await runAction(
      `assign-role-${roleId}`,
      async () => {
        await setUserChatRoles({
          targetKey: selectedTargetKey,
          targetLabel: selectedTargetLabel || selectedTargetKey,
          roleIds: Array.from(next),
        });
        await loadDashboard();
      },
      `Cargos de ${selectedTargetLabel || selectedTargetKey} atualizados e salvos!`,
    );
  };

  const handleApplyMute = async () => {
    if (!selectedTargetKey) return;
    await runAction(
      'mute-user',
      async () => {
        await muteChatUser({
          targetKey: selectedTargetKey,
          targetLabel: selectedTargetLabel || selectedTargetKey,
          reason: punishReason.trim() || 'Violação das regras do chat',
          permanent: punishPermanent,
          durationMinutes: punishMinutes,
        });
        setPunishReason('');
        await loadDashboard();
      },
      `${selectedTargetLabel || selectedTargetKey} silenciado com sucesso.`,
    );
  };

  const handleApplyBan = async () => {
    if (!selectedTargetKey) return;
    await runAction(
      'ban-user',
      async () => {
        await banChatUser({
          targetKey: selectedTargetKey,
          targetLabel: selectedTargetLabel || selectedTargetKey,
          reason: punishReason.trim() || 'Banimento aplicado pela organização',
          permanent: punishPermanent,
          durationMinutes: punishMinutes,
        });
        setPunishReason('');
        await loadDashboard();
      },
      `${selectedTargetLabel || selectedTargetKey} banido com sucesso.`,
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="studio-panel p-5 sm:p-6 rounded-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
          <div>
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-amber-400" />
              <span>Moderação do Chat &amp; Cargos Personalizados</span>
            </h3>
            <p className="text-xs text-zinc-400 mt-1">
              Silencie, bana, crie cargos coloridos (ex: Guloso, Fofoqueiro, Lenda) e atribua
              badges decorativos aos participantes. Cargos decorativos nunca concedem acesso
              administrativo.
            </p>
          </div>
          <button
            type="button"
            disabled={loading || Boolean(busyAction)}
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#121216] border border-zinc-700 hover:border-amber-400/60 text-zinc-200 rounded-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>

        {loadError && (
          <div className="p-3 rounded-sm border border-red-800/70 bg-red-950/30 text-xs text-red-200">
            {loadError}
          </div>
        )}

        {/* 1. User Selection & Punishments / Role Assignment */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
          {/* Left: Search & Pick User */}
          <div className="lg:col-span-5 border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white flex items-center gap-1.5">
                <Users className="w-4 h-4 text-amber-400" />
                <span>Consultar Usuários ({knownUsers.length})</span>
              </span>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Buscar canal, participante ou ID..."
                className="w-full pl-8 pr-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white placeholder:text-zinc-500"
              />
            </div>

            <div className="max-h-52 overflow-y-auto space-y-1.5">
              {filteredUsers.map((u) => {
                const isSelected = selectedTargetKey === u.targetKey;
                return (
                  <button
                    key={u.targetKey}
                    type="button"
                    onClick={() => {
                      setSelectedTargetKey(u.targetKey);
                      setSelectedTargetLabel(u.label);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-sm border transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'border-amber-400/70 bg-amber-400/10 text-white'
                        : 'border-zinc-800/80 bg-[#121216] text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <span className="font-medium truncate">{u.label}</span>
                    <span className="text-[10px] font-mono-tabular text-zinc-500 shrink-0">
                      {u.source}
                    </span>
                  </button>
                );
              })}
              {filteredUsers.length === 0 && (
                <p className="text-zinc-500 py-3 text-center">
                  Nenhum usuário encontrado. Você pode digitar o nome do canal abaixo.
                </p>
              )}
            </div>

            <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
              <label className="block text-[11px] text-zinc-400">
                Ou informe manualmente o canal/alvo:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={selectedTargetLabel}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedTargetLabel(val);
                    setSelectedTargetKey(val.trim() ? normalizeChatTargetKey(`ch:${val}`) : '');
                  }}
                  placeholder="Ex: @NomeDoCanal"
                  className="flex-1 px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white placeholder:text-zinc-500"
                />
              </div>
            </div>
          </div>

          {/* Right: Actions on Selected User */}
          <div className="lg:col-span-7 border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-4">
            {selectedTargetKey ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
                  <div>
                    <p className="text-[11px] text-zinc-400">Usuário selecionado</p>
                    <p className="font-semibold text-white text-sm">{selectedTargetLabel}</p>
                  </div>
                  <span className="text-[10px] font-mono-tabular text-zinc-500">
                    {selectedTargetKey}
                  </span>
                </div>

                {/* Assign Custom Roles */}
                <div className="space-y-2">
                  <p className="font-semibold text-zinc-200 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-amber-400" />
                    <span>Atribuir / Remover Cargos Decorativos</span>
                  </p>
                  {roles.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {roles.map((r) => {
                        const active = selectedUserAssignedRoleIds.has(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() => void handleToggleUserRole(r.id)}
                            className={`px-2.5 py-1.5 rounded-sm border text-xs font-medium transition-all ${
                              active ? 'ring-1 ring-white/50 opacity-100' : 'opacity-50 hover:opacity-90'
                            }`}
                            style={{
                              color: r.color,
                              backgroundColor: `${r.color}20`,
                              borderColor: `${r.color}75`,
                            }}
                          >
                            {active ? '✓ ' : '+ '}
                            {r.name}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-zinc-500">Crie cargos personalizados abaixo para atribuir.</p>
                  )}
                </div>

                {/* Mute / Ban Form */}
                <div className="pt-3 border-t border-zinc-800/80 space-y-3">
                  <p className="font-semibold text-zinc-200">Aplicar Punição</p>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <input
                      type="text"
                      value={punishReason}
                      onChange={(e) => setPunishReason(e.target.value)}
                      placeholder="Motivo do silenciamento ou banimento..."
                      className="sm:col-span-7 px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white placeholder:text-zinc-500"
                    />
                    <select
                      value={punishPermanent ? 'perm' : String(punishMinutes)}
                      onChange={(e) => {
                        if (e.target.value === 'perm') {
                          setPunishPermanent(true);
                        } else {
                          setPunishPermanent(false);
                          setPunishMinutes(Number(e.target.value) || 15);
                        }
                      }}
                      className="sm:col-span-5 px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    >
                      <option value="5">5 minutos</option>
                      <option value="15">15 minutos</option>
                      <option value="30">30 minutos</option>
                      <option value="60">1 hora</option>
                      <option value="360">6 horas</option>
                      <option value="1440">24 horas</option>
                      <option value="10080">7 dias</option>
                      <option value="perm">Permanente</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleApplyMute()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-200 rounded-sm"
                    >
                      <VolumeX className="w-3.5 h-3.5" />
                      <span>Silenciar Usuário</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleApplyBan()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-red-500/20 hover:bg-red-500/30 border border-red-400/60 text-red-200 rounded-sm"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Banir Usuário</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-center text-zinc-500 space-y-1">
                <Users className="w-5 h-5" />
                <p>Selecione um usuário à esquerda para gerenciar cargos, silenciar ou banir.</p>
              </div>
            )}
          </div>
        </div>

        {/* 2. Active Mutes & Bans */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
          {/* Mutes */}
          <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-3">
            <h4 className="font-semibold text-amber-300 flex items-center gap-1.5">
              <VolumeX className="w-4 h-4" />
              <span>Usuários Silenciados ({mutes.length})</span>
            </h4>
            {mutes.length > 0 ? (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {mutes.map((m) => (
                  <div
                    key={m.id}
                    className="p-2.5 border border-zinc-800 bg-[#121216] rounded-sm flex items-start justify-between gap-2"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-semibold text-white truncate">{m.targetLabel}</p>
                      <p className="text-zinc-300">{m.reason}</p>
                      <p className="text-[11px] text-zinc-500 font-mono-tabular">
                        {m.permanent ? 'Permanente' : `Expira: ${formatDateTime(m.expiresAtMs)}`} · Por{' '}
                        {m.moderatorEmail}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          `unmute-${m.id}`,
                          async () => {
                            await unmuteChatUser({ id: m.id });
                            await loadDashboard();
                          },
                          `Silenciamento de ${m.targetLabel} removido.`,
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20 rounded-sm shrink-0"
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>Remover</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-zinc-500">Nenhum usuário silenciado no momento.</p>
            )}
          </div>

          {/* Bans */}
          <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-3">
            <h4 className="font-semibold text-red-300 flex items-center gap-1.5">
              <Ban className="w-4 h-4" />
              <span>Usuários Banidos ({bans.length})</span>
            </h4>
            {bans.length > 0 ? (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {bans.map((b) => (
                  <div
                    key={b.id}
                    className="p-2.5 border border-zinc-800 bg-[#121216] rounded-sm flex items-start justify-between gap-2"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-semibold text-white truncate">{b.targetLabel}</p>
                      <p className="text-zinc-300">{b.reason}</p>
                      <p className="text-[11px] text-zinc-500 font-mono-tabular">
                        {b.permanent ? 'Permanente' : `Expira: ${formatDateTime(b.expiresAtMs)}`} · Por{' '}
                        {b.moderatorEmail}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          `unban-${b.id}`,
                          async () => {
                            await unbanChatUser({ id: b.id });
                            await loadDashboard();
                          },
                          `${b.targetLabel} desbanido com sucesso.`,
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20 rounded-sm shrink-0"
                    >
                      <Unlock className="w-3 h-3" />
                      <span>Desbanir</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-zinc-500">Nenhum usuário banido no momento.</p>
            )}
          </div>
        </div>

        {/* 3. Custom Roles Manager */}
        <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold text-white flex items-center gap-1.5">
              <Tag className="w-4 h-4 text-amber-400" />
              <span>Gerenciar Cargos Personalizados ({roles.length})</span>
            </h4>
            {roleName.trim() && (
              <div className="flex items-center gap-2">
                <span className="text-zinc-500">Prévia:</span>
                <ChatRoleBadge
                  role={{
                    id: 'preview',
                    name: roleName.trim(),
                    color: roleColor,
                    displayOrder: roleOrder,
                  }}
                />
              </div>
            )}
          </div>

          <form onSubmit={(e) => void handleSaveRole(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-4 space-y-1">
              <label className="block text-zinc-400">Nome do Cargo</label>
              <input
                type="text"
                maxLength={32}
                required
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="Ex: Guloso, Fofoqueiro, Lenda..."
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white placeholder:text-zinc-500"
              />
            </div>

            <div className="sm:col-span-4 space-y-1">
              <label className="block text-zinc-400">Cor de Destaque</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={roleColor}
                  onChange={(e) => setRoleColor(e.target.value)}
                  className="w-10 h-9 p-0.5 bg-[#121216] border border-zinc-800 rounded-sm cursor-pointer"
                />
                <div className="flex flex-wrap gap-1">
                  {ROLE_COLOR_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setRoleColor(c)}
                      className={`w-5 h-5 rounded-sm border ${
                        roleColor.toLowerCase() === c ? 'border-white scale-110' : 'border-zinc-700'
                      }`}
                      style={{ backgroundColor: c }}
                      aria-label={`Selecionar cor ${c}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="block text-zinc-400">Ordem</label>
              <input
                type="number"
                min={1}
                max={999}
                value={roleOrder}
                onChange={(e) => setRoleOrder(Number(e.target.value) || 10)}
                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>

            <div className="sm:col-span-2 flex gap-1.5">
              <button
                type="submit"
                disabled={Boolean(busyAction) || !roleName.trim()}
                className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{editingRoleId ? 'Salvar' : 'Criar'}</span>
              </button>
              {editingRoleId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingRoleId(null);
                    setRoleName('');
                    setRoleOrder(10);
                  }}
                  className="px-2.5 py-2 border border-zinc-700 text-zinc-300 rounded-sm"
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>

          {roles.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2">
              {roles.map((r) => (
                <div
                  key={r.id}
                  className="p-2.5 border border-zinc-800 bg-[#121216] rounded-sm flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ChatRoleBadge role={r} />
                    <span className="text-[10px] font-mono-tabular text-zinc-500">
                      #{r.displayOrder}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRoleId(r.id);
                        setRoleName(r.name);
                        setRoleColor(r.color);
                        setRoleOrder(r.displayOrder);
                      }}
                      className="p-1 text-zinc-400 hover:text-amber-300"
                      aria-label={`Editar cargo ${r.name}`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          `del-role-${r.id}`,
                          async () => {
                            await deleteChatRole(r.id);
                            await loadDashboard();
                          },
                          `Cargo "${r.name}" excluído.`,
                        )
                      }
                      className="p-1 text-zinc-400 hover:text-red-400"
                      aria-label={`Excluir cargo ${r.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
