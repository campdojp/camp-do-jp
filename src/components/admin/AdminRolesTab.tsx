import { Award, Check, Edit2, Plus, Trash2, UserCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { adminAction } from '../../services/adminApiClient';
import type { ChatRole, ChatRolePermissions, ChatUserRecord } from '../../types/championship';
import type { AdminActionRunner } from './adminUtils';

interface AdminRolesTabProps {
  chatRoles: ChatRole[];
  chatUsers: ChatUserRecord[];
  busyAction: string | null;
  runAction: AdminActionRunner;
}

const DEFAULT_PERMISSIONS: ChatRolePermissions = {
  canSendWhenLocked: false,
  canBypassSlowMode: false,
  canDeleteMessages: false,
  canMuteUsers: false,
  highlightMessages: true,
};

export function AdminRolesTab({
  chatRoles,
  chatUsers,
  busyAction,
  runAction,
}: AdminRolesTabProps) {
  const [editingId, setEditingId] = useState<string>('');
  const [name, setName] = useState('');
  const [displayTag, setDisplayTag] = useState('');
  const [color, setColor] = useState('#fbbf24');
  const [priority, setPriority] = useState(10);
  const [permissions, setPermissions] = useState<ChatRolePermissions>({ ...DEFAULT_PERMISSIONS });

  const [userSearch, setUserSearch] = useState('');
  const [selectedUserUuid, setSelectedUserUuid] = useState('');
  const [assignedRoleIds, setAssignedRoleIds] = useState<string[]>([]);

  const sortedRoles = useMemo(
    () => [...chatRoles].sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name)),
    [chatRoles],
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return chatUsers.filter(
      (u) =>
        !q ||
        u.currentName.toLowerCase().includes(q) ||
        u.userUuid.toLowerCase().includes(q),
    );
  }, [chatUsers, userSearch]);

  const resetRoleForm = () => {
    setEditingId('');
    setName('');
    setDisplayTag('');
    setColor('#fbbf24');
    setPriority(10);
    setPermissions({ ...DEFAULT_PERMISSIONS });
  };

  const startEditRole = (role: ChatRole) => {
    setEditingId(role.id);
    setName(role.name);
    setDisplayTag(role.displayTag);
    setColor(role.color || '#fbbf24');
    setPriority(role.priority ?? 10);
    setPermissions({
      canSendWhenLocked: Boolean(role.permissions?.canSendWhenLocked),
      canBypassSlowMode: Boolean(role.permissions?.canBypassSlowMode),
      canDeleteMessages: Boolean(role.permissions?.canDeleteMessages),
      canMuteUsers: Boolean(role.permissions?.canMuteUsers),
      highlightMessages: Boolean(role.permissions?.highlightMessages),
    });
  };

  const selectUserForRoles = (u: ChatUserRecord) => {
    setSelectedUserUuid(u.userUuid);
    setAssignedRoleIds(u.roles.map((r) => r.id));
  };

  const handleSaveRole = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !displayTag.trim()) return;
    void runAction(
      'save-chat-role',
      async () => {
        await adminAction('save-chat-role', {
          role: {
            id: editingId || undefined,
            name: name.trim(),
            displayTag: displayTag.trim(),
            color,
            priority: Number(priority) || 10,
            permissions,
          },
        });
        resetRoleForm();
      },
      `Cargo "${name.trim()}" salvo com sucesso.`,
    );
  };

  const toggleAssignedRole = (roleId: string) => {
    setAssignedRoleIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId],
    );
  };

  const selectedUser = chatUsers.find((u) => u.userUuid === selectedUserUuid) || null;

  return (
    <div className="space-y-6">
      {/* Create / Edit Role Form */}
      <form onSubmit={handleSaveRole} className="studio-panel p-6 rounded-sm space-y-5 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-medium text-amber-400">
              <Award className="w-4 h-4" />
              <span>Cargos Personalizados do Chat</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              {editingId ? 'Editar Cargo' : 'Criar Novo Cargo & Permissões'}
            </h2>
            <p className="text-zinc-400">
              Defina tags visuais com cor personalizada (ex.: Competidor, Jurado, VIP, Mod) e
              permissões especiais no chat ao vivo.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetRoleForm}
              className="px-3 py-1.5 border border-zinc-700 text-zinc-300 hover:text-white rounded-sm shrink-0"
            >
              Cancelar Edição
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-zinc-400 mb-1.5">Nome do Cargo *</label>
            <input
              type="text"
              maxLength={40}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Competidor Oficial"
              className="w-full min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
            />
          </div>

          <div>
            <label className="block text-zinc-400 mb-1.5">Tag Exibida no Chat *</label>
            <input
              type="text"
              maxLength={24}
              required
              value={displayTag}
              onChange={(e) => setDisplayTag(e.target.value)}
              placeholder="Ex: EDITOR"
              className="w-full min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
            />
          </div>

          <div>
            <label className="block text-zinc-400 mb-1.5">Cor da Tag</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                aria-label="Selecionar cor do cargo"
                className="h-[40px] w-12 bg-[#121216] border border-zinc-800 rounded-sm cursor-pointer p-1"
              />
              <input
                type="text"
                maxLength={12}
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="flex-1 min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
              />
            </div>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1.5">Prioridade (0–999)</label>
            <input
              type="number"
              min={0}
              max={999}
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value) || 0)}
              className="w-full min-h-[40px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {(
            [
              ['canSendWhenLocked', 'Falar com chat travado'],
              ['canBypassSlowMode', 'Ignorar modo lento'],
              ['canDeleteMessages', 'Apagar mensagens'],
              ['canMuteUsers', 'Silenciar usuários'],
              ['highlightMessages', 'Destacar nome/mensagem'],
            ] as [keyof ChatRolePermissions, string][]
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center gap-2 px-3 py-2.5 border border-zinc-800 bg-[#08080a] rounded-sm cursor-pointer text-zinc-300"
            >
              <input
                type="checkbox"
                checked={Boolean(permissions[key])}
                onChange={(e) =>
                  setPermissions((prev) => ({
                    ...prev,
                    [key]: e.target.checked,
                  }))
                }
                className="accent-amber-400 w-4 h-4"
              />
              <span>{label}</span>
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
          <div className="flex items-center gap-2 text-zinc-400">
            <span>Prévia da tag:</span>
            <span
              style={{ borderColor: color, color }}
              className="px-2 py-0.5 text-[11px] font-mono-tabular border rounded-sm font-semibold"
            >
              {displayTag.trim() || 'TAG'}
            </span>
          </div>

          <button
            type="submit"
            disabled={Boolean(busyAction) || !name.trim() || !displayTag.trim()}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-45"
          >
            <Plus className="w-4 h-4" />
            <span>{editingId ? 'Atualizar Cargo' : 'Criar Cargo'}</span>
          </button>
        </div>
      </form>

      {/* Existing Roles List */}
      <div className="studio-panel p-6 rounded-sm space-y-4 text-xs">
        <h3 className="font-display text-lg font-semibold text-white">
          Cargos Cadastrados ({sortedRoles.length})
        </h3>
        {sortedRoles.length === 0 ? (
          <p className="text-zinc-500">Nenhum cargo customizado criado ainda.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {sortedRoles.map((r) => (
              <div
                key={r.id}
                className="p-4 border border-zinc-800/80 bg-[#0b0b0e] rounded-sm flex items-start justify-between gap-3"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      style={{ borderColor: r.color, color: r.color }}
                      className="px-2 py-0.5 text-[11px] font-mono-tabular border rounded-sm font-semibold"
                    >
                      {r.displayTag}
                    </span>
                    <span className="font-semibold text-white truncate">{r.name}</span>
                    <span className="text-[10px] font-mono-tabular text-zinc-500">
                      P{r.priority}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400">
                    {[
                      r.permissions?.canSendWhenLocked && 'Fala travado',
                      r.permissions?.canBypassSlowMode && 'Sem slow mode',
                      r.permissions?.canDeleteMessages && 'Apaga msgs',
                      r.permissions?.canMuteUsers && 'Silencia',
                      r.permissions?.highlightMessages && 'Destaque',
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Tag visual apenas'}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEditRole(r)}
                    className="p-2 border border-zinc-800 hover:border-zinc-600 text-zinc-300 rounded-sm"
                    title="Editar cargo"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      void runAction(
                        `del-role-${r.id}`,
                        async () => {
                          await adminAction('delete-chat-role', { roleId: r.id });
                          if (editingId === r.id) resetRoleForm();
                        },
                        `Cargo "${r.name}" excluído.`,
                      )
                    }
                    className="p-2 border border-zinc-800 hover:border-red-700 text-zinc-400 hover:text-red-400 rounded-sm"
                    title="Excluir cargo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Assign Roles to Users by UUID */}
      <div className="studio-panel p-6 rounded-sm space-y-4 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-medium text-amber-400">
              <UserCheck className="w-4 h-4" />
              <span>Atribuir Cargos por Usuário (UUID)</span>
            </div>
            <p className="text-zinc-400">
              Selecione um usuário que já apareceu no chat para vincular ou remover cargos.
            </p>
          </div>
          <input
            type="search"
            value={userSearch}
            onChange={(e) => setUserSearch(e.target.value)}
            placeholder="Buscar usuário ou UUID..."
            className="w-full sm:w-64 min-h-[38px] px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 max-h-64 overflow-y-auto space-y-1.5 border border-zinc-800/80 bg-[#08080a] p-2.5 rounded-sm">
            {filteredUsers.length === 0 ? (
              <p className="text-zinc-500 p-3 text-center">Nenhum usuário registrado ainda.</p>
            ) : (
              filteredUsers.map((u) => {
                const active = u.userUuid === selectedUserUuid;
                return (
                  <button
                    key={u.userUuid}
                    type="button"
                    onClick={() => selectUserForRoles(u)}
                    className={`w-full text-left p-2.5 rounded-sm border transition-colors flex items-center justify-between gap-2 ${
                      active
                        ? 'border-amber-400/70 bg-amber-400/10'
                        : 'border-zinc-800/70 bg-[#111115] hover:border-zinc-600'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{u.currentName || 'Visitante'}</p>
                      <p className="font-mono-tabular text-[10px] text-zinc-500 truncate">
                        {u.userUuid}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1 shrink-0">
                      {u.roles.map((r) => (
                        <span
                          key={r.id}
                          style={{ borderColor: r.color, color: r.color }}
                          className="px-1.5 py-0.5 text-[10px] font-mono-tabular border rounded-sm"
                        >
                          {r.displayTag}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="lg:col-span-6 border border-zinc-800/80 bg-[#0b0b0e] p-4 rounded-sm space-y-4">
            {selectedUser ? (
              <>
                <div>
                  <p className="font-semibold text-white text-sm">{selectedUser.currentName}</p>
                  <p className="font-mono-tabular text-[11px] text-zinc-500">
                    UUID: {selectedUser.userUuid}
                  </p>
                </div>

                {sortedRoles.length === 0 ? (
                  <p className="text-zinc-500">Crie pelo menos um cargo acima para atribuir.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {sortedRoles.map((r) => {
                      const checked = assignedRoleIds.includes(r.id);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => toggleAssignedRole(r.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border transition-colors ${
                            checked
                              ? 'border-amber-400 bg-amber-400/15 text-white'
                              : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-white'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3 text-amber-400" />}
                          <span style={{ color: r.color }}>{r.displayTag}</span>
                          <span>({r.name})</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <button
                  type="button"
                  disabled={Boolean(busyAction) || sortedRoles.length === 0}
                  onClick={() =>
                    void runAction(
                      `assign-roles-${selectedUser.userUuid}`,
                      async () => {
                        await adminAction('assign-user-roles', {
                          userUuid: selectedUser.userUuid,
                          roleIds: assignedRoleIds,
                        });
                      },
                      `Cargos atualizados para ${selectedUser.currentName}.`,
                    )
                  }
                  className="min-h-[40px] px-4 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-45"
                >
                  Salvar Cargos deste Usuário
                </button>
              </>
            ) : (
              <p className="text-zinc-500 py-8 text-center">
                Clique em um usuário à esquerda para gerenciar os cargos vinculados ao UUID dele.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
