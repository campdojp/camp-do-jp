import { getMatchupSeedLabels } from '../config/constants';
import type {
  ChampionshipConfig,
  Matchup,
  Participant,
  PublishedResult,
} from '../types/championship';

function loadSafeCorsImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 2200);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function getInitials(name: string): string {
  const parts = (name || 'JP').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'JP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 2 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawCircularAvatar(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  label: string,
  cx: number,
  cy: number,
  radius: number,
  highlight: boolean,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = highlight ? '#27200f' : '#18181b';
  ctx.fill();
  ctx.lineWidth = highlight ? 2 : 1;
  ctx.strokeStyle = highlight ? '#fbbf24' : '#3f3f46';
  ctx.stroke();

  if (img) {
    try {
      ctx.clip();
      ctx.drawImage(img, cx - radius, cy - radius, radius * 2, radius * 2);
    } catch {
      // Fall back to monogram if tainted
      ctx.fillStyle = highlight ? '#fbbf24' : '#e4e4e7';
      ctx.font = `700 ${Math.max(10, Math.floor(radius * 0.85))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(getInitials(label), cx, cy + 1);
    }
  } else {
    ctx.fillStyle = highlight ? '#fbbf24' : '#e4e4e7';
    ctx.font = `700 ${Math.max(10, Math.floor(radius * 0.85))}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(getInitials(label), cx, cy + 1);
  }
  ctx.restore();
}

function triggerCanvasDownload(canvas: HTMLCanvasElement, filename: string) {
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.download = filename;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

interface NodeBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export async function exportFullBracketPng(params: {
  config: ChampionshipConfig;
  matchups: Matchup[];
  participants: Participant[];
  publishedResults?: PublishedResult[];
}): Promise<void> {
  const { config, matchups, participants, publishedResults = [] } = params;
  const hasRoundOf32 = matchups.some((m) => m.stage === 'round_of_32');
  const width = hasRoundOf32 ? 2480 : 1920;
  const height = hasRoundOf32 ? 1280 : 1080;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível no navegador.');

  // Preload avatars best-effort for participants in the bracket
  const activeParticipantIds = new Set<string>();
  matchups.forEach((m) => {
    if (m.participantAId) activeParticipantIds.add(m.participantAId);
    if (m.participantBId) activeParticipantIds.add(m.participantBId);
  });
  const avatarMap = new Map<string, HTMLImageElement | null>();
  await Promise.all(
    Array.from(activeParticipantIds).map(async (pid) => {
      const part = participants.find((p) => p.id === pid);
      if (part?.avatarUrl) {
        avatarMap.set(pid, await loadSafeCorsImage(part.avatarUrl));
      }
    }),
  );

  // Darkroom Studio Backdrop
  ctx.fillStyle = '#050506';
  ctx.fillRect(0, 0, width, height);

  // Subtle top spotlight glow
  const topGlow = ctx.createRadialGradient(width / 2, 0, 40, width / 2, 0, 820);
  topGlow.addColorStop(0, 'rgba(251, 191, 36, 0.14)');
  topGlow.addColorStop(1, 'rgba(5, 5, 6, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, width, height);

  // Studio hairline grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx < width; gx += 48) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let gy = 0; gy < height; gy += 48) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }

  // Outer broadcast frame
  ctx.strokeStyle = '#27272a';
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 28, width - 56, height - 56);

  // Header
  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${config.organizer.toUpperCase()}  ·  CHAVEAMENTO OFICIAL`, 64, 78);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 42px "Bricolage Grotesque", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    `${config.title} — ${hasRoundOf32 ? '16-avos até a Grande Final' : 'Oitavas até a Grande Final'}`,
    64,
    128,
  );

  ctx.fillStyle = '#a1a1aa';
  ctx.font = '500 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    hasRoundOf32
      ? `${config.edition}  ·  64 Vagas (8 Grupos × 8 · 4 Classificados por Chave)`
      : `${config.edition}  ·  Cruzamento 1º vs 2º dos Grupos A–H`,
    64,
    160,
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#e4e4e7';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText('@JPEdits00', width - 64, 82);
  ctx.fillStyle = '#71717a';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.fillText(
    `Atualizado em ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date())}`,
    width - 64,
    112,
  );

  // Header divider
  ctx.strokeStyle = '#27272a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(64, 184);
  ctx.lineTo(width - 64, 184);
  ctx.stroke();

  const boxW = hasRoundOf32 ? 210 : 224;
  const boxH = hasRoundOf32 ? 84 : 104;
  const finalW = hasRoundOf32 ? 256 : 276;
  const finalH = 132;

  const nodes: Record<string, NodeBox> = {};
  const connectors: Array<[string, string, 'L' | 'R']> = [];
  let finalY = 0;

  if (hasRoundOf32) {
    const colX = {
      r32L: 64,
      r16L: 312,
      qfL: 560,
      sfL: 808,
      final: (width - finalW) / 2,
      sfR: width - 808 - boxW,
      qfR: width - 560 - boxW,
      r16R: width - 312 - boxW,
      r32R: width - 64 - boxW,
    };
    const r32Ys = Array.from({ length: 8 }, (_, idx) => 240 + idx * 114);
    const r16Ys = [
      (r32Ys[0] + r32Ys[1]) / 2,
      (r32Ys[2] + r32Ys[3]) / 2,
      (r32Ys[4] + r32Ys[5]) / 2,
      (r32Ys[6] + r32Ys[7]) / 2,
    ];
    const qfYs = [(r16Ys[0] + r16Ys[1]) / 2, (r16Ys[2] + r16Ys[3]) / 2];
    const sfY = (qfYs[0] + qfYs[1]) / 2;
    finalY = sfY - (finalH - boxH) / 2;

    for (let i = 0; i < 8; i++) {
      nodes[`t${i + 1}`] = { id: `t${i + 1}`, x: colX.r32L, y: r32Ys[i], w: boxW, h: boxH };
      nodes[`t${i + 9}`] = { id: `t${i + 9}`, x: colX.r32R, y: r32Ys[i], w: boxW, h: boxH };
    }
    for (let i = 0; i < 4; i++) {
      nodes[`o${i + 1}`] = { id: `o${i + 1}`, x: colX.r16L, y: r16Ys[i], w: boxW, h: boxH };
      nodes[`o${i + 5}`] = { id: `o${i + 5}`, x: colX.r16R, y: r16Ys[i], w: boxW, h: boxH };
    }
    nodes.q1 = { id: 'q1', x: colX.qfL, y: qfYs[0], w: boxW, h: boxH };
    nodes.q2 = { id: 'q2', x: colX.qfL, y: qfYs[1], w: boxW, h: boxH };
    nodes.q3 = { id: 'q3', x: colX.qfR, y: qfYs[0], w: boxW, h: boxH };
    nodes.q4 = { id: 'q4', x: colX.qfR, y: qfYs[1], w: boxW, h: boxH };
    nodes.s1 = { id: 's1', x: colX.sfL, y: sfY, w: boxW, h: boxH };
    nodes.s2 = { id: 's2', x: colX.sfR, y: sfY, w: boxW, h: boxH };
    nodes.f1 = { id: 'f1', x: colX.final, y: finalY, w: finalW, h: finalH };

    ctx.textAlign = 'center';
    ctx.fillStyle = '#71717a';
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText('16-AVOS (LADO A)', colX.r32L + boxW / 2, 220);
    ctx.fillText('OITAVAS', colX.r16L + boxW / 2, 220);
    ctx.fillText('QUARTAS', colX.qfL + boxW / 2, 220);
    ctx.fillText('SEMIFINAL 01', colX.sfL + boxW / 2, 220);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('GRANDE FINAL', colX.final + finalW / 2, 220);
    ctx.fillStyle = '#71717a';
    ctx.fillText('SEMIFINAL 02', colX.sfR + boxW / 2, 220);
    ctx.fillText('QUARTAS', colX.qfR + boxW / 2, 220);
    ctx.fillText('OITAVAS', colX.r16R + boxW / 2, 220);
    ctx.fillText('16-AVOS (LADO B)', colX.r32R + boxW / 2, 220);

    connectors.push(
      ['t1', 'o1', 'L'], ['t2', 'o1', 'L'], ['t3', 'o2', 'L'], ['t4', 'o2', 'L'],
      ['t5', 'o3', 'L'], ['t6', 'o3', 'L'], ['t7', 'o4', 'L'], ['t8', 'o4', 'L'],
      ['o1', 'q1', 'L'], ['o2', 'q1', 'L'], ['o3', 'q2', 'L'], ['o4', 'q2', 'L'],
      ['q1', 's1', 'L'], ['q2', 's1', 'L'], ['s1', 'f1', 'L'],
      ['t9', 'o5', 'R'], ['t10', 'o5', 'R'], ['t11', 'o6', 'R'], ['t12', 'o6', 'R'],
      ['t13', 'o7', 'R'], ['t14', 'o7', 'R'], ['t15', 'o8', 'R'], ['t16', 'o8', 'R'],
      ['o5', 'q3', 'R'], ['o6', 'q3', 'R'], ['o7', 'q4', 'R'], ['o8', 'q4', 'R'],
      ['q3', 's2', 'R'], ['q4', 's2', 'R'], ['s2', 'f1', 'R'],
    );
  } else {
    const colX = {
      r16L: 64,
      qfL: 326,
      sfL: 588,
      final: (width - finalW) / 2,
      sfR: width - 588 - boxW,
      qfR: width - 326 - boxW,
      r16R: width - 64 - boxW,
    };

    const r16Ys = [255, 430, 650, 825];
    const qfYs = [
      (r16Ys[0] + r16Ys[1]) / 2,
      (r16Ys[2] + r16Ys[3]) / 2,
    ];
    const sfY = (qfYs[0] + qfYs[1]) / 2;
    finalY = sfY - (finalH - boxH) / 2;

    Object.assign(nodes, {
      o1: { id: 'o1', x: colX.r16L, y: r16Ys[0], w: boxW, h: boxH },
      o2: { id: 'o2', x: colX.r16L, y: r16Ys[1], w: boxW, h: boxH },
      o3: { id: 'o3', x: colX.r16L, y: r16Ys[2], w: boxW, h: boxH },
      o4: { id: 'o4', x: colX.r16L, y: r16Ys[3], w: boxW, h: boxH },
      q1: { id: 'q1', x: colX.qfL, y: qfYs[0], w: boxW, h: boxH },
      q2: { id: 'q2', x: colX.qfL, y: qfYs[1], w: boxW, h: boxH },
      s1: { id: 's1', x: colX.sfL, y: sfY, w: boxW, h: boxH },
      f1: { id: 'f1', x: colX.final, y: finalY, w: finalW, h: finalH },
      s2: { id: 's2', x: colX.sfR, y: sfY, w: boxW, h: boxH },
      q3: { id: 'q3', x: colX.qfR, y: qfYs[0], w: boxW, h: boxH },
      q4: { id: 'q4', x: colX.qfR, y: qfYs[1], w: boxW, h: boxH },
      o5: { id: 'o5', x: colX.r16R, y: r16Ys[0], w: boxW, h: boxH },
      o6: { id: 'o6', x: colX.r16R, y: r16Ys[1], w: boxW, h: boxH },
      o7: { id: 'o7', x: colX.r16R, y: r16Ys[2], w: boxW, h: boxH },
      o8: { id: 'o8', x: colX.r16R, y: r16Ys[3], w: boxW, h: boxH },
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#71717a';
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText('OITAVAS (LADO A)', colX.r16L + boxW / 2, 224);
    ctx.fillText('QUARTAS', colX.qfL + boxW / 2, 224);
    ctx.fillText('SEMIFINAL 01', colX.sfL + boxW / 2, 224);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('GRANDE FINAL', colX.final + finalW / 2, 224);
    ctx.fillStyle = '#71717a';
    ctx.fillText('SEMIFINAL 02', colX.sfR + boxW / 2, 224);
    ctx.fillText('QUARTAS', colX.qfR + boxW / 2, 224);
    ctx.fillText('OITAVAS (LADO B)', colX.r16R + boxW / 2, 224);

    connectors.push(
      ['o1', 'q1', 'L'], ['o2', 'q1', 'L'], ['o3', 'q2', 'L'], ['o4', 'q2', 'L'],
      ['q1', 's1', 'L'], ['q2', 's1', 'L'], ['s1', 'f1', 'L'],
      ['o5', 'q3', 'R'], ['o6', 'q3', 'R'], ['o7', 'q4', 'R'], ['o8', 'q4', 'R'],
      ['q3', 's2', 'R'], ['q4', 's2', 'R'], ['s2', 'f1', 'R'],
    );
  }

  for (const [fromId, toId, dir] of connectors) {
    const fromBox = nodes[fromId];
    const toBox = nodes[toId];
    if (!fromBox || !toBox) continue;
    const fromMatch = matchups.find((m) => m.id === fromId);
    const hasWinner = Boolean(fromMatch?.winnerId);

    const startX = dir === 'L' ? fromBox.x + fromBox.w : fromBox.x;
    const startY = fromBox.y + fromBox.h / 2;
    const endX = dir === 'L' ? toBox.x : toBox.x + toBox.w;
    const endY = toBox.y + toBox.h / 2;
    const midX = (startX + endX) / 2;

    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(midX, startY);
    ctx.lineTo(midX, endY);
    ctx.lineTo(endX, endY);
    ctx.strokeStyle = hasWinner ? '#fbbf24' : '#3f3f46';
    ctx.lineWidth = hasWinner ? 2.5 : 1.5;
    ctx.stroke();

    // Small junction node dot
    ctx.beginPath();
    ctx.arc(endX, endY, 3, 0, Math.PI * 2);
    ctx.fillStyle = hasWinner ? '#fbbf24' : '#52525b';
    ctx.fill();
  }

  // Draw every matchup card
  for (const m of matchups) {
    const box = nodes[m.id];
    if (!box) continue;

    const isFinal = m.stage === 'final';
    const partA = m.participantAId ? participants.find((p) => p.id === m.participantAId) : undefined;
    const partB = m.participantBId ? participants.find((p) => p.id === m.participantBId) : undefined;
    const { seedA, seedB } = getMatchupSeedLabels(m.id, hasRoundOf32);
    const published = publishedResults.find((r) => r.groupId === m.id && r.published);

    // Card background
    ctx.fillStyle = isFinal ? '#111116' : '#0b0b0e';
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.strokeStyle = isFinal ? '#fbbf24' : m.winnerId ? '#52525b' : '#27272a';
    ctx.lineWidth = isFinal ? 2 : 1.25;
    ctx.strokeRect(box.x, box.y, box.w, box.h);

    // Card top label bar
    const headerH = isFinal ? 30 : 24;
    ctx.fillStyle = isFinal ? '#1f190c' : '#111115';
    ctx.fillRect(box.x, box.y, box.w, headerH);
    ctx.textAlign = 'left';
    ctx.fillStyle = isFinal ? '#fbbf24' : '#a1a1aa';
    ctx.font = `700 ${isFinal ? 12 : 10}px "JetBrains Mono", monospace`;
    ctx.fillText(truncateText(ctx, m.label.toUpperCase(), box.w - 16), box.x + 10, box.y + (isFinal ? 19 : 16));

    // Competitor rows
    const rowH = (box.h - headerH) / 2;
    const rows = [
      { part: partA, seed: seedA, y: box.y + headerH },
      { part: partB, seed: seedB, y: box.y + headerH + rowH },
    ];

    rows.forEach((row, idx) => {
      const won = Boolean(m.winnerId && row.part && m.winnerId === row.part.id);
      if (won) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.14)';
        ctx.fillRect(box.x + 1, row.y + 1, box.w - 2, rowH - 2);
      }
      if (idx === 1) {
        ctx.strokeStyle = '#27272a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(box.x, row.y);
        ctx.lineTo(box.x + box.w, row.y);
        ctx.stroke();
      }

      const centerY = row.y + rowH / 2;
      const avatarR = isFinal ? 14 : 11;
      const avatarImg = row.part ? avatarMap.get(row.part.id) || null : null;
      drawCircularAvatar(
        ctx,
        avatarImg,
        row.part?.name || row.seed,
        box.x + 18,
        centerY,
        avatarR,
        won,
      );

      // Name / seed
      const voteEntry =
        published && row.part
          ? published.standings.find((s) => s.participantId === row.part!.id)
          : undefined;
      const rightReserve = won ? 36 : voteEntry ? 44 : 12;
      const textMaxW = box.w - 42 - rightReserve;

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = row.part ? (won ? '#fde68a' : '#f4f4f5') : '#71717a';
      ctx.font = `${won ? '700' : '600'} ${isFinal ? 15 : 12.5}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const labelText = row.part ? row.part.name : row.seed;
      ctx.fillText(truncateText(ctx, labelText, textMaxW), box.x + 36, centerY);

      if (won) {
        ctx.textAlign = 'right';
        ctx.fillStyle = '#fbbf24';
        ctx.font = '700 11px "JetBrains Mono", monospace';
        ctx.fillText('VENC', box.x + box.w - 8, centerY);
      } else if (voteEntry) {
        ctx.textAlign = 'right';
        ctx.fillStyle = '#a1a1aa';
        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.fillText(`${voteEntry.votes}v`, box.x + box.w - 8, centerY);
      }
    });
  }

  // Champion Spotlight Box above or below Final
  const finalM = matchups.find((m) => m.id === 'f1');
  const champion = finalM?.winnerId
    ? participants.find((p) => p.id === finalM.winnerId)
    : undefined;

  const champBoxW = 360;
  const champBoxH = 96;
  const champBoxX = (width - champBoxW) / 2;
  const champBoxY = finalY + finalH + 46;

  ctx.fillStyle = champion ? '#161106' : '#0b0b0e';
  ctx.fillRect(champBoxX, champBoxY, champBoxW, champBoxH);
  ctx.strokeStyle = champion ? '#fbbf24' : '#27272a';
  ctx.lineWidth = champion ? 2 : 1;
  ctx.strokeRect(champBoxX, champBoxY, champBoxW, champBoxH);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 12px "JetBrains Mono", monospace';
  ctx.fillText(
    champion ? 'CAMPEÃO OFICIAL DO CAMP JP' : 'TROFÉU CAMP JP · CAMPEÃO',
    champBoxX + champBoxW / 2,
    champBoxY + 30,
  );
  ctx.fillStyle = champion ? '#ffffff' : '#71717a';
  ctx.font = '800 24px "Bricolage Grotesque", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    champion ? truncateText(ctx, champion.name, champBoxW - 36) : 'A definir na Grande Final',
    champBoxX + champBoxW / 2,
    champBoxY + 68,
  );

  // Footer Bar
  ctx.textAlign = 'center';
  ctx.fillStyle = '#52525b';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText(
    'CAMP JP · Organização @JPEdits00 · Cruzamento oficial 1º vs 2º',
    width / 2,
    height - 46,
  );

  triggerCanvasDownload(canvas, 'camp-jp-chaveamento-oficial.png');
}

export async function exportMatchupCardPng(params: {
  config: ChampionshipConfig;
  matchup: Matchup;
  participantA?: Participant;
  participantB?: Participant;
  seedA: string;
  seedB: string;
}): Promise<void> {
  const { config, matchup, participantA, participantB, seedA, seedB } = params;
  const width = 1280;
  const height = 720;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível no navegador.');

  const [imgA, imgB] = await Promise.all([
    participantA?.avatarUrl ? loadSafeCorsImage(participantA.avatarUrl) : Promise.resolve(null),
    participantB?.avatarUrl ? loadSafeCorsImage(participantB.avatarUrl) : Promise.resolve(null),
  ]);

  ctx.fillStyle = '#050506';
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width / 2, height / 2, 30, width / 2, height / 2, 540);
  glow.addColorStop(0, 'rgba(251, 191, 36, 0.14)');
  glow.addColorStop(1, 'rgba(5, 5, 6, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#27272a';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, width - 48, height - 48);

  // Header
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 16px "JetBrains Mono", monospace';
  ctx.fillText(`${config.title.toUpperCase()}  ·  CONFRONTO OFICIAL  ·  @JPEdits00`, width / 2, 76);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 38px "Bricolage Grotesque", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(matchup.label, width / 2, 128);

  // Cards A & B
  const cardW = 470;
  const cardH = 420;
  const cardY = 185;
  const leftX = 78;
  const rightX = width - 78 - cardW;

  const sides = [
    { x: leftX, part: participantA, img: imgA, seed: seedA },
    { x: rightX, part: participantB, img: imgB, seed: seedB },
  ];

  for (const side of sides) {
    const isWinner = Boolean(matchup.winnerId && side.part && matchup.winnerId === side.part.id);
    ctx.fillStyle = '#0b0b0e';
    ctx.fillRect(side.x, cardY, cardW, cardH);
    ctx.strokeStyle = isWinner ? '#fbbf24' : '#27272a';
    ctx.lineWidth = isWinner ? 2.5 : 1.5;
    ctx.strokeRect(side.x, cardY, cardW, cardH);

    const cx = side.x + cardW / 2;
    drawCircularAvatar(
      ctx,
      side.img,
      side.part?.name || side.seed,
      cx,
      cardY + 135,
      78,
      isWinner,
    );

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fbbf24';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.fillText(side.seed.toUpperCase(), cx, cardY + 258);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 30px "Bricolage Grotesque", "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      truncateText(ctx, side.part?.name || 'A definir', cardW - 48),
      cx,
      cardY + 306,
    );

    ctx.fillStyle = '#a1a1aa';
    ctx.font = '500 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      truncateText(
        ctx,
        side.part?.channelName || side.part?.editTitle || 'Aguardando definição',
        cardW - 48,
      ),
      cx,
      cardY + 344,
    );

    if (isWinner) {
      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillText('VENCEDOR OFICIAL', cx, cardY + 390);
    }
  }

  // Center VS badge
  ctx.fillStyle = '#18181b';
  ctx.fillRect(width / 2 - 44, cardY + cardH / 2 - 34, 88, 68);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2;
  ctx.strokeRect(width / 2 - 44, cardY + cardH / 2 - 34, 88, 68);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 28px "JetBrains Mono", monospace';
  ctx.fillText('VS', width / 2, cardY + cardH / 2 + 2);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#71717a';
  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillText(`${config.edition} · Vote ao vivo no site oficial`, width / 2, height - 48);

  triggerCanvasDownload(canvas, `camp-jp-confronto-${matchup.id}.png`);
}
