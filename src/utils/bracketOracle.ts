import { ROUND_OF_32_SEEDS } from '../config/constants';
import type { Matchup, Participant } from '../types/championship';

export type OraclePicksMap = Record<string, string>;

const ORACLE_STORAGE_KEY = 'campjp_oracle_picks_v1';

const KNOCKOUT_NEXT_MAP: Record<string, { nextId: string; slot: 'a' | 'b' }> = {
  ...Object.fromEntries(
    Object.entries(ROUND_OF_32_SEEDS).map(([id, seed]) => [
      id,
      { nextId: seed.nextId, slot: seed.nextSlot === 'A' ? 'a' : 'b' },
    ]),
  ),
  o1: { nextId: 'q1', slot: 'a' },
  o2: { nextId: 'q1', slot: 'b' },
  o3: { nextId: 'q2', slot: 'a' },
  o4: { nextId: 'q2', slot: 'b' },
  o5: { nextId: 'q3', slot: 'a' },
  o6: { nextId: 'q3', slot: 'b' },
  o7: { nextId: 'q4', slot: 'a' },
  o8: { nextId: 'q4', slot: 'b' },
  q1: { nextId: 's1', slot: 'a' },
  q2: { nextId: 's1', slot: 'b' },
  q3: { nextId: 's2', slot: 'a' },
  q4: { nextId: 's2', slot: 'b' },
  s1: { nextId: 'f1', slot: 'a' },
  s2: { nextId: 'f1', slot: 'b' },
};

export function getNextSlotForMatch(matchId: string): { nextId: string; slot: 'a' | 'b' } | null {
  return KNOCKOUT_NEXT_MAP[matchId] || null;
}

export function loadOraclePicks(): OraclePicksMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(ORACLE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: OraclePicksMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof k === 'string' && typeof v === 'string' && k.length <= 24 && v.length <= 80) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveOraclePicks(picks: OraclePicksMap) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ORACLE_STORAGE_KEY, JSON.stringify(picks));
  } catch {
    // Ignore storage quota issues
  }
}

/**
 * Resolves the effective participants for a matchup inside the user's pick'em tree:
 * real matchup participants come first, and empty downstream slots are auto-filled
 * from the user's upstream picks.
 */
export function resolveOracleMatchSlots(
  matchId: string,
  matchupsById: Map<string, Matchup>,
  picks: OraclePicksMap,
): { participantAId: string | null; participantBId: string | null } {
  const real = matchupsById.get(matchId);
  let participantAId = real?.participantAId || null;
  let participantBId = real?.participantBId || null;

  for (const [fromId, link] of Object.entries(KNOCKOUT_NEXT_MAP)) {
    if (link.nextId !== matchId) continue;
    const pickedWinner = picks[fromId];
    if (!pickedWinner) continue;
    if (link.slot === 'a' && !participantAId) participantAId = pickedWinner;
    if (link.slot === 'b' && !participantBId) participantBId = pickedWinner;
  }

  return { participantAId, participantBId };
}

/**
 * Applies a pick and clears any stale downstream picks that depended on the previous winner.
 */
export function applyOraclePick(
  currentPicks: OraclePicksMap,
  matchId: string,
  winnerId: string,
): OraclePicksMap {
  const next: OraclePicksMap = { ...currentPicks };
  const previous = next[matchId];
  next[matchId] = winnerId;

  if (previous && previous !== winnerId) {
    let cursor = getNextSlotForMatch(matchId);
    let safety = 0;
    while (cursor && safety < 8) {
      if (next[cursor.nextId] === previous) {
        delete next[cursor.nextId];
      }
      cursor = getNextSlotForMatch(cursor.nextId);
      safety += 1;
    }
  }
  return next;
}

function toBase64Url(input: string): string {
  const b64 =
    typeof btoa === 'function'
      ? btoa(unescape(encodeURIComponent(input)))
      : Buffer.from(input, 'utf8').toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(token: string): string | null {
  try {
    const padLen = (4 - (token.length % 4)) % 4;
    const b64 = `${token.replace(/-/g, '+').replace(/_/g, '/')}${'='.repeat(padLen)}`;
    return typeof atob === 'function'
      ? decodeURIComponent(escape(atob(b64)))
      : Buffer.from(b64, 'base64').toString('utf8');
  } catch {
    return null;
  }
}

export function encodeOracleShareToken(picks: OraclePicksMap): string {
  const pairs = Object.entries(picks)
    .filter(([k, v]) => k && v)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, 32)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  if (pairs.length === 0) return '';
  return toBase64Url(pairs.join('&'));
}

export function decodeOracleShareToken(token: string | null | undefined): OraclePicksMap | null {
  if (!token || typeof token !== 'string' || token.length < 4 || token.length > 2400) {
    return null;
  }
  const decoded = fromBase64Url(token.trim());
  if (!decoded || !decoded.includes('=')) return null;
  const picks: OraclePicksMap = {};
  let validCount = 0;
  for (const chunk of decoded.split('&')) {
    const eq = chunk.indexOf('=');
    if (eq <= 0 || eq >= chunk.length - 1) return null;
    try {
      const k = decodeURIComponent(chunk.slice(0, eq)).trim();
      const v = decodeURIComponent(chunk.slice(eq + 1)).trim();
      if (!/^[a-z0-9_-]{1,20}$/i.test(k) || v.length < 1 || v.length > 80) return null;
      picks[k] = v;
      validCount += 1;
    } catch {
      return null;
    }
  }
  return validCount > 0 ? picks : null;
}

export interface OracleScoreSummary {
  totalPicks: number;
  decidedPicks: number;
  correct: number;
  wrong: number;
  pending: number;
  accuracyPct: number;
  rankLabel: string;
}

export function scoreOraclePredictions(
  picks: OraclePicksMap,
  matchups: Matchup[],
): OracleScoreSummary {
  const byId = new Map(matchups.map((m) => [m.id, m]));
  let totalPicks = 0;
  let correct = 0;
  let wrong = 0;
  let pending = 0;

  for (const [matchId, pickedWinnerId] of Object.entries(picks)) {
    if (!pickedWinnerId) continue;
    totalPicks += 1;
    const m = byId.get(matchId);
    const decidedWinnerId = m?.winnerId?.trim() || '';
    if (!decidedWinnerId) {
      pending += 1;
      continue;
    }
    if (decidedWinnerId === pickedWinnerId) {
      correct += 1;
    } else {
      wrong += 1;
    }
  }

  const decidedPicks = correct + wrong;
  const accuracyPct = decidedPicks > 0 ? Math.round((correct / decidedPicks) * 100) : 0;

  let rankLabel = 'Observador';
  if (decidedPicks === 0) {
    rankLabel = totalPicks > 0 ? 'Palpite Salvo' : 'Observador';
  } else if (accuracyPct >= 85 && decidedPicks >= 3) {
    rankLabel = 'Oráculo Oficial';
  } else if (accuracyPct >= 70) {
    rankLabel = 'Vidente da Chave';
  } else if (accuracyPct >= 50) {
    rankLabel = 'Estrategista';
  } else {
    rankLabel = 'Analista';
  }

  return {
    totalPicks,
    decidedPicks,
    correct,
    wrong,
    pending,
    accuracyPct,
    rankLabel,
  };
}

export interface OracleCompareSummary {
  comparableCount: number;
  sameCount: number;
  agreementPct: number;
  divergentMatchIds: string[];
}

export function compareOraclePicks(
  mine: OraclePicksMap,
  friend: OraclePicksMap,
): OracleCompareSummary {
  const sharedKeys = Object.keys(mine).filter((k) => Boolean(mine[k] && friend[k]));
  let sameCount = 0;
  const divergentMatchIds: string[] = [];

  for (const k of sharedKeys) {
    if (mine[k] === friend[k]) {
      sameCount += 1;
    } else {
      divergentMatchIds.push(k);
    }
  }

  return {
    comparableCount: sharedKeys.length,
    sameCount,
    agreementPct: sharedKeys.length > 0 ? Math.round((sameCount / sharedKeys.length) * 100) : 0,
    divergentMatchIds,
  };
}

/**
 * Generates a high-resolution 1080x1350 shareable poster of the user's bracket predictions.
 * Strictly zero raw vote counts — only picks, champion prediction, and accuracy %.
 */
export async function exportOraclePosterPng(params: {
  title: string;
  picks: OraclePicksMap;
  participantsById: Map<string, Participant>;
  score: OracleScoreSummary;
  colors: { bg: string; surface: string; accent: string; text: string };
}): Promise<void> {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas não disponível neste navegador.');

  const { bg, surface, accent, text } = params.colors;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient radial highlight
  const glow = ctx.createRadialGradient(width * 0.5, 290, 40, width * 0.5, 290, 620);
  glow.addColorStop(0, `${accent}30`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Outer editorial frame
  ctx.strokeStyle = `${accent}66`;
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 42, width - 84, height - 84);

  // Header
  ctx.fillStyle = accent;
  ctx.font = '700 24px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('ORÁCULO DA CHAVE · CAMP JP', width / 2, 128);

  ctx.fillStyle = text;
  ctx.font = '800 56px system-ui, -apple-system, sans-serif';
  ctx.fillText(params.title.slice(0, 26), width / 2, 200);

  // Champion hero box
  const champId = params.picks['f1'];
  const champ = champId ? params.participantsById.get(champId) : undefined;

  ctx.fillStyle = surface;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(108, 258, width - 216, 232, 28);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.font = '700 22px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('PALPITE DE CAMPEÃO', width / 2, 326);

  ctx.fillStyle = text;
  ctx.font = '900 58px system-ui, -apple-system, sans-serif';
  ctx.fillText(champ ? champ.name.slice(0, 22) : 'Em aberto', width / 2, 405);

  ctx.globalAlpha = 0.72;
  ctx.font = '600 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    champ?.channelName ? champ.channelName : `${params.score.totalPicks} palpites registrados`,
    width / 2,
    454,
  );
  ctx.globalAlpha = 1;

  // Semi-finalists & Finalists section
  const drawPickRow = (label: string, matchIds: string[], y: number) => {
    ctx.fillStyle = accent;
    ctx.font = '700 21px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(label, 108, y);

    const colW = (width - 216 - (matchIds.length - 1) * 24) / matchIds.length;
    matchIds.forEach((id, idx) => {
      const x = 108 + idx * (colW + 24);
      const pid = params.picks[id];
      const p = pid ? params.participantsById.get(pid) : undefined;

      ctx.fillStyle = surface;
      ctx.strokeStyle = `${text}24`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y + 20, colW, 84, 18);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = text;
      ctx.font = '700 25px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p ? p.name.slice(0, 18) : 'Aguardando palpite', x + colW / 2, y + 71);
    });
  };

  drawPickRow('FINALISTAS (VENCEDORES DAS SEMIS)', ['s1', 's2'], 558);
  drawPickRow('SEMIFINALISTAS (QUARTAS)', ['q1', 'q2', 'q3', 'q4'].slice(0, 2), 728);
  drawPickRow(' ', ['q3', 'q4'], 832);

  // Accuracy summary strip (strictly % — zero raw vote counts)
  ctx.fillStyle = surface;
  ctx.strokeStyle = `${accent}55`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(108, 1004, width - 216, 178, 24);
  ctx.fill();
  ctx.stroke();

  const stats = [
    { label: 'PRECISÃO', value: params.score.decidedPicks > 0 ? `${params.score.accuracyPct}%` : '—' },
    { label: 'ACERTOS', value: `${params.score.correct}/${params.score.decidedPicks}` },
    { label: 'PATENTE', value: params.score.rankLabel },
  ];
  const statW = (width - 216) / 3;
  stats.forEach((s, i) => {
    const cx = 108 + statW * i + statW / 2;
    ctx.fillStyle = accent;
    ctx.font = '700 19px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(s.label, cx, 1068);
    ctx.fillStyle = text;
    ctx.font = s.value.length > 10 ? '800 32px system-ui, sans-serif' : '900 44px system-ui, sans-serif';
    ctx.fillText(s.value, cx, 1132);
  });

  // Footer
  ctx.fillStyle = text;
  ctx.globalAlpha = 0.6;
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Faça o seu palpite em /chaveamento · @JPEdits00', width / 2, 1258);
  ctx.globalAlpha = 1;

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Falha ao gerar imagem PNG do Oráculo.');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `oraculo-campjp-${Date.now().toString(36)}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
