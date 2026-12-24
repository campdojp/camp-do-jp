import type {
  ChatIdentitySnapshot,
  DeviceFingerprint,
  DqBrowserCollisionCluster,
  DqDossierReport,
  DqEditorCandidateAssessment,
  DqLinkedChatIdentity,
  Group,
  KnockoutStage,
  Matchup,
  Participant,
  VoteForensicsBurstEvent,
  VoteForensicsCandidateSummary,
  VoteForensicsContestOption,
  VoteForensicsCrossMatchupLink,
  VoteForensicsIpCluster,
  VoteForensicsLedgerEntry,
  VoteForensicsReport,
  VoteForensicsSubnetCluster,
  VoteRecord,
} from '../types/championship.js';
import { getKnockoutStageLabel } from './votingRules.js';

export function normalizeClientIp(raw: string | string[] | null | undefined): string {
  const firstRaw = Array.isArray(raw) ? raw[0] || '' : raw || '';
  if (!firstRaw) return '';
  let candidate = firstRaw.split(',')[0]?.trim() || '';
  if (!candidate || candidate.toLowerCase() === 'unknown') return '';

  // Strip IPv6 brackets e.g. [::1]:3000
  if (candidate.startsWith('[')) {
    const closeIdx = candidate.indexOf(']');
    if (closeIdx > 1) {
      candidate = candidate.slice(1, closeIdx);
    }
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    // Strip port from IPv4:port
    candidate = candidate.replace(/:\d+$/, '');
  }

  if (candidate.toLowerCase().startsWith('::ffff:')) {
    candidate = candidate.slice(7);
  }

  return candidate.slice(0, 80);
}

export function computeIpPrefix(ip: string): string {
  const clean = normalizeClientIp(ip);
  if (!clean) return '';

  // IPv4 /24
  const v4Match = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4Match) {
    return `${v4Match[1]}.${v4Match[2]}.${v4Match[3]}.0/24`;
  }

  // IPv6 /48
  if (clean.includes(':')) {
    const parts = clean.split(':').filter(Boolean);
    if (parts.length >= 3) {
      return `${parts.slice(0, 3).join(':')}::/48`;
    }
    return `${clean}/64`;
  }

  return '';
}

export function parseDeviceFingerprint(rawUa: string | null | undefined): DeviceFingerprint {
  const ua = (rawUa || '').trim();
  if (!ua) {
    return {
      os: 'Desconhecido',
      osVersion: '',
      browserFamily: 'Desconhecido',
      label: 'Dispositivo não registrado',
    };
  }
  const low = ua.toLowerCase();

  let os = 'Outro SO';
  let osVersion = '';
  if (low.includes('iphone')) {
    os = 'iPhone';
    const m = ua.match(/OS (\d+[_\d]*)/i);
    osVersion = m ? `iOS ${m[1].replace(/_/g, '.')}` : 'iOS';
  } else if (low.includes('ipad')) {
    os = 'iPad';
    const m = ua.match(/OS (\d+[_\d]*)/i);
    osVersion = m ? `iPadOS ${m[1].replace(/_/g, '.')}` : 'iPadOS';
  } else if (low.includes('android')) {
    os = 'Android';
    const m = ua.match(/Android (\d+(?:\.\d+)?)/i);
    osVersion = m ? `Android ${m[1]}` : 'Android';
  } else if (low.includes('windows nt')) {
    os = 'Windows';
    const m = ua.match(/Windows NT (\d+\.\d+)/i);
    osVersion = m ? (m[1] === '10.0' ? 'Win10/11' : `WinNT ${m[1]}`) : 'Windows';
  } else if (low.includes('mac os x') || low.includes('macintosh')) {
    os = 'macOS';
    const m = ua.match(/Mac OS X (\d+[_\d]*)/i);
    osVersion = m ? `macOS ${m[1].replace(/_/g, '.')}` : 'macOS';
  } else if (low.includes('cros')) {
    os = 'ChromeOS';
    osVersion = 'ChromeOS';
  } else if (low.includes('linux')) {
    os = 'Linux';
    osVersion = 'Linux';
  }

  let browserFamily = 'Navegador';
  if (
    low.includes('bot') ||
    low.includes('crawler') ||
    low.includes('spider') ||
    low.includes('curl/') ||
    low.includes('python-requests')
  ) {
    browserFamily = 'Bot / Script';
  } else if (low.includes('edg/') || low.includes('edga/') || low.includes('edgios/')) {
    browserFamily = 'Edge';
  } else if (low.includes('opr/') || low.includes('opera')) {
    browserFamily = 'Opera';
  } else if (low.includes('samsungbrowser/')) {
    browserFamily = 'Samsung Internet';
  } else if (low.includes('wv)') || (low.includes('android') && low.includes('version/'))) {
    browserFamily = 'WebView';
  } else if (low.includes('crios/') || low.includes('chrome/')) {
    browserFamily = 'Chrome';
  } else if (low.includes('fxios/') || low.includes('firefox/')) {
    browserFamily = 'Firefox';
  } else if (low.includes('safari/') && !low.includes('chrome/')) {
    browserFamily = 'Safari';
  }

  return {
    os,
    osVersion,
    browserFamily,
    label: `${os} · ${browserFamily}`,
  };
}

export function summarizeUserAgent(rawUa: string | null | undefined): string {
  return parseDeviceFingerprint(rawUa).label;
}

function toIsoAndMs(value: unknown): { iso: string; ms: number } {
  if (value instanceof Date) {
    const ms = value.getTime();
    return { iso: Number.isFinite(ms) ? value.toISOString() : '', ms: Number.isFinite(ms) ? ms : 0 };
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return {
      iso: Number.isFinite(ms) ? new Date(ms).toISOString() : value,
      ms: Number.isFinite(ms) ? ms : 0,
    };
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { iso: new Date(value).toISOString(), ms: value };
  }
  return { iso: '', ms: 0 };
}

interface NormalizedVoteRow {
  id: string;
  contestId: string;
  contestLabel: string;
  stageCategory: 'groups' | KnockoutStage;
  stageLabel: string;
  participantId: string;
  participantName: string;
  voterId: string;
  userUuid: string;
  voterIp: string;
  voterIpPrefix: string;
  userAgent: string;
  deviceLabel: string;
  createdAtIso: string;
  updatedAtIso: string;
  sortMs: number;
}

const BURST_MAX_GAP_MS = 90_000;
const BURST_MIN_VOTES = 3;

export function buildVoteForensicsReport(params: {
  votes: VoteRecord[];
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  scope?: string;
  search?: string;
  maxLedgerRows?: number;
}): VoteForensicsReport {
  const scope = (params.scope || 'all').trim() || 'all';
  const search = (params.search || '').trim().toLowerCase();
  const maxLedgerRows = Math.max(50, Math.min(params.maxLedgerRows ?? 500, 1500));

  const groupMap = new Map(params.groups.map((g) => [g.id, g]));
  const matchupMap = new Map(params.matchups.map((m) => [m.id, m]));
  const participantMap = new Map(params.participants.map((p) => [p.id, p]));

  const resolveContestMeta = (
    contestId: string,
  ): { label: string; stageCategory: 'groups' | KnockoutStage; stageLabel: string; matchOrder: number } => {
    const g = groupMap.get(contestId);
    if (g) {
      return {
        label: g.name,
        stageCategory: 'groups',
        stageLabel: 'Fase de Grupos',
        matchOrder: g.order || 0,
      };
    }
    const m = matchupMap.get(contestId);
    if (m) {
      return {
        label: m.label || m.id.toUpperCase(),
        stageCategory: m.stage,
        stageLabel: getKnockoutStageLabel(m.stage),
        matchOrder: m.matchOrder || 0,
      };
    }
    return {
      label: contestId.toUpperCase(),
      stageCategory: 'groups',
      stageLabel: 'Disputa',
      matchOrder: 999,
    };
  };

  // Normalize all votes in DB
  const allRows: NormalizedVoteRow[] = params.votes.map((v) => {
    const meta = resolveContestMeta(v.groupId);
    const p = participantMap.get(v.participantId);
    const voterIp = normalizeClientIp(v.voterIp);
    const voterIpPrefix = (v.voterIpPrefix || '').trim() || computeIpPrefix(voterIp);
    const userAgent = (v.voterUserAgent || '').trim();
    const created = toIsoAndMs(v.createdAt);
    const updated = toIsoAndMs(v.updatedAt);
    const sortMs = updated.ms || created.ms;
    return {
      id: v.id,
      contestId: v.groupId,
      contestLabel: meta.label,
      stageCategory: meta.stageCategory,
      stageLabel: meta.stageLabel,
      participantId: v.participantId,
      participantName: p?.name || v.participantId,
      voterId: v.voterId,
      userUuid: (v.userUuid || '').trim(),
      voterIp,
      voterIpPrefix,
      userAgent,
      deviceLabel: userAgent ? summarizeUserAgent(userAgent) : 'Sem UA salvo',
      createdAtIso: created.iso || updated.iso,
      updatedAtIso: updated.iso || created.iso,
      sortMs,
    };
  });

  // Global maps across entire tournament (vital so Quartas isolated voters & cross-matchup overlap are exact)
  const voterContestsGlobal = new Map<string, Set<string>>();
  const contestOptionAgg = new Map<string, { total: number; withIp: number }>();

  for (const row of allRows) {
    if (!voterContestsGlobal.has(row.voterId)) {
      voterContestsGlobal.set(row.voterId, new Set());
    }
    voterContestsGlobal.get(row.voterId)!.add(row.contestId);

    const prev = contestOptionAgg.get(row.contestId) || { total: 0, withIp: 0 };
    prev.total += 1;
    if (row.voterIp) prev.withIp += 1;
    contestOptionAgg.set(row.contestId, prev);
  }

  // Build contest options (all known groups & matchups with votes or existing in stage)
  const seenContestIds = new Set<string>([
    ...params.groups.map((g) => g.id),
    ...params.matchups.map((m) => m.id),
    ...Array.from(contestOptionAgg.keys()),
  ]);

  const contestOptions: VoteForensicsContestOption[] = Array.from(seenContestIds)
    .map((id) => {
      const meta = resolveContestMeta(id);
      const agg = contestOptionAgg.get(id) || { total: 0, withIp: 0 };
      return {
        id,
        label: meta.label,
        stage: meta.stageLabel,
        stageCategory: meta.stageCategory,
        totalVotes: agg.total,
        votesWithIp: agg.withIp,
        matchOrder: meta.matchOrder,
      };
    })
    .filter((opt) => opt.totalVotes > 0)
    .sort((a, b) => {
      const stageWeight = (s: VoteForensicsContestOption['stageCategory']) => {
        switch (s) {
          case 'final':
            return 6;
          case 'semifinals':
            return 5;
          case 'quarterfinals':
            return 4;
          case 'round_of_16':
            return 3;
          case 'round_of_32':
            return 2;
          default:
            return 1;
        }
      };
      const diff = stageWeight(b.stageCategory) - stageWeight(a.stageCategory);
      if (diff !== 0) return diff;
      return a.matchOrder - b.matchOrder;
    });

  // Scope filter predicate
  const matchesScope = (row: NormalizedVoteRow): boolean => {
    if (scope === 'all') return true;
    if (scope === 'knockout') return row.stageCategory !== 'groups';
    if (
      scope === 'groups' ||
      scope === 'round_of_32' ||
      scope === 'round_of_16' ||
      scope === 'quarterfinals' ||
      scope === 'semifinals' ||
      scope === 'final'
    ) {
      return row.stageCategory === scope;
    }
    return row.contestId === scope;
  };

  const scopeRows = allRows.filter(matchesScope);

  // Per-scope IP maps & burst clustering
  const ipRowMap = new Map<string, NormalizedVoteRow[]>();
  const subnetRowMap = new Map<string, NormalizedVoteRow[]>();
  const contestTotalsInScope = new Map<string, number>();
  const candidateRowsMap = new Map<string, NormalizedVoteRow[]>();

  for (const row of scopeRows) {
    contestTotalsInScope.set(row.contestId, (contestTotalsInScope.get(row.contestId) || 0) + 1);

    const candKey = `${row.contestId}::${row.participantId}`;
    if (!candidateRowsMap.has(candKey)) candidateRowsMap.set(candKey, []);
    candidateRowsMap.get(candKey)!.push(row);

    if (row.voterIp) {
      if (!ipRowMap.has(row.voterIp)) ipRowMap.set(row.voterIp, []);
      ipRowMap.get(row.voterIp)!.push(row);
    }
    if (row.voterIpPrefix) {
      if (!subnetRowMap.has(row.voterIpPrefix)) subnetRowMap.set(row.voterIpPrefix, []);
      subnetRowMap.get(row.voterIpPrefix)!.push(row);
    }
  }

  // Track which vote IDs belong to a burst event & their time gap from previous vote for same candidate
  const gapByVoteId = new Map<string, number | null>();
  const burstVoteIds = new Set<string>();
  const burstEvents: VoteForensicsBurstEvent[] = [];
  const burstsByCandKey = new Map<string, number>();

  for (const [candKey, rows] of candidateRowsMap.entries()) {
    const sortedAsc = [...rows].sort((a, b) => a.sortMs - b.sortMs);
    let currentCluster: NormalizedVoteRow[] = [];

    const flushCluster = () => {
      if (currentCluster.length >= BURST_MIN_VOTES) {
        for (const r of currentCluster) burstVoteIds.add(r.id);
        const startMs = currentCluster[0].sortMs;
        const endMs = currentCluster[currentCluster.length - 1].sortMs;
        const durationSeconds = Math.max(0, Math.round((endMs - startMs) / 1000));
        const avgGapSeconds =
          currentCluster.length > 1
            ? Math.round((durationSeconds / (currentCluster.length - 1)) * 10) / 10
            : 0;
        const isolatedInBurst = currentCluster.filter(
          (r) => (voterContestsGlobal.get(r.voterId)?.size || 1) === 1,
        ).length;
        const withIp = currentCluster.filter((r) => Boolean(r.voterIp));
        const uniqueIps = new Set(withIp.map((r) => r.voterIp)).size;

        burstsByCandKey.set(candKey, (burstsByCandKey.get(candKey) || 0) + 1);
        burstEvents.push({
          id: `${candKey}_${startMs}`,
          contestId: currentCluster[0].contestId,
          contestLabel: currentCluster[0].contestLabel,
          participantId: currentCluster[0].participantId,
          participantName: currentCluster[0].participantName,
          voteCount: currentCluster.length,
          durationSeconds,
          avgGapSeconds,
          isolatedVotersInBurst: isolatedInBurst,
          uniqueIpsInBurst: uniqueIps,
          votesWithIpInBurst: withIp.length,
          startedAt: currentCluster[0].updatedAtIso || currentCluster[0].createdAtIso,
          endedAt:
            currentCluster[currentCluster.length - 1].updatedAtIso ||
            currentCluster[currentCluster.length - 1].createdAtIso,
        });
      }
      currentCluster = [];
    };

    for (let i = 0; i < sortedAsc.length; i += 1) {
      const row = sortedAsc[i];
      const prev = i > 0 ? sortedAsc[i - 1] : null;
      const gapMs = prev && row.sortMs > 0 && prev.sortMs > 0 ? row.sortMs - prev.sortMs : null;
      gapByVoteId.set(row.id, gapMs !== null ? Math.round(gapMs / 1000) : null);

      if (currentCluster.length === 0) {
        currentCluster.push(row);
      } else if (gapMs !== null && gapMs <= BURST_MAX_GAP_MS) {
        currentCluster.push(row);
      } else {
        flushCluster();
        currentCluster.push(row);
      }
    }
    flushCluster();
  }

  burstEvents.sort((a, b) => b.voteCount - a.voteCount || b.startedAt.localeCompare(a.startedAt));

  // Build IP Clusters (IPs with >= 2 votes in scope, OR >= 2 distinct voterIds anywhere in scope)
  const ipClusters: VoteForensicsIpCluster[] = [];
  const ipSameContestCounts = new Map<string, number>(); // `${ip}::${contestId}` -> count

  for (const row of scopeRows) {
    if (!row.voterIp) continue;
    const key = `${row.voterIp}::${row.contestId}`;
    ipSameContestCounts.set(key, (ipSameContestCounts.get(key) || 0) + 1);
  }

  for (const [ip, rows] of ipRowMap.entries()) {
    const distinctVoters = new Set(rows.map((r) => r.voterId));
    const perContestVoters = new Map<string, Set<string>>();
    const perContestVotes = new Map<string, number>();
    const breakdownMap = new Map<
      string,
      {
        contestId: string;
        contestLabel: string;
        participantId: string;
        participantName: string;
        votes: number;
        voters: Set<string>;
      }
    >();
    const deviceSet = new Set<string>();
    let minMs = Infinity;
    let maxMs = 0;

    for (const r of rows) {
      if (!perContestVoters.has(r.contestId)) perContestVoters.set(r.contestId, new Set());
      perContestVoters.get(r.contestId)!.add(r.voterId);
      perContestVotes.set(r.contestId, (perContestVotes.get(r.contestId) || 0) + 1);

      const bKey = `${r.contestId}::${r.participantId}`;
      const existing = breakdownMap.get(bKey) || {
        contestId: r.contestId,
        contestLabel: r.contestLabel,
        participantId: r.participantId,
        participantName: r.participantName,
        votes: 0,
        voters: new Set<string>(),
      };
      existing.votes += 1;
      existing.voters.add(r.voterId);
      breakdownMap.set(bKey, existing);

      if (r.deviceLabel) deviceSet.add(r.deviceLabel);
      if (r.sortMs > 0) {
        if (r.sortMs < minMs) minMs = r.sortMs;
        if (r.sortMs > maxMs) maxMs = r.sortMs;
      }
    }

    let sameContestMaxVotes = 0;
    let sameContestDuplicates = 0;
    for (const count of perContestVotes.values()) {
      if (count > sameContestMaxVotes) sameContestMaxVotes = count;
      if (count > 1) sameContestDuplicates += count - 1;
    }

    // Include every IP that either voted >= 2 times in scope or used >= 2 distinct voterIds
    if (rows.length < 2 && distinctVoters.size < 2) continue;

    const riskLevel: 'high' | 'medium' | 'low' =
      sameContestDuplicates >= 2 || sameContestMaxVotes >= 3
        ? 'high'
        : sameContestDuplicates >= 1 || distinctVoters.size >= 2
          ? 'medium'
          : 'low';

    ipClusters.push({
      ip,
      ipPrefix: rows[0]?.voterIpPrefix || computeIpPrefix(ip),
      totalVotes: rows.length,
      distinctVoterIds: distinctVoters.size,
      distinctDevices: deviceSet.size,
      sameContestMaxVotes,
      sameContestDuplicates,
      contestsCount: perContestVotes.size,
      candidatesBreakdown: Array.from(breakdownMap.values())
        .map((b) => ({
          contestId: b.contestId,
          contestLabel: b.contestLabel,
          participantId: b.participantId,
          participantName: b.participantName,
          votes: b.votes,
          distinctVoters: b.voters.size,
        }))
        .sort((a, b) => b.votes - a.votes),
      deviceLabels: Array.from(deviceSet).slice(0, 6),
      firstSeenAt: Number.isFinite(minMs) ? new Date(minMs).toISOString() : rows[0].createdAtIso,
      lastSeenAt: maxMs > 0 ? new Date(maxMs).toISOString() : rows[0].updatedAtIso,
      riskLevel,
    });
  }

  ipClusters.sort(
    (a, b) =>
      b.sameContestDuplicates - a.sameContestDuplicates ||
      b.distinctVoterIds - a.distinctVoterIds ||
      b.totalVotes - a.totalVotes,
  );

  // Subnet /24 Clusters (>= 3 votes or >= 2 unique IPs on same prefix)
  const subnetClusters: VoteForensicsSubnetCluster[] = [];
  for (const [ipPrefix, rows] of subnetRowMap.entries()) {
    const uniqueIps = new Set(rows.map((r) => r.voterIp).filter(Boolean));
    const distinctVoters = new Set(rows.map((r) => r.voterId));
    if (rows.length < 3 && uniqueIps.size < 2) continue;

    const perContest = new Map<string, number>();
    const topCandMap = new Map<string, { contestLabel: string; participantName: string; votes: number }>();
    let minMs = Infinity;
    let maxMs = 0;

    for (const r of rows) {
      perContest.set(r.contestId, (perContest.get(r.contestId) || 0) + 1);
      const tKey = `${r.contestId}::${r.participantId}`;
      const prev = topCandMap.get(tKey) || {
        contestLabel: r.contestLabel,
        participantName: r.participantName,
        votes: 0,
      };
      prev.votes += 1;
      topCandMap.set(tKey, prev);
      if (r.sortMs > 0) {
        if (r.sortMs < minMs) minMs = r.sortMs;
        if (r.sortMs > maxMs) maxMs = r.sortMs;
      }
    }

    let sameContestDuplicates = 0;
    for (const c of perContest.values()) {
      if (c > 1) sameContestDuplicates += c - 1;
    }

    subnetClusters.push({
      ipPrefix,
      totalVotes: rows.length,
      uniqueIps: uniqueIps.size,
      distinctVoterIds: distinctVoters.size,
      sameContestDuplicates,
      contestsCount: perContest.size,
      topCandidates: Array.from(topCandMap.values())
        .sort((a, b) => b.votes - a.votes)
        .slice(0, 5),
      firstSeenAt: Number.isFinite(minMs) ? new Date(minMs).toISOString() : rows[0].createdAtIso,
      lastSeenAt: maxMs > 0 ? new Date(maxMs).toISOString() : rows[0].updatedAtIso,
    });
  }

  subnetClusters.sort(
    (a, b) =>
      b.sameContestDuplicates - a.sameContestDuplicates ||
      b.distinctVoterIds - a.distinctVoterIds ||
      b.totalVotes - a.totalVotes,
  );

  // Candidate Anomaly Summaries
  const candidateSummaries: VoteForensicsCandidateSummary[] = [];
  for (const [candKey, rows] of candidateRowsMap.entries()) {
    const first = rows[0];
    const contestTotal = contestTotalsInScope.get(first.contestId) || rows.length;
    const sortedAsc = [...rows].sort((a, b) => a.sortMs - b.sortMs);

    const withIp = rows.filter((r) => Boolean(r.voterIp));
    const uniqueIps = new Set(withIp.map((r) => r.voterIp)).size;
    const sharedIpVotes = withIp.filter(
      (r) => (ipSameContestCounts.get(`${r.voterIp}::${r.contestId}`) || 0) > 1,
    ).length;

    const isolatedCount = rows.filter(
      (r) => (voterContestsGlobal.get(r.voterId)?.size || 1) === 1,
    ).length;
    const multiCount = rows.length - isolatedCount;
    const isolatedRatePct = rows.length > 0 ? Math.round((isolatedCount / rows.length) * 1000) / 10 : 0;

    // Two-pointer rolling 60s and 5m peaks + minGap
    let peak60s = 0;
    let peak5m = 0;
    let left60 = 0;
    let left5m = 0;
    let minGapSeconds: number | null = null;

    for (let right = 0; right < sortedAsc.length; right += 1) {
      const t = sortedAsc[right].sortMs;
      if (t <= 0) continue;
      if (right > 0 && sortedAsc[right - 1].sortMs > 0) {
        const gapSec = Math.round((t - sortedAsc[right - 1].sortMs) / 1000);
        if (minGapSeconds === null || gapSec < minGapSeconds) {
          minGapSeconds = gapSec;
        }
      }
      while (sortedAsc[left60].sortMs > 0 && t - sortedAsc[left60].sortMs > 60_000) {
        left60 += 1;
      }
      while (sortedAsc[left5m].sortMs > 0 && t - sortedAsc[left5m].sortMs > 300_000) {
        left5m += 1;
      }
      peak60s = Math.max(peak60s, right - left60 + 1);
      peak5m = Math.max(peak5m, right - left5m + 1);
    }

    const burstCount = burstsByCandKey.get(candKey) || 0;
    const reasons: string[] = [];
    let score = 0;

    if (sharedIpVotes > 0) {
      score += Math.min(45, sharedIpVotes * 10);
      reasons.push(`${sharedIpVotes} voto(s) no mesmo confronto a partir de IP repetido`);
    }
    if (burstCount > 0) {
      score += Math.min(35, burstCount * 12 + (peak60s >= 6 ? 10 : 0));
      reasons.push(`${burstCount} rajada(s) rápida(s) · pico de ${peak60s} voto(s) em 60s`);
    } else if (peak60s >= 4) {
      score += 16;
      reasons.push(`Pico de ${peak60s} voto(s) em 60s`);
    }
    if (rows.length >= 5 && isolatedRatePct >= 55) {
      score += isolatedRatePct >= 75 ? 25 : 15;
      reasons.push(`${isolatedRatePct}% dos votos vieram de dispositivos que só votaram nesta disputa`);
    }
    if (rows.length >= 5 && minGapSeconds !== null && minGapSeconds <= 3) {
      score += 10;
      reasons.push(`Menor intervalo consecutivo: ${minGapSeconds}s`);
    }

    candidateSummaries.push({
      contestId: first.contestId,
      contestLabel: first.contestLabel,
      stageLabel: first.stageLabel,
      participantId: first.participantId,
      participantName: first.participantName,
      totalVotes: rows.length,
      sharePct: contestTotal > 0 ? Math.round((rows.length / contestTotal) * 1000) / 10 : 0,
      votesWithIp: withIp.length,
      uniqueIps,
      sharedIpVotes,
      isolatedSingleContestVotes: isolatedCount,
      isolatedRatePct,
      multiContestVotes: multiCount,
      peak60sVotes: peak60s,
      peak5mVotes: peak5m,
      burstClusterCount: burstCount,
      minGapSeconds,
      anomalyScore: Math.min(100, score),
      anomalyReasons: reasons,
    });
  }

  candidateSummaries.sort(
    (a, b) => b.anomalyScore - a.anomalyScore || b.totalVotes - a.totalVotes,
  );

  // Cross-Matchup Voter Overlap: for each candidate in scope, find co-voted candidates in OTHER contests
  const globalCandidateVoters = new Map<
    string,
    {
      contestId: string;
      contestLabel: string;
      participantId: string;
      participantName: string;
      voterIds: Set<string>;
      ips: Set<string>;
    }
  >();

  for (const row of allRows) {
    const key = `${row.contestId}::${row.participantId}`;
    let entry = globalCandidateVoters.get(key);
    if (!entry) {
      entry = {
        contestId: row.contestId,
        contestLabel: row.contestLabel,
        participantId: row.participantId,
        participantName: row.participantName,
        voterIds: new Set<string>(),
        ips: new Set<string>(),
      };
      globalCandidateVoters.set(key, entry);
    }
    entry.voterIds.add(row.voterId);
    if (row.voterIp) entry.ips.add(row.voterIp);
  }

  const crossMatchupLinks: VoteForensicsCrossMatchupLink[] = [];
  const scopeCandKeys = Array.from(candidateRowsMap.keys());
  const allCandEntries = Array.from(globalCandidateVoters.values());

  for (const sourceKey of scopeCandKeys) {
    const source = globalCandidateVoters.get(sourceKey);
    if (!source || source.voterIds.size < 2) continue;

    for (const target of allCandEntries) {
      if (target.contestId === source.contestId) continue;

      let sharedVoterIds = 0;
      for (const vid of source.voterIds) {
        if (target.voterIds.has(vid)) sharedVoterIds += 1;
      }

      let sharedIps = 0;
      if (source.ips.size > 0 && target.ips.size > 0) {
        for (const ip of source.ips) {
          if (target.ips.has(ip)) sharedIps += 1;
        }
      }

      if (sharedVoterIds >= 2 || sharedIps >= 1) {
        crossMatchupLinks.push({
          sourceContestId: source.contestId,
          sourceContestLabel: source.contestLabel,
          sourceParticipantId: source.participantId,
          sourceParticipantName: source.participantName,
          sourceVotes: source.voterIds.size,
          targetContestId: target.contestId,
          targetContestLabel: target.contestLabel,
          targetParticipantId: target.participantId,
          targetParticipantName: target.participantName,
          sharedVoterIds,
          sharedIps,
          overlapPctOfSource: Math.round((sharedVoterIds / source.voterIds.size) * 1000) / 10,
        });
      }
    }
  }

  crossMatchupLinks.sort(
    (a, b) =>
      b.sharedVoterIds - a.sharedVoterIds ||
      b.sharedIps - a.sharedIps ||
      b.overlapPctOfSource - a.overlapPctOfSource,
  );

  // Build searchable Ledger entries (newest first)
  const sortedDesc = [...scopeRows].sort((a, b) => b.sortMs - a.sortMs);
  const allLedgerEntries: VoteForensicsLedgerEntry[] = sortedDesc
    .filter((row) => {
      if (!search) return true;
      return (
        row.participantName.toLowerCase().includes(search) ||
        row.contestLabel.toLowerCase().includes(search) ||
        row.contestId.toLowerCase().includes(search) ||
        row.voterIp.toLowerCase().includes(search) ||
        row.voterIpPrefix.toLowerCase().includes(search) ||
        row.voterId.toLowerCase().includes(search) ||
        row.userUuid.toLowerCase().includes(search) ||
        row.deviceLabel.toLowerCase().includes(search)
      );
    })
    .map((row) => {
      const voterTotalContests = voterContestsGlobal.get(row.voterId)?.size || 1;
      const isIsolatedVoter = voterTotalContests === 1;
      const ipTotalVotes = row.voterIp ? ipRowMap.get(row.voterIp)?.length || 1 : 0;
      const ipSameContestVotes = row.voterIp
        ? ipSameContestCounts.get(`${row.voterIp}::${row.contestId}`) || 1
        : 0;

      const flags: string[] = [];
      if (ipSameContestVotes > 1) {
        flags.push(`Mesmo IP no confronto (${ipSameContestVotes}x)`);
      } else if (ipTotalVotes > 1) {
        flags.push(`IP em ${ipTotalVotes} votos`);
      }
      if (burstVoteIds.has(row.id)) {
        flags.push('Rajada rápida');
      }
      if (isIsolatedVoter) {
        flags.push('Voto isolado (1 disputa)');
      }

      return {
        id: row.id,
        contestId: row.contestId,
        contestLabel: row.contestLabel,
        stageLabel: row.stageLabel,
        participantId: row.participantId,
        participantName: row.participantName,
        voterId: row.voterId,
        voterIdShort: `····${row.voterId.slice(-6)}`,
        userUuid: row.userUuid,
        voterIp: row.voterIp,
        voterIpPrefix: row.voterIpPrefix,
        userAgent: row.userAgent,
        deviceLabel: row.deviceLabel,
        createdAt: row.createdAtIso,
        updatedAt: row.updatedAtIso,
        gapFromPrevSameCandidateSec: gapByVoteId.get(row.id) ?? null,
        voterTotalContests,
        ipTotalVotes,
        ipSameContestVotes,
        isIsolatedVoter,
        flags,
      };
    });

  // Scope aggregate KPIs
  const votesWithIpCount = scopeRows.filter((r) => Boolean(r.voterIp)).length;
  const uniqueVoterIds = new Set(scopeRows.map((r) => r.voterId));
  const uniqueIps = new Set(scopeRows.map((r) => r.voterIp).filter(Boolean));
  const sameContestIpDuplicateVotes = scopeRows.filter(
    (r) => r.voterIp && (ipSameContestCounts.get(`${r.voterIp}::${r.contestId}`) || 0) > 1,
  ).length;
  const isolatedVotersCount = scopeRows.filter(
    (r) => (voterContestsGlobal.get(r.voterId)?.size || 1) === 1,
  ).length;

  return {
    generatedAt: new Date().toISOString(),
    scope,
    totalVotesInDb: allRows.length,
    scopeVotesCount: scopeRows.length,
    votesWithIpCount,
    legacyVotesWithoutIpCount: scopeRows.length - votesWithIpCount,
    uniqueVoterIdsInScope: uniqueVoterIds.size,
    uniqueIpsInScope: uniqueIps.size,
    sameContestIpDuplicateVotes,
    isolatedVotersCount,
    isolatedVotersPct:
      scopeRows.length > 0 ? Math.round((isolatedVotersCount / scopeRows.length) * 1000) / 10 : 0,
    burstEventsCount: burstEvents.length,
    contestOptions,
    candidateSummaries,
    ipClusters: ipClusters.slice(0, 60),
    subnetClusters: subnetClusters.slice(0, 40),
    burstEvents: burstEvents.slice(0, 50),
    crossMatchupLinks: crossMatchupLinks.slice(0, 80),
    matchedLedgerTotal: allLedgerEntries.length,
    ledger: allLedgerEntries.slice(0, maxLedgerRows),
  };
}

export function formatVoteForensicsForAiContext(report: VoteForensicsReport): string {
  const out: string[] = [];
  out.push(
    `RESUMO_IP_FORENSE: votos=${report.totalVotesInDb} | comIP=${report.votesWithIpCount} | semIPHistorico=${report.legacyVotesWithoutIpCount} | ipsUnicos=${report.uniqueIpsInScope} | mesmoIPNaMesmaDisputa=${report.sameContestIpDuplicateVotes} | votosIsolados1Disputa=${report.isolatedVotersCount}(${report.isolatedVotersPct.toFixed(1)}%) | rajadasRapidas=${report.burstEventsCount}`,
  );

  if (report.candidateSummaries.length > 0) {
    out.push('RAIO_X_CANDIDATOS:');
    for (const c of report.candidateSummaries.slice(0, 12)) {
      const reasons = c.anomalyReasons.length > 0 ? c.anomalyReasons.join('; ') : 'normal';
      out.push(
        `- ${c.participantName} [${c.stageLabel} / ${c.contestLabel}]: ${c.totalVotes}v(${c.sharePct.toFixed(1)}%) | isolados=${c.isolatedSingleContestVotes}(${c.isolatedRatePct.toFixed(0)}%) | pico60s=${c.peak60sVotes} | minGap=${c.minGapSeconds ?? '-'}s | ipsUnicos=${c.uniqueIps}/${c.votesWithIp} | mesmoIPRep=${c.sharedIpVotes} | score=${c.anomalyScore} (${reasons})`,
      );
    }
  }

  if (report.ipClusters.length > 0) {
    out.push('IPS_REPETIDOS:');
    for (const cl of report.ipClusters.slice(0, 12)) {
      const alvos = cl.candidatesBreakdown
        .slice(0, 4)
        .map((b) => `${b.participantName}[${b.contestLabel}]:${b.votes}x`)
        .join(', ');
      out.push(
        `- IP=${cl.ip} (${cl.ipPrefix}) [${cl.riskLevel.toUpperCase()}]: ${cl.totalVotes} votos | ${cl.distinctVoterIds} voterIds | duplMesmaDisputa=${cl.sameContestDuplicates} | apar=${cl.deviceLabels.slice(0, 2).join('/')} | alvos=${alvos}`,
      );
    }
  } else {
    out.push(
      report.votesWithIpCount > 0
        ? 'IPS_REPETIDOS: nenhum IP com 2+ votos no momento.'
        : 'IPS_REPETIDOS: nenhum voto com IP salvo ainda (captura ativa apenas a partir desta atualização).',
    );
  }

  if (report.subnetClusters.length > 0) {
    out.push('SUBREDES_24:');
    for (const sub of report.subnetClusters.slice(0, 6)) {
      const tops = sub.topCandidates
        .slice(0, 3)
        .map((t) => `${t.participantName}(${t.contestLabel}):${t.votes}`)
        .join(', ');
      out.push(
        `- Faixa=${sub.ipPrefix}: ${sub.totalVotes} votos | ${sub.uniqueIps} IPs | ${sub.distinctVoterIds} devices | duplDisputa=${sub.sameContestDuplicates} | ${tops}`,
      );
    }
  }

  if (report.burstEvents.length > 0) {
    out.push('RAJADAS_RAPIDAS:');
    for (const b of report.burstEvents.slice(0, 8)) {
      out.push(
        `- ${b.participantName} [${b.contestLabel}]: ${b.voteCount} votos em ${b.durationSeconds}s (~${b.avgGapSeconds}s/v) | isolados=${b.isolatedVotersInBurst}/${b.voteCount} | ips=${b.votesWithIpInBurst > 0 ? `${b.uniqueIpsInBurst}IP/${b.votesWithIpInBurst}` : 'historico'} | inicio=${b.startedAt.slice(0, 19)}`,
      );
    }
  }

  if (report.crossMatchupLinks.length > 0) {
    out.push('CORRELACAO_ENTRE_CONFRONTOS:');
    for (const l of report.crossMatchupLinks.slice(0, 10)) {
      out.push(
        `- ${l.sourceParticipantName}(${l.sourceContestLabel}) <-> ${l.targetParticipantName}(${l.targetContestLabel}): ${l.sharedVoterIds} voterIds comuns (${l.overlapPctOfSource.toFixed(1)}%), ${l.sharedIps} IPs comuns`,
      );
    }
  }

  const latestWithIp = report.ledger.filter((r) => Boolean(r.voterIp)).slice(0, 8);
  if (latestWithIp.length > 0) {
    out.push('ULTIMOS_VOTOS_COM_IP:');
    for (const r of latestWithIp) {
      out.push(
        `- ${r.participantName}[${r.contestLabel}] IP=${r.voterIp} (${r.voterIpPrefix || '-'}) ${r.deviceLabel} voter=${r.voterIdShort} ${r.updatedAt.slice(11, 19)}`,
      );
    }
  }

  return out.join('\n');
}

function normalizeHandleOrNameToken(raw: string | undefined | null): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/[^a-z0-9]/g, '');
}

function extractYoutubeHandleToken(rawUrl: string | undefined | null): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  const atMatch = clean.match(/@([a-zA-Z0-9_.-]{2,60})/);
  if (atMatch) return normalizeHandleOrNameToken(atMatch[1]);
  return '';
}

export function buildDisqualificationDossier(params: {
  votes: VoteRecord[];
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  chatUsers?: ChatIdentitySnapshot[];
  scope?: string;
  participantIdFilter?: string;
}): DqDossierReport {
  const scope = (params.scope || 'all').trim() || 'all';
  const participantIdFilter = (params.participantIdFilter || '').trim();
  const forensics = buildVoteForensicsReport({
    votes: params.votes,
    groups: params.groups,
    matchups: params.matchups,
    participants: params.participants,
    scope,
    maxLedgerRows: 800,
  });

  const realParticipants = params.participants.filter((p) => !p.isDemo);
  const participantById = new Map(realParticipants.map((p) => [p.id, p]));
  const groupMap = new Map(params.groups.map((g) => [g.id, g]));
  const matchupMap = new Map(params.matchups.map((m) => [m.id, m]));

  // Match any chat user identity against participant names & YouTube handles
  const matchChatToParticipant = (chat: ChatIdentitySnapshot): Participant | null => {
    const chatUrlHandle = extractYoutubeHandleToken(chat.channelUrl);
    const chatNames = [chat.currentName, ...chat.previousNames]
      .map(normalizeHandleOrNameToken)
      .filter((t) => t.length >= 3);

    for (const p of realParticipants) {
      const pHandle =
        extractYoutubeHandleToken(p.channelUrl) || normalizeHandleOrNameToken(p.channelName);
      const pName = normalizeHandleOrNameToken(p.name);
      if (chatUrlHandle && pHandle && chatUrlHandle === pHandle) return p;
      if (pName.length >= 3 && chatNames.some((n) => n === pName || n === pHandle)) return p;
    }
    return null;
  };

  const chatByUuid = new Map<string, ChatIdentitySnapshot>();
  for (const cu of params.chatUsers || []) {
    if (cu.userUuid) chatByUuid.set(cu.userUuid, cu);
  }

  const resolveContestLabel = (contestId: string): string => {
    const g = groupMap.get(contestId);
    if (g) return g.name;
    const m = matchupMap.get(contestId);
    if (m) return m.label || m.id.toUpperCase();
    return contestId.toUpperCase();
  };

  const matchesStageScope = (contestId: string): boolean => {
    if (scope === 'all') return true;
    const g = groupMap.get(contestId);
    if (g) return scope === 'groups' || scope === contestId;
    const m = matchupMap.get(contestId);
    if (!m) return scope === contestId;
    if (scope === 'knockout') return true;
    return m.stage === scope || contestId === scope;
  };

  const scopedVotes = params.votes.filter((v) => matchesStageScope(v.groupId));

  // Group scoped votes by IP to inspect multi-browser same-device collisions & chat identity overlap
  const votesByIp = new Map<string, VoteRecord[]>();
  for (const v of scopedVotes) {
    const ip = normalizeClientIp(v.voterIp);
    if (!ip) continue;
    if (!votesByIp.has(ip)) votesByIp.set(ip, []);
    votesByIp.get(ip)!.push(v);
  }

  const multiBrowserVotesPerParticipant = new Map<string, number>(); // `${contestId}::${participantId}`
  const linkedChatVotesPerParticipant = new Map<string, number>();

  for (const v of scopedVotes) {
    if (v.userUuid && chatByUuid.has(v.userUuid)) {
      const k = `${v.groupId}::${v.participantId}`;
      linkedChatVotesPerParticipant.set(k, (linkedChatVotesPerParticipant.get(k) || 0) + 1);
    }
  }

  const browserCollisionClusters: DqBrowserCollisionCluster[] = [];

  for (const [ip, rows] of votesByIp.entries()) {
    const distinctVoterIds = new Set(rows.map((r) => r.voterId)).size;
    const distinctUuids = new Set(rows.map((r) => r.userUuid).filter(Boolean)).size;

    const perContestCount = new Map<string, number>();
    const perBeneficiary = new Map<
      string,
      { participantId: string; participantName: string; contestLabel: string; count: number }
    >();
    const osSet = new Set<string>();
    const browserSet = new Set<string>();
    const browsersByOs = new Map<string, Set<string>>();
    const browsersByOsVersion = new Map<string, Set<string>>();
    const linkedChatMap = new Map<string, DqLinkedChatIdentity>();
    const votePreviews: DqBrowserCollisionCluster['votes'] = [];
    let minMs = Infinity;
    let maxMs = 0;

    for (const r of rows) {
      perContestCount.set(r.groupId, (perContestCount.get(r.groupId) || 0) + 1);
      const pName = participantById.get(r.participantId)?.name || r.participantId;
      const cLabel = resolveContestLabel(r.groupId);

      const bPrev = perBeneficiary.get(r.participantId) || {
        participantId: r.participantId,
        participantName: pName,
        contestLabel: cLabel,
        count: 0,
      };
      bPrev.count += 1;
      perBeneficiary.set(r.participantId, bPrev);

      const fp = parseDeviceFingerprint(r.voterUserAgent);
      if (fp.os && fp.os !== 'Desconhecido') {
        osSet.add(fp.os);
        if (!browsersByOs.has(fp.os)) browsersByOs.set(fp.os, new Set());
        if (fp.browserFamily !== 'Desconhecido') browsersByOs.get(fp.os)!.add(fp.browserFamily);
      }
      if (fp.osVersion) {
        if (!browsersByOsVersion.has(fp.osVersion)) browsersByOsVersion.set(fp.osVersion, new Set());
        if (fp.browserFamily !== 'Desconhecido') {
          browsersByOsVersion.get(fp.osVersion)!.add(fp.browserFamily);
        }
      }
      if (fp.browserFamily && fp.browserFamily !== 'Desconhecido') {
        browserSet.add(fp.browserFamily);
      }

      if (r.userUuid && chatByUuid.has(r.userUuid) && !linkedChatMap.has(r.userUuid)) {
        const chatSnap = chatByUuid.get(r.userUuid)!;
        const matched = matchChatToParticipant(chatSnap);
        linkedChatMap.set(r.userUuid, {
          userUuid: chatSnap.userUuid,
          currentName: chatSnap.currentName,
          previousNames: chatSnap.previousNames,
          channelUrl: chatSnap.channelUrl,
          matchedParticipantId: matched?.id,
          matchedParticipantName: matched?.name,
        });
      }

      const isoObj = toIsoAndMs(r.updatedAt || r.createdAt);
      if (isoObj.ms > 0) {
        if (isoObj.ms < minMs) minMs = isoObj.ms;
        if (isoObj.ms > maxMs) maxMs = isoObj.ms;
      }

      votePreviews.push({
        contestId: r.groupId,
        contestLabel: cLabel,
        participantId: r.participantId,
        participantName: pName,
        voterIdShort: `····${r.voterId.slice(-6)}`,
        userUuid: r.userUuid || '',
        browserFamily: fp.browserFamily,
        osLabel: fp.osVersion || fp.os,
        updatedAt: isoObj.iso,
      });
    }

    let sameContestDuplicates = 0;
    for (const c of perContestCount.values()) {
      if (c > 1) sameContestDuplicates += c - 1;
    }

    const sameOsDifferentBrowser = Array.from(browsersByOs.values()).some((set) => set.size >= 2);
    const sameOsVersionMatch = Array.from(browsersByOsVersion.values()).some((set) => set.size >= 2);

    const hasChatLink = linkedChatMap.size > 0;
    if (rows.length < 2 && !hasChatLink) continue;
    if (participantIdFilter && !rows.some((r) => r.participantId === participantIdFilter)) {
      continue;
    }

    if (sameOsDifferentBrowser || sameContestDuplicates > 0) {
      for (const r of rows) {
        const k = `${r.groupId}::${r.participantId}`;
        multiBrowserVotesPerParticipant.set(
          k,
          (multiBrowserVotesPerParticipant.get(k) || 0) + 1,
        );
      }
    }

    const topBeneficiary = Array.from(perBeneficiary.values()).sort((a, b) => b.count - a.count)[0];
    const suspectedBeneficiary = topBeneficiary
      ? {
          participantId: topBeneficiary.participantId,
          participantName: topBeneficiary.participantName,
          contestLabel: topBeneficiary.contestLabel,
          votesForBeneficiary: topBeneficiary.count,
          concentrationPct: Math.round((topBeneficiary.count / rows.length) * 1000) / 10,
        }
      : null;

    const linkedChatIdentities = Array.from(linkedChatMap.values());
    const directMatchedChat = linkedChatIdentities.find((c) => Boolean(c.matchedParticipantId));

    let possibleEditorMatch: DqBrowserCollisionCluster['possibleEditorMatch'] = null;
    if (directMatchedChat?.matchedParticipantId && directMatchedChat.matchedParticipantName) {
      possibleEditorMatch = {
        participantId: directMatchedChat.matchedParticipantId,
        participantName: directMatchedChat.matchedParticipantName,
        matchReason: `Mesmo userUuid usou o perfil "${directMatchedChat.currentName}" no Chat ao Vivo`,
      };
    } else if (
      suspectedBeneficiary &&
      suspectedBeneficiary.concentrationPct >= 75 &&
      (sameContestDuplicates >= 1 || sameOsDifferentBrowser)
    ) {
      possibleEditorMatch = {
        participantId: suspectedBeneficiary.participantId,
        participantName: suspectedBeneficiary.participantName,
        matchReason: sameOsDifferentBrowser
          ? `${suspectedBeneficiary.concentrationPct}% dos votos desse IP (${suspectedBeneficiary.votesForBeneficiary}/${rows.length}) foram para ${suspectedBeneficiary.participantName} trocando de navegador no mesmo sistema operacional`
          : `${suspectedBeneficiary.concentrationPct}% dos votos repetidos desse IP foram concentrados em ${suspectedBeneficiary.participantName}`,
      };
    }

    // False-positive fairness analysis
    const falsePositiveReasons: string[] = [];
    let falsePositiveRisk: 'baixo' | 'medio' | 'alto' = 'medio';

    if (sameOsDifferentBrowser && sameContestDuplicates >= 1) {
      falsePositiveRisk = 'baixo';
      falsePositiveReasons.push(
        `Mesmo IP + mesmo SO (${Array.from(osSet).join('/')}) trocando de navegador (${Array.from(browserSet).join(' vs ')}) na mesma disputa — padrão típico de mesma pessoa burlando bloqueio por navegador.`,
      );
      if (sameOsVersionMatch) {
        falsePositiveReasons.push(
          'Mesma versão exata do sistema operacional nos navegadores diferentes reforça ser o mesmo aparelho físico.',
        );
      }
      falsePositiveReasons.push(
        'Ressalva justa: ainda assim, confirme antes se não é fã tentando forçar votos para o editor sem o editor saber.',
      );
    } else if (osSet.size >= 2 && !sameOsDifferentBrowser) {
      falsePositiveRisk = 'alto';
      falsePositiveReasons.push(
        `Sistemas operacionais distintos no mesmo IP (${Array.from(osSet).join(' + ')}) — pode ser Wi-Fi de casa, lan house, amigos ou rede móvel compartilhada (CGNAT).`,
      );
      if (sameContestDuplicates === 0) {
        falsePositiveReasons.push(
          'Não houve voto duplicado na mesma disputa a partir desse IP (votos em confrontos diferentes).',
        );
      }
    } else if (sameContestDuplicates === 0) {
      falsePositiveRisk = 'alto';
      falsePositiveReasons.push(
        'Esse IP não repetiu voto dentro da mesma disputa; avalie com cautela antes de punir.',
      );
    } else {
      falsePositiveRisk = 'medio';
      falsePositiveReasons.push(
        'Mesmo IP votou mais de 1 vez na mesma disputa, mas sem troca explícita de navegador identificada no User-Agent.',
      );
    }

    if (linkedChatIdentities.length > 0 && !directMatchedChat) {
      falsePositiveReasons.push(
        `Perfil(is) de chat ligados ao IP (${linkedChatIdentities.map((c) => c.currentName).join(', ')}) não batem diretamente com o nome do editor beneficiado — pode ser espectador/fã.`,
      );
    }

    browserCollisionClusters.push({
      ip,
      ipPrefix: computeIpPrefix(ip),
      totalVotes: rows.length,
      distinctVoterIds,
      distinctUuids,
      sameContestDuplicates,
      sameOsDifferentBrowser,
      sameOsVersionMatch,
      browsersDetected: Array.from(browserSet),
      osDetected: Array.from(osSet),
      suspectedBeneficiary,
      linkedChatIdentities,
      possibleEditorMatch,
      falsePositiveRisk,
      falsePositiveReasons,
      firstSeenAt: Number.isFinite(minMs) ? new Date(minMs).toISOString() : '',
      lastSeenAt: maxMs > 0 ? new Date(maxMs).toISOString() : '',
      votes: votePreviews.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    });
  }

  browserCollisionClusters.sort(
    (a, b) =>
      Number(b.sameOsDifferentBrowser) - Number(a.sameOsDifferentBrowser) ||
      b.sameContestDuplicates - a.sameContestDuplicates ||
      b.totalVotes - a.totalVotes,
  );

  // Per-editor assessments combining IP collisions, bursts, isolated rate, and fairness protections
  const editorAssessments: DqEditorCandidateAssessment[] = forensics.candidateSummaries
    .filter((c) => !participantIdFilter || c.participantId === participantIdFilter)
    .map((c) => {
      const k = `${c.contestId}::${c.participantId}`;
      const multiBrowserCollisionVotes = multiBrowserVotesPerParticipant.get(k) || 0;
      const linkedChatUserVotes = linkedChatVotesPerParticipant.get(k) || 0;

      const evidenceSummary: string[] = [...c.anomalyReasons];
      const fairnessProtections: string[] = [];

      if (multiBrowserCollisionVotes > 0) {
        evidenceSummary.unshift(
          `${multiBrowserCollisionVotes} voto(s) ligados a colisão de IP/navegador diferente`,
        );
      }

      if (c.votesWithIp === 0) {
        fairnessProtections.push(
          'Votos gravados antes da ativação da coleta de IP (Sem IP histórico) — impossível provar mesmo IP/navegador apenas por esses registros.',
        );
      } else if (c.sharedIpVotes === 0 && multiBrowserCollisionVotes === 0) {
        fairnessProtections.push(
          `Todos os ${c.votesWithIp} voto(s) com IP registrado vieram de ${c.uniqueIps} IP(s) distintos sem colisão no mesmo confronto.`,
        );
      }

      if (c.isolatedRatePct >= 55) {
        fairnessProtections.push(
          'Alta taxa de voto isolado pode vir de divulgação legítima do próprio editor no YouTube/Discord/Instagram (fãs que entram só para votar nele).',
        );
      }
      if (multiBrowserCollisionVotes > 0 || c.sharedIpVotes > 0) {
        fairnessProtections.push(
          'Regra anti-injustiça: só desclassifique o competidor se houver vínculo direto de identidade ou reincidência comprovada; se houver dúvida de ser fã, anule apenas os votos duplicados.',
        );
      }
      if (fairnessProtections.length === 0) {
        fairnessProtections.push(
          'Nenhum sinal forte de fraude detectado até o momento para este competidor.',
        );
      }

      let suspicionLevel: DqEditorCandidateAssessment['suspicionLevel'] = 'limpo';
      if (c.sharedIpVotes >= 3 && multiBrowserCollisionVotes >= 2) {
        suspicionLevel = 'critico';
      } else if (c.sharedIpVotes >= 1 || multiBrowserCollisionVotes >= 2 || c.anomalyScore >= 40) {
        suspicionLevel = 'suspeito';
      } else if (c.anomalyScore >= 18 || c.burstClusterCount > 0) {
        suspicionLevel = 'atencao';
      }

      return {
        participantId: c.participantId,
        participantName: c.participantName,
        contestId: c.contestId,
        contestLabel: c.contestLabel,
        stageLabel: c.stageLabel,
        totalVotes: c.totalVotes,
        sharePct: c.sharePct,
        votesWithIp: c.votesWithIp,
        multiBrowserCollisionVotes,
        sameContestDuplicateIpVotes: c.sharedIpVotes,
        isolatedVotesPct: c.isolatedRatePct,
        burstClusterCount: c.burstClusterCount,
        peak60sVotes: c.peak60sVotes,
        linkedChatUserVotes,
        suspicionLevel,
        evidenceSummary,
        fairnessProtections,
      };
    });

  return {
    generatedAt: new Date().toISOString(),
    scope,
    participantIdFilter,
    totalVotesInDb: forensics.totalVotesInDb,
    votesWithIpCount: forensics.votesWithIpCount,
    legacyVotesWithoutIpCount: forensics.legacyVotesWithoutIpCount,
    browserCollisionClusters: browserCollisionClusters.slice(0, 40),
    editorAssessments,
    forensics,
  };
}

export function formatDqDossierForKroma(dossier: DqDossierReport): string {
  const lines: string[] = [];
  lines.push(
    `DOSSIE_DQ: escopo=${dossier.scope} | focoEditor=${dossier.participantIdFilter || 'todos'} | totalVotosDB=${dossier.totalVotesInDb} | votosComIP=${dossier.votesWithIpCount} | semIPHistorico=${dossier.legacyVotesWithoutIpCount}`,
  );

  lines.push('\n[COLISOES DE IP + DISPOSITIVO SEMELHANTE / NAVEGADOR DIFERENTE]:');
  if (dossier.browserCollisionClusters.length === 0) {
    lines.push('- Nenhuma colisão multi-navegador ou de IP repetido com IP salvo neste recorte.');
  } else {
    for (const c of dossier.browserCollisionClusters.slice(0, 15)) {
      const benef = c.suspectedBeneficiary
        ? `${c.suspectedBeneficiary.participantName} (${c.suspectedBeneficiary.votesForBeneficiary}/${c.totalVotes} = ${c.suspectedBeneficiary.concentrationPct}%)`
        : 'nenhum único';
      const chatStr =
        c.linkedChatIdentities.length > 0
          ? c.linkedChatIdentities
              .map(
                (ci) =>
                  `${ci.currentName}${ci.matchedParticipantName ? `=EDITOR:${ci.matchedParticipantName}` : ''}`,
              )
              .join(', ')
          : 'nenhum perfil de chat ligado';
      lines.push(
        `- IP=${c.ip} (${c.ipPrefix}) | votos=${c.totalVotes} | voterIds=${c.distinctVoterIds} | duplMesmaDisputa=${c.sameContestDuplicates} | mesmoSODifNav=${c.sameOsDifferentBrowser} (versaoMatch=${c.sameOsVersionMatch}) | SO=[${c.osDetected.join(',')}] | Navs=[${c.browsersDetected.join(',')}] | beneficiario=${benef} | chatMatch=${chatStr} | riscoFalsoPositivo=${c.falsePositiveRisk} | motivosFalsoPositivo=${c.falsePositiveReasons.join(' / ')}`,
      );
    }
  }

  lines.push('\n[AVALIACAO POR EDITOR]:');
  for (const e of dossier.editorAssessments.slice(0, 16)) {
    lines.push(
      `- ${e.participantName} [${e.contestLabel} / ${e.stageLabel}] nivel=${e.suspicionLevel} | ${e.totalVotes}v(${e.sharePct}%) | comIP=${e.votesWithIp} | colisaoMultiNav=${e.multiBrowserCollisionVotes} | duplMesmoIP=${e.sameContestDuplicateIpVotes} | isolados=${e.isolatedVotesPct}% | rajadas=${e.burstClusterCount} | pico60s=${e.peak60sVotes} | evidencias=[${e.evidenceSummary.join('; ') || 'nenhuma'}] | cautelas=[${e.fairnessProtections.join('; ')}]`,
    );
  }

  if (dossier.forensics.crossMatchupLinks.length > 0) {
    lines.push('\n[CORRELACAO ENTRE CONFRONTOS]:');
    for (const l of dossier.forensics.crossMatchupLinks.slice(0, 10)) {
      lines.push(
        `- ${l.sourceParticipantName}(${l.sourceContestLabel}) <-> ${l.targetParticipantName}(${l.targetContestLabel}): ${l.sharedVoterIds} voterIds comuns (${l.overlapPctOfSource}%), ${l.sharedIps} IPs comuns`,
      );
    }
  }

  if (dossier.forensics.burstEvents.length > 0) {
    lines.push('\n[RAJADAS TEMPORAIS]:');
    for (const b of dossier.forensics.burstEvents.slice(0, 10)) {
      lines.push(
        `- ${b.participantName} (${b.contestLabel}): ${b.voteCount} votos em ${b.durationSeconds}s | isolados=${b.isolatedVotersInBurst}/${b.voteCount} | IPs=${b.votesWithIpInBurst > 0 ? `${b.uniqueIpsInBurst}/${b.votesWithIpInBurst}` : 'historico'} | inicio=${b.startedAt}`,
      );
    }
  }

  return lines.join('\n');
}


