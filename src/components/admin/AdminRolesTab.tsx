import {
  AlertCircle,
  Award,
  Check,
  Edit2,
  MessageSquare,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { adminAction } from '../../services/adminApiClient';
import type { ChatRole, ChatRolePermissions, ChatUserRecord } from '../../types/championship';
import { ParticipantAvatar } from '../ParticipantAvatar';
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

interface RolePreset {
  label: string;
  name: string;
  displayTag: string;
  color: string;
  priority: number;
  permissions: ChatRolePermissions;
}

const ROLE_PRESETS: RolePreset[] = [
  {
    label: 'Editor Oficial',
    name: 'Competidor Oficial',
    displayTag: 'EDITOR',
    color: '#fbbf24',
    priority: 40,
    permissions: {
      canSendWhenLocked: false,
      canBypassSlowMode: true,
      canDeleteMessages: false,
      canMuteUsers: false,
      highlightMessages: true,
    },
  },
  {
    label: 'Jurado',
    name: 'Jurado Oficial',
    displayTag: 'JURADO',
    color: '#38bdf8',
    priority: 70,
    permissions: {
      canSendWhenLocked: true,
      canBypassSlowMode: true,
      canDeleteMessages: false,
      canMuteUsers: false,
      highlightMessages: true,
    },
  },
  {
    label: 'Moderador',
    name: 'Moderador do Chat',
    displayTag: 'MOD',
    color: '#10b981',
    priority: 95,
    permissions: {
      canSendWhenLocked: true,
      canBypassSlowMode: true,
      canDeleteMessages: true,
      canMuteUsers: true,
      highlightMessages: true,
    },
  },
  {
    label: 'VIP / Apoiador',
    name: 'Apoiador VIP',
    displayTag: 'VIP',
    color: '#c084fc',
    priority: 25,
    permissions: {
      canSendWhenLocked: false,
      canBypassSlowMode: false,
      canDeleteMessages: false,
      canMuteUsers: false,
      highlightMessages: true,
    },
  },
  {
    label: 'Parceiro',
    name: 'Criador Parceiro',
    displayTag: 'PARCEIRO',
    color: '#fb7185',
    priority: 60,
    permissions: {
      canSendWhenLocked: false,
      canBypassSlowMode: true,
      canDeleteMessages: false,
      canMuteUsers: false,
      highlightMessages: true,
    },
  },
];

const COLOR_SWATCHES = [
  '#fbbf24',
  '#f59e0b',
  '#10b981',
  '#38bdf8',
  '#a855f7',
  '#fb7185',
  '#ef4444',
  '#e4e4e7',
];

const PERMISSION_OPTIONS: Array<{
  key: keyof ChatRolePermissions;
  title: string;
  desc: string;
}> = [
  {
    key: 'highlightMessages',
    title: 'Destacar mensagem',
    desc: 'Borda e brilho suave na cor do cargo.',
  },
  {
    key: 'canBypassSlowMode',
    title: 'Ignorar modo lento',
    desc: 'Envia mensagens sem esperar intervalo.',
  },
  {
    key: 'canSendWhenLocked',
    title: 'Falar com chat travado',
    desc: 'Continua falando mesmo quando trancado.',
  },
  {
    key: 'canDeleteMessages',
    title: 'Apagar mensagens',
    desc: 'Pode remover mensagens no chat ao vivo.',
  },
  {
    key: 'canMuteUsers',
    title: 'Silenciar usuários',
    desc: 'Aplica punições temporárias no chat.',
  },
];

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
  const [priority, setPriority] = useState(40);
  const [permissions, setPermissions] = useState<ChatRolePermissions>({ ...DEFAULT_PERMISSIONS });
  const [confirmDeleteRoleId, setConfirmDeleteRoleId] = useState<string | null>(null);

  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'with_roles' | 'no_roles' | 'active'>('all');
  const [selectedUserUuid, setSelectedUserUuid] = useState('');
  const [assignedRoleIds, setAssignedRoleIds] = useState<string[]>([]);

  const sortedRoles = useMemo(
    () => [...chatRoles].sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name)),
    [chatRoles],
  );

  const roleMemberCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const u of chatUsers) {
      for (const r of u.roles) {
        map.set(r.id, (map.get(r.id) || 0) + 1);
      }
    }
    return map;
  }, [chatUsers]);

  const usersWithAnyRoleCount = useMemo(
    () => chatUsers.filter((u) => u.roles.length > 0).length,
    [chatUsers],
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    let list = chatUsers.filter((u) => {
      if (q) {
        const match =
          u.currentName.toLowerCase().includes(q) ||
          u.userUuid.toLowerCase().includes(q) ||
          u.roles.some(
            (r) => r.name.toLowerCase().includes(q) || r.displayTag.toLowerCase().includes(q),
          );
        if (!match) return false;
      }
      if (userFilter === 'with_roles') return u.roles.length > 0;
      if (userFilter === 'no_roles') return u.roles.length === 0;
      return true;
    });

    if (userFilter === 'active') {
      list = [...list].sort((a, b) => (b.messageCount || 0) - (a.messageCount || 0));
    } else {
      list = [...list].sort(
        (a, b) =>
          b.roles.length - a.roles.length ||
          (b.messageCount || 0) - (a.messageCount || 0) ||
          a.currentName.localeCompare(b.currentName),
      );
    }

    return list;
  }, [chatUsers, userSearch, userFilter]);

  const resetRoleForm = () => {
    setEditingId('');
    setName('');
    setDisplayTag('');
    setColor('#fbbf24');
    setPriority(40);
    setPermissions({ ...DEFAULT_PERMISSIONS });
  };

  const applyPreset = (preset: RolePreset) => {
    setEditingId('');
    setName(preset.name);
    setDisplayTag(preset.displayTag);
    setColor(preset.color);
    setPriority(preset.priority);
    setPermissions({ ...preset.permissions });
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
      `Cargo "${name.trim()}" salvo com sucesso!`,
    );
  };

  const toggleAssignedRole = (roleId: string) => {
    setAssignedRoleIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId],
    );
  };

  const selectedUser = chatUsers.find((u) => u.userUuid === selectedUserUuid) || null;
  const selectedUserOriginalIds = selectedUser
    ? selectedUser.roles.map((r) => r.id).sort().join(',')
    : '';
  const assignedIdsSorted = [...assignedRoleIds].sort().join(',');
  const hasUnsavedUserRoleChanges = Boolean(
    selectedUser && selectedUserOriginalIds !== assignedIdsSorted,
  );

  return (
    <div className="space-y-6">
      {/* Top Overview Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="studio-panel p-4 rounded-sm flex items-center justify-between">
          <div>
            <p className="text-zinc-400">Cargos Criados</p>
            <p className="font-mono-tabular text-2xl font-bold text-white mt-0.5">
              {sortedRoles.length}
            </p>
          </div>
          <Award className="w-5 h-5 text-amber-400 shrink-0" />
        </div>
        <div className="studio-panel p-4 rounded-sm flex items-center justify-between">
          <div>
            <p className="text-zinc-400">Membros com Cargo</p>
            <p className="font-mono-tabular text-2xl font-bold text-amber-400 mt-0.5">
              {usersWithAnyRoleCount}
            </p>
          </div>
          <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0" />
        </div>
        <div className="studio-panel p-4 rounded-sm flex items-center justify-between">
          <div>
            <p className="text-zinc-400">Usuários Registrados no Chat</p>
            <p className="font-mono-tabular text-2xl font-bold text-white mt-0.5">
              {chatUsers.length}
            </p>
          </div>
          <MessageSquare className="w-5 h-5 text-zinc-400 shrink-0" />
        </div>
      </div>

      {/* Estúdio de Criação de Cargo + Prévia Ao Vivo */}
      <form
        onSubmit={handleSaveRole}
        className="studio-panel-accent p-5 sm:p-6 rounded-sm space-y-5 text-xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Estúdio de Cargos do Chat</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              {editingId ? `Editando: ${name || 'Cargo'}` : 'Criar Novo Cargo em 3 Passos'}
            </h2>
            <p className="text-zinc-400">
              Escolha um modelo pronto ou personalize nome, cor e permissões vendo na hora como fica
              no chat.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetRoleForm}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 border border-zinc-700 text-zinc-200 hover:text-white rounded-sm shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancelar Edição</span>
            </button>
          )}
        </div>

        {/* 1-Click Presets */}
        <div className="space-y-2">
          <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-zinc-400">
            1. Modelos rápidos (opcional — clique para preencher):
          </p>
          <div className="flex flex-wrap gap-2">
            {ROLE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPreset(preset)}
                className="min-h-[36px] inline-flex items-center gap-2 px-3 py-1.5 border border-zinc-800 bg-[#0b0b0e] hover:border-amber-400/60 rounded-sm text-zinc-200 transition-colors"
              >
                <span
                  data-preserve-color="true"
                  style={{ backgroundColor: preset.color }}
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                />
                <span className="font-semibold">{preset.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Builder Grid: Config Left + Live Chat Preview Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-zinc-300 font-medium mb-1.5">
                  Nome do Cargo *
                </label>
                <input
                  type="text"
                  maxLength={40}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Competidor Oficial"
                  className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>

              <div>
                <label className="block text-zinc-300 font-medium mb-1.5">
                  Tag no Chat * (curta)
                </label>
                <input
                  type="text"
                  maxLength={24}
                  required
                  value={displayTag}
                  onChange={(e) => setDisplayTag(e.target.value.toUpperCase())}
                  placeholder="Ex: EDITOR"
                  className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular uppercase"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-zinc-300 font-medium mb-1.5">Cor da Tag</label>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5" data-preserve-color="true">
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setColor(hex)}
                        aria-label={`Cor ${hex}`}
                        style={{ backgroundColor: hex }}
                        className={`w-7 h-7 rounded-sm border transition-transform ${
                          color.toLowerCase() === hex.toLowerCase()
                            ? 'border-white scale-110 ring-2 ring-amber-400/60'
                            : 'border-zinc-700 hover:scale-105'
                        }`}
                      />
                    ))}
                    <input
                      type="color"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      aria-label="Selecionar cor personalizada"
                      className="h-7 w-9 bg-[#121216] border border-zinc-700 rounded-sm cursor-pointer p-0.5"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-zinc-300 font-medium mb-1.5">
                  Prioridade na Ordem (maior aparece primeiro)
                </label>
                <div className="flex items-center gap-1.5">
                  {[
                    { label: 'Normal', val: 10 },
                    { label: 'Destaque', val: 40 },
                    { label: 'Staff', val: 90 },
                  ].map((lvl) => (
                    <button
                      key={lvl.label}
                      type="button"
                      onClick={() => setPriority(lvl.val)}
                      className={`px-2.5 py-2 min-h-[38px] rounded-sm border font-medium transition-colors ${
                        priority === lvl.val
                          ? 'bg-zinc-100 text-zinc-950 border-zinc-100 font-semibold'
                          : 'bg-[#121216] border-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {lvl.label}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={priority}
                    onChange={(e) => setPriority(Number(e.target.value) || 0)}
                    aria-label="Valor numérico de prioridade"
                    className="w-16 min-h-[38px] px-2 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular text-center"
                  />
                </div>
              </div>
            </div>

            {/* Visual Permission Cards */}
            <div className="space-y-2">
              <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-zinc-400">
                2. Permissões deste cargo no chat ao vivo:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {PERMISSION_OPTIONS.map((opt) => {
                  const active = Boolean(permissions[opt.key]);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() =>
                        setPermissions((prev) => ({
                          ...prev,
                          [opt.key]: !prev[opt.key],
                        }))
                      }
                      aria-pressed={active}
                      className={`p-3 rounded-sm border text-left flex items-start justify-between gap-2.5 transition-colors ${
                        active
                          ? 'border-amber-400/70 bg-amber-400/10 text-white'
                          : 'border-zinc-800 bg-[#0b0b0e] text-zinc-300 hover:border-zinc-600'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <p className="font-semibold leading-tight">{opt.title}</p>
                        <p className="text-[11px] text-zinc-400 leading-snug">{opt.desc}</p>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-sm border flex items-center justify-center shrink-0 mt-0.5 ${
                          active
                            ? 'bg-amber-400 border-amber-400 text-zinc-950'
                            : 'border-zinc-700 bg-[#121216]'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Live Chat Preview */}
          <div className="lg:col-span-5 studio-panel p-4 rounded-sm space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2.5">
              <span className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                3. Prévia Real no Chat
              </span>
              <span className="font-mono-tabular text-[11px] text-zinc-500">
                Prioridade P{priority}
              </span>
            </div>

            <div
              data-preserve-color="true"
              style={
                permissions.highlightMessages
                  ? {
                      borderColor: `${color}88`,
                      backgroundColor: `${color}12`,
                    }
                  : undefined
              }
              className="p-3.5 rounded-sm border border-zinc-800 bg-[#08080a] space-y-2 transition-colors"
            >
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-[10px] font-bold text-zinc-200 shrink-0">
                  JP
                </div>
                <span
                  style={{ borderColor: color, color, backgroundColor: `${color}18` }}
                  className="px-2 py-0.5 text-[10px] font-mono-tabular border rounded-sm font-bold tracking-wide"
                >
                  {displayTag.trim() || 'TAG'}
                </span>
                <span className="font-semibold text-white">Editor Exemplo</span>
                <span className="font-mono-tabular text-[10px] text-zinc-500 ml-auto">agora</span>
              </div>
              <p className="text-zinc-200 leading-relaxed pl-8">
                Essa transição na batida do frame 24 ficou absurda! Rumo às Oitavas do CAMP JP.
              </p>
            </div>

            <div className="space-y-1.5 text-[11px] text-zinc-400">
              <p className="font-medium text-zinc-300">Resumo selecionado:</p>
              <p>
                {PERMISSION_OPTIONS.filter((p) => Boolean(permissions[p.key]))
                  .map((p) => p.title)
                  .join(' · ') || 'Apenas exibição visual da tag (sem poderes extras)'}
              </p>
            </div>

            <button
              type="submit"
              disabled={Boolean(busyAction) || !name.trim() || !displayTag.trim()}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-45 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{editingId ? 'Salvar Alterações no Cargo' : 'Criar e Ativar Cargo'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Existing Roles Deck */}
      <div className="studio-panel p-5 sm:p-6 rounded-sm space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              Cargos Cadastrados ({sortedRoles.length})
            </h3>
            <p className="text-zinc-400">
              Clique em Editar para alterar cor/permissões ou veja quantos membros usam cada cargo.
            </p>
          </div>
        </div>

        {sortedRoles.length === 0 ? (
          <p className="text-zinc-500 py-4 text-center">
            Nenhum cargo criado ainda. Use os modelos rápidos acima para criar o primeiro em 1
            clique.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {sortedRoles.map((r) => {
              const memberQty = roleMemberCount.get(r.id) || 0;
              const isConfirmingDel = confirmDeleteRoleId === r.id;
              return (
                <div
                  key={r.id}
                  className="p-4 border border-zinc-800/80 bg-[#0b0b0e] rounded-sm flex items-start justify-between gap-3"
                >
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2" data-preserve-color="true">
                      <span
                        style={{
                          borderColor: r.color,
                          color: r.color,
                          backgroundColor: `${r.color}18`,
                        }}
                        className="px-2 py-0.5 text-[11px] font-mono-tabular border rounded-sm font-bold"
                      >
                        {r.displayTag}
                      </span>
                      <span className="font-semibold text-white text-sm truncate">{r.name}</span>
                      <span className="text-[11px] font-mono-tabular text-zinc-500">
                        P{r.priority}
                      </span>
                    </div>

                    <p className="text-[11px] text-zinc-400">
                      <span className="font-mono-tabular text-zinc-200 font-semibold">
                        {memberQty}
                      </span>{' '}
                      {memberQty === 1 ? 'membro com este cargo' : 'membros com este cargo'} ·{' '}
                      {[
                        r.permissions?.highlightMessages && 'Destaque',
                        r.permissions?.canBypassSlowMode && 'Sem slow',
                        r.permissions?.canSendWhenLocked && 'Fala travado',
                        r.permissions?.canDeleteMessages && 'Apaga msgs',
                        r.permissions?.canMuteUsers && 'Silencia',
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Somente tag visual'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditRole(r)}
                      className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 border border-zinc-800 hover:border-amber-400/60 text-zinc-200 rounded-sm"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>

                    {isConfirmingDel ? (
                      <div className="flex items-center gap-1 border border-red-800/70 bg-red-950/30 px-2 py-1 rounded-sm">
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => {
                            setConfirmDeleteRoleId(null);
                            void runAction(
                              `del-role-${r.id}`,
                              async () => {
                                await adminAction('delete-chat-role', { roleId: r.id });
                                if (editingId === r.id) resetRoleForm();
                              },
                              `Cargo "${r.name}" excluído.`,
                            );
                          }}
                          className="px-2 py-1 text-[11px] font-semibold bg-red-500 text-white rounded-sm"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRoleId(null)}
                          className="px-1.5 py-1 text-[11px] text-zinc-400 hover:text-white"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => setConfirmDeleteRoleId(r.id)}
                        className="min-h-[36px] p-2 border border-zinc-800 hover:border-red-700 text-zinc-400 hover:text-red-400 rounded-sm"
                        title="Excluir cargo"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Visual User Role Assignment */}
      <div className="studio-panel p-5 sm:p-6 rounded-sm space-y-5 text-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-medium text-amber-400">
              <UserCheck className="w-4 h-4" />
              <span>Dar ou Remover Cargos dos Membros</span>
            </div>
            <h3 className="font-display text-lg font-bold text-white">
              Gerenciador Visual por Usuário
            </h3>
            <p className="text-zinc-400">
              Busque pelo nome exibido no chat — não precisa decorar códigos longos.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Buscar nome ou cargo..."
                className="w-full sm:w-60 min-h-[40px] pl-8 pr-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>

            <div className="inline-flex border border-zinc-800 bg-[#0b0b0e] p-1 rounded-sm">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'with_roles', label: 'Com Cargo' },
                  { id: 'no_roles', label: 'Sem Cargo' },
                  { id: 'active', label: 'Mais Ativos' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setUserFilter(f.id)}
                  className={`px-2.5 py-1 rounded-sm transition-colors whitespace-nowrap ${
                    userFilter === f.id
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Users Roster */}
          <div className="lg:col-span-6 max-h-[380px] overflow-y-auto space-y-2 border border-zinc-800/80 bg-[#08080a] p-3 rounded-sm">
            {filteredUsers.length === 0 ? (
              <p className="text-zinc-500 py-8 text-center">
                Nenhum usuário encontrado neste filtro.
              </p>
            ) : (
              filteredUsers.map((u) => {
                const active = u.userUuid === selectedUserUuid;
                return (
                  <button
                    key={u.userUuid}
                    type="button"
                    onClick={() => selectUserForRoles(u)}
                    className={`w-full text-left p-3 rounded-sm border transition-colors flex items-center justify-between gap-3 ${
                      active
                        ? 'border-amber-400/80 bg-amber-400/10'
                        : 'border-zinc-800/80 bg-[#111115] hover:border-zinc-600'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ParticipantAvatar
                        name={u.currentName || 'Visitante'}
                        avatarUrl={u.avatarUrl}
                        channelUrl={u.channelUrl}
                        sizeClass="w-9 h-9"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-white truncate">
                            {u.currentName || 'Visitante'}
                          </p>
                          {(u.activeMute || u.activeBan) && (
                            <AlertCircle
                              className="w-3.5 h-3.5 text-red-400 shrink-0"
                              aria-label="Usuário com punição ativa"
                            />
                          )}
                        </div>
                        <p className="font-mono-tabular text-[11px] text-zinc-500">
                          {u.messageCount || 0} msg(s) · ID ····{u.userUuid.slice(-6)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap justify-end gap-1 shrink-0 max-w-[45%]" data-preserve-color="true">
                      {u.roles.length === 0 ? (
                        <span className="text-[10px] text-zinc-500 font-mono-tabular">Sem cargo</span>
                      ) : (
                        u.roles.map((r) => (
                          <span
                            key={r.id}
                            style={{
                              borderColor: r.color,
                              color: r.color,
                              backgroundColor: `${r.color}18`,
                            }}
                            className="px-1.5 py-0.5 text-[10px] font-mono-tabular border rounded-sm font-semibold"
                          >
                            {r.displayTag}
                          </span>
                        ))
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Right Active User Role Editor */}
          <div className="lg:col-span-6 border border-zinc-800/80 bg-[#0b0b0e] p-5 rounded-sm space-y-5">
            {selectedUser ? (
              <>
                <div className="flex items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <ParticipantAvatar
                      name={selectedUser.currentName || 'Visitante'}
                      avatarUrl={selectedUser.avatarUrl}
                      channelUrl={selectedUser.channelUrl}
                      sizeClass="w-11 h-11"
                    />
                    <div className="min-w-0">
                      <p className="font-display font-bold text-white text-base truncate">
                        {selectedUser.currentName || 'Visitante'}
                      </p>
                      <p className="font-mono-tabular text-[11px] text-zinc-500">
                        {selectedUser.messageCount || 0} mensagens · ID {selectedUser.userUuid.slice(0, 8)}...
                      </p>
                    </div>
                  </div>
                  {assignedRoleIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAssignedRoleIds([])}
                      className="text-[11px] text-zinc-400 hover:text-red-300 border border-zinc-800 px-2.5 py-1 rounded-sm shrink-0"
                    >
                      Limpar Cargos
                    </button>
                  )}
                </div>

                {sortedRoles.length === 0 ? (
                  <p className="text-zinc-500 py-4">Crie pelo menos um cargo acima para atribuir.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {sortedRoles.map((r) => {
                      const checked = assignedRoleIds.includes(r.id);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => toggleAssignedRole(r.id)}
                          aria-pressed={checked}
                          className={`p-3 rounded-sm border text-left flex items-center justify-between gap-2.5 transition-colors ${
                            checked
                              ? 'border-amber-400 bg-amber-400/15 text-white'
                              : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-white'
                          }`}
                        >
                          <div className="min-w-0 space-y-1" data-preserve-color="true">
                            <span
                              style={{ borderColor: r.color, color: r.color }}
                              className="inline-block px-1.5 py-0.5 text-[10px] font-mono-tabular border rounded-sm font-bold"
                            >
                              {r.displayTag}
                            </span>
                            <p className="font-semibold text-zinc-100 truncate">{r.name}</p>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-sm border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-amber-400 border-amber-400 text-zinc-950'
                                : 'border-zinc-700 bg-[#08080a]'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
                  <span className="text-[11px] font-mono-tabular text-zinc-400">
                    {hasUnsavedUserRoleChanges
                      ? 'Alterações pendentes — clique em Salvar'
                      : `${assignedRoleIds.length} cargo(s) selecionado(s)`}
                  </span>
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
                        `Cargos atualizados para ${selectedUser.currentName}!`,
                      )
                    }
                    className={`min-h-[42px] px-5 py-2 font-bold rounded-sm transition-colors disabled:opacity-45 ${
                      hasUnsavedUserRoleChanges
                        ? 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
                        : 'bg-zinc-100 hover:bg-white text-zinc-950'
                    }`}
                  >
                    Salvar Cargos deste Usuário
                  </button>
                </div>
              </>
            ) : (
              <div className="py-12 text-center space-y-2">
                <UserCheck className="w-7 h-7 text-zinc-600 mx-auto" />
                <p className="text-zinc-300 font-medium">Selecione um usuário na lista ao lado</p>
                <p className="text-[11px] text-zinc-500 max-w-xs mx-auto">
                  Clique no nome de qualquer participante ou espectador que apareceu no chat para
                  marcar ou remover os cargos dele.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
