import type { Group, Matchup, VoterReceipt } from '../types/championship';
import { getVotingStatusInfo } from './votingRules';

const FAVORITES_STORAGE_KEY = 'campjp:favorite-participants:v1';
const MAX_FAVORITES = 24;
export const PASSPORT_UPDATED_EVENT = 'campjp:passport-updated';

export function loadFavoriteParticipantIds(): string[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .map((item) => String(item || '').trim())
          .filter(Boolean),
      ),
    ).slice(0, MAX_FAVORITES);
  } catch {
    return [];
  }
}

export function saveFavoriteParticipantIds(ids: string[]): string[] {
  const clean = Array.from(
    new Set(ids.map((id) => id.trim()).filter(Boolean)),
  ).slice(0, MAX_FAVORITES);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(clean));
      window.dispatchEvent(new CustomEvent(PASSPORT_UPDATED_EVENT, { detail: { favoriteIds: clean } }));
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
  return clean;
}

export function toggleFavoriteParticipantId(currentIds: string[], participantId: string): {
  ids: string[];
  added: boolean;
} {
  const id = participantId.trim();
  if (!id) return { ids: currentIds, added: false };
  const exists = currentIds.includes(id);
  const next = exists ? currentIds.filter((item) => item !== id) : [id, ...currentIds];
  return {
    ids: next.slice(0, MAX_FAVORITES),
    added: !exists,
  };
}

export function toggleFavoriteParticipant(participantId: string): {
  ids: string[];
  added: boolean;
} {
  const current = loadFavoriteParticipantIds();
  const result = toggleFavoriteParticipantId(current, participantId);
  const saved = saveFavoriteParticipantIds(result.ids);
  return { ids: saved, added: result.added };
}

export interface PendingContestItem {
  id: string;
  kind: 'group' | 'knockout' | 'tiebreaker';
  label: string;
  href: string;
  voted: boolean;
}

export interface FanProgressSummary {
  totalOpenContests: number;
  votedOpenContests: number;
  pendingOpenContests: PendingContestItem[];
  allOpenContests: PendingContestItem[];
  totalReceiptsCount: number;
  completionPct: number;
}

/**
 * Calcula o progresso local do visitante (zero login) cruzando votações abertas
 * com os recibos confirmados do próprio dispositivo.
 */
export function computeFanProgress(params: {
  groups: Group[];
  matchups: Matchup[];
  receipts: Record<string, VoterReceipt | null | undefined>;
  nowMs?: number;
}): FanProgressSummary {
  const { groups, matchups, receipts, nowMs = Date.now() } = params;
  const allOpenContests: PendingContestItem[] = [];

  for (const g of groups) {
    if (getVotingStatusInfo(g, nowMs).effectiveStatus !== 'open') continue;
    allOpenContests.push({
      id: g.id,
      kind: 'group',
      label: g.name,
      href: `/grupos/${g.id}`,
      voted: Boolean(receipts[g.id]),
    });
  }

  for (const m of matchups) {
    if (getVotingStatusInfo(m, nowMs).effectiveStatus !== 'open') continue;
    if (!m.participantAId || !m.participantBId) continue;
    allOpenContests.push({
      id: m.id,
      kind: m.stage === 'tiebreaker' ? 'tiebreaker' : 'knockout',
      label: m.label,
      href: `/chaveamento?duelo=${encodeURIComponent(m.id)}`,
      voted: Boolean(receipts[m.id]),
    });
  }

  const votedOpenContests = allOpenContests.filter((c) => c.voted).length;
  const pendingOpenContests = allOpenContests.filter((c) => !c.voted);
  const totalOpenContests = allOpenContests.length;
  const totalReceiptsCount = Object.values(receipts).filter(Boolean).length;
  const completionPct =
    totalOpenContests > 0 ? Math.round((votedOpenContests / totalOpenContests) * 100) : 0;

  return {
    totalOpenContests,
    votedOpenContests,
    pendingOpenContests,
    allOpenContests,
    totalReceiptsCount,
    completionPct,
  };
}
