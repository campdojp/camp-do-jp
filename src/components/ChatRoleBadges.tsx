import { Crown } from 'lucide-react';
import type { ChatRole, ChatUserRoleAssignment } from '../types/championship';

export function normalizeChatTargetKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.\-@]/g, '')
    .slice(0, 120);
}

export function resolveRolesForMessage(
  params: {
    senderDeviceId?: string;
    senderUid?: string;
    channelName?: string;
  },
  roles: ChatRole[],
  userRoles: ChatUserRoleAssignment[],
): ChatRole[] {
  if (roles.length === 0 || userRoles.length === 0) return [];
  const candidateKeys = new Set<string>();
  if (params.senderUid) {
    candidateKeys.add(normalizeChatTargetKey(`uid:${params.senderUid}`));
    candidateKeys.add(normalizeChatTargetKey(params.senderUid));
  }
  if (params.senderDeviceId) {
    candidateKeys.add(normalizeChatTargetKey(`dev:${params.senderDeviceId}`));
    candidateKeys.add(normalizeChatTargetKey(params.senderDeviceId));
  }
  if (params.channelName) {
    candidateKeys.add(normalizeChatTargetKey(`ch:${params.channelName}`));
    candidateKeys.add(normalizeChatTargetKey(params.channelName));
  }

  const matchedRoleIds = new Set<string>();
  for (const assignment of userRoles) {
    if (candidateKeys.has(normalizeChatTargetKey(assignment.targetKey))) {
      for (const rid of assignment.roleIds || []) {
        matchedRoleIds.add(rid);
      }
    }
  }

  if (matchedRoleIds.size === 0) return [];
  return roles
    .filter((r) => matchedRoleIds.has(r.id))
    .sort((a, b) => (a.displayOrder ?? 100) - (b.displayOrder ?? 100) || a.name.localeCompare(b.name));
}

export function ChatRoleBadge({ role }: { role: ChatRole }) {
  const color = /^#[0-9a-fA-F]{6}$/.test(role.color) ? role.color : '#f59e0b';
  return (
    <span
      className="inline-flex items-center px-1.5 py-0.5 rounded-sm text-[10px] font-mono-tabular font-semibold uppercase tracking-wider leading-none shrink-0"
      style={{
        color,
        backgroundColor: `${color}20`,
        border: `1px solid ${color}75`,
      }}
    >
      {role.name}
    </span>
  );
}

export function OrganizerRoleBadge() {
  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm text-[10px] font-mono-tabular font-semibold uppercase tracking-wider leading-none shrink-0 text-amber-300 bg-amber-400/15 border border-amber-400/60">
      <Crown className="w-2.5 h-2.5 shrink-0" />
      <span>ORGANIZADOR</span>
    </span>
  );
}
