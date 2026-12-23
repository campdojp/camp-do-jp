import { getMatchupSeedLabels } from '../config/constants';
import { SITE_THEMES, type SiteThemeId } from '../context/ThemeContext';
import type {
  ChampionshipConfig,
  Matchup,
  Participant,
  PublishedResult,
} from '../types/championship';

interface ExportThemePalette {
  id: SiteThemeId;
  label: string;
  bg: string;
  surface: string;
  surfaceAlt: string;
  headerStrip: string;
  headerStripFinal: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textDim: string;
  accent: string;
  accentText: string;
  accentSoft: string;
  accentGlow: string;
  gridStroke: string;
  avatarBg: string;
  avatarAccentBg: string;
  isLight: boolean;
  isMono: boolean;
}

const EXPORT_PALETTES: Record<SiteThemeId, ExportThemePalette> = {
  dourado: {
    id: 'dourado',
    label: 'Ouro de Oscar',
    bg: '#060608',
    surface: '#0d0d12',
    surfaceAlt: '#14141b',
    headerStrip: '#14141a',
    headerStripFinal: '#231b0b',
    border: '#27272e',
    borderStrong: '#52525b',
    text: '#ffffff',
    textMuted: '#b4b4bd',
    textDim: '#767681',
    accent: '#facc15',
    accentText: '#fde68a',
    accentSoft: 'rgba(250, 204, 21, 0.14)',
    accentGlow: 'rgba(250, 204, 21, 0.16)',
    gridStroke: 'rgba(255, 255, 255, 0.03)',
    avatarBg: '#191920',
    avatarAccentBg: '#27200d',
    isLight: false,
    isMono: false,
  },
  natal: {
    id: 'natal',
    label: 'Noite de Natal',
    bg: '#07110d',
    surface: '#0e1d16',
    surfaceAlt: '#152b21',
    headerStrip: '#14281f',
    headerStripFinal: '#2e101c',
    border: '#1f3a2e',
    borderStrong: '#e11d48',
    text: '#f8faf9',
    textMuted: '#a6beb3',
    textDim: '#6f8b7e',
    accent: '#e11d48',
    accentText: '#fde047',
    accentSoft: 'rgba(225, 29, 72, 0.16)',
    accentGlow: 'rgba(225, 29, 72, 0.18)',
    gridStroke: 'rgba(250, 204, 21, 0.035)',
    avatarBg: '#162d22',
    avatarAccentBg: '#33111f',
    isLight: false,
    isMono: false,
  },
  anonovo: {
    id: 'anonovo',
    label: 'Virada de Ano',
    bg: '#060714',
    surface: '#0d1126',
    surfaceAlt: '#141a38',
    headerStrip: '#131833',
    headerStripFinal: '#222112',
    border: '#242c52',
    borderStrong: '#fde047',
    text: '#f8fafc',
    textMuted: '#a6b2ce',
    textDim: '#6b7a9e',
    accent: '#fde047',
    accentText: '#fef08a',
    accentSoft: 'rgba(253, 224, 71, 0.14)',
    accentGlow: 'rgba(147, 197, 253, 0.16)',
    gridStroke: 'rgba(253, 224, 71, 0.03)',
    avatarBg: '#151b3b',
    avatarAccentBg: '#2b2814',
    isLight: false,
    isMono: false,
  },
  pb: {
    id: 'pb',
    label: 'Noir 35mm',
    bg: '#040404',
    surface: '#0e0e0e',
    surfaceAlt: '#161616',
    headerStrip: '#171717',
    headerStripFinal: '#242424',
    border: '#2b2b2b',
    borderStrong: '#737373',
    text: '#fafafa',
    textMuted: '#c4c4c4',
    textDim: '#7f7f7f',
    accent: '#f4f4f5',
    accentText: '#ffffff',
    accentSoft: 'rgba(244, 244, 245, 0.14)',
    accentGlow: 'rgba(255, 255, 255, 0.1)',
    gridStroke: 'rgba(255, 255, 255, 0.035)',
    avatarBg: '#1a1a1a',
    avatarAccentBg: '#2a2a2a',
    isLight: false,
    isMono: true,
  },
  claro: {
    id: 'claro',
    label: 'Papel Editorial',
    bg: '#f7f4ec',
    surface: '#ffffff',
    surfaceAlt: '#f1ece0',
    headerStrip: '#efe9dc',
    headerStripFinal: '#fef3c7',
    border: '#d6cfc0',
    borderStrong: '#9f9684',
    text: '#1c1917',
    textMuted: '#57534e',
    textDim: '#78716c',
    accent: '#b45309',
    accentText: '#92400e',
    accentSoft: 'rgba(180, 83, 9, 0.12)',
    accentGlow: 'rgba(180, 83, 9, 0.12)',
    gridStroke: 'rgba(28, 25, 23, 0.045)',
    avatarBg: '#ece6d8',
    avatarAccentBg: '#fef3c7',
    isLight: true,
    isMono: false,
  },
  escuro: {
    id: 'escuro',
    label: 'Ilha de Corte',
    bg: '#060b14',
    surface: '#0e1624',
    surfaceAlt: '#152033',
    headerStrip: '#141f31',
    headerStripFinal: '#1e2c44',
    border: '#253249',
    borderStrong: '#526582',
    text: '#f8fafc',
    textMuted: '#94a3b8',
    textDim: '#64748b',
    accent: '#cbd5e1',
    accentText: '#e2e8f0',
    accentSoft: 'rgba(203, 213, 225, 0.14)',
    accentGlow: 'rgba(148, 163, 184, 0.14)',
    gridStroke: 'rgba(203, 213, 225, 0.035)',
    avatarBg: '#172235',
    avatarAccentBg: '#24344e',
    isLight: false,
    isMono: false,
  },
  esmeralda: {
    id: 'esmeralda',
    label: 'Horizonte Ciano',
    bg: '#040b10',
    surface: '#0a1720',
    surfaceAlt: '#10222f',
    headerStrip: '#0f202c',
    headerStripFinal: '#0c2c38',
    border: '#1c3a4b',
    borderStrong: '#2f657e',
    text: '#f0f9ff',
    textMuted: '#93b4c5',
    textDim: '#5c8194',
    accent: '#22d3ee',
    accentText: '#67e8f9',
    accentSoft: 'rgba(34, 211, 238, 0.14)',
    accentGlow: 'rgba(34, 211, 238, 0.16)',
    gridStroke: 'rgba(34, 211, 238, 0.04)',
    avatarBg: '#122735',
    avatarAccentBg: '#0b3544',
    isLight: false,
    isMono: false,
  },
  carmesim: {
    id: 'carmesim',
    label: 'Tapete Rubi',
    bg: '#0a060f',
    surface: '#140c1d',
    surfaceAlt: '#1d1229',
    headerStrip: '#1b1126',
    headerStripFinal: '#331227',
    border: '#322042',
    borderStrong: '#69345a',
    text: '#fff1f2',
    textMuted: '#c2a7bc',
    textDim: '#886a82',
    accent: '#fb7185',
    accentText: '#fda4af',
    accentSoft: 'rgba(251, 113, 133, 0.15)',
    accentGlow: 'rgba(251, 113, 133, 0.16)',
    gridStroke: 'rgba(251, 113, 133, 0.035)',
    avatarBg: '#231630',
    avatarAccentBg: '#3c152b',
    isLight: false,
    isMono: false,
  },
  brasa: {
    id: 'brasa',
    label: 'Âmbar Solar',
    bg: '#0b0604',
    surface: '#160d09',
    surfaceAlt: '#21140d',
    headerStrip: '#1e120c',
    headerStripFinal: '#341b0b',
    border: '#382217',
    borderStrong: '#754223',
    text: '#fff7ed',
    textMuted: '#c8a995',
    textDim: '#8f6d59',
    accent: '#fb923c',
    accentText: '#fdba74',
    accentSoft: 'rgba(251, 146, 60, 0.15)',
    accentGlow: 'rgba(251, 146, 60, 0.17)',
    gridStroke: 'rgba(251, 146, 60, 0.035)',
    avatarBg: '#261710',
    avatarAccentBg: '#3e200d',
    isLight: false,
    isMono: false,
  },
  ametista: {
    id: 'ametista',
    label: 'Prisma Violeta',
    bg: '#07050f',
    surface: '#120e21',
    surfaceAlt: '#1b1430',
    headerStrip: '#19132d',
    headerStripFinal: '#2a1a47',
    border: '#2f244e',
    borderStrong: '#5b4294',
    text: '#faf5ff',
    textMuted: '#b7a9d4',
    textDim: '#7f6ea1',
    accent: '#c084fc',
    accentText: '#d8b4fe',
    accentSoft: 'rgba(192, 132, 252, 0.15)',
    accentGlow: 'rgba(192, 132, 252, 0.16)',
    gridStroke: 'rgba(192, 132, 252, 0.04)',
    avatarBg: '#211938',
    avatarAccentBg: '#321e56',
    isLight: false,
    isMono: false,
  },
  menta: {
    id: 'menta',
    label: 'Jade Digital',
    bg: '#040b09',
    surface: '#0a1814',
    surfaceAlt: '#10241e',
    headerStrip: '#0f221c',
    headerStripFinal: '#0c3025',
    border: '#1b3e33',
    borderStrong: '#2e705c',
    text: '#ecfdf5',
    textMuted: '#91bfb0',
    textDim: '#5b8a7b',
    accent: '#34d399',
    accentText: '#6ee7b7',
    accentSoft: 'rgba(52, 211, 153, 0.14)',
    accentGlow: 'rgba(52, 211, 153, 0.16)',
    gridStroke: 'rgba(52, 211, 153, 0.038)',
    avatarBg: '#122922',
    avatarAccentBg: '#0c3829',
    isLight: false,
    isMono: false,
  },
};

function readActiveThemeFromDom(): SiteThemeId {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr && SITE_THEMES.some((t) => t.id === attr)) {
      return attr as SiteThemeId;
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem('campjp_theme_v2');
      if (saved && SITE_THEMES.some((t) => t.id === saved)) {
        return saved as SiteThemeId;
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return 'dourado';
}

function getExportPalette(themeId?: string): ExportThemePalette {
  const resolved =
    themeId && themeId in EXPORT_PALETTES
      ? (themeId as SiteThemeId)
      : readActiveThemeFromDom();
  return EXPORT_PALETTES[resolved] || EXPORT_PALETTES.dourado;
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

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
  palette: ExportThemePalette,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = highlight ? palette.avatarAccentBg : palette.avatarBg;
  ctx.fill();
  ctx.lineWidth = highlight ? 2.5 : 1.25;
  ctx.strokeStyle = highlight ? palette.accent : palette.borderStrong;
  ctx.stroke();

  if (img) {
    try {
      ctx.clip();
      if (palette.isMono && 'filter' in ctx) {
        ctx.filter = 'grayscale(100%) contrast(1.08)';
      }
      ctx.drawImage(img, cx - radius, cy - radius, radius * 2, radius * 2);
      if ('filter' in ctx) {
        ctx.filter = 'none';
      }
    } catch {
      ctx.fillStyle = highlight ? palette.accent : palette.text;
      ctx.font = `700 ${Math.max(10, Math.floor(radius * 0.85))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(getInitials(label), cx, cy + 1);
    }
  } else {
    ctx.fillStyle = highlight ? palette.accent : palette.text;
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
  themeId?: string;
}): Promise<void> {
  const { config, matchups, participants, publishedResults = [], themeId } = params;
  const palette = getExportPalette(themeId);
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

  // Theme backdrop
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle top spotlight glow matching active theme
  const topGlow = ctx.createRadialGradient(width / 2, 0, 40, width / 2, 0, 900);
  topGlow.addColorStop(0, palette.accentGlow);
  topGlow.addColorStop(1, palette.isLight ? 'rgba(247, 244, 236, 0)' : 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, width, height);

  // Studio hairline grid
  ctx.strokeStyle = palette.gridStroke;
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
  traceRoundedRect(ctx, 28, 28, width - 56, height - 56, 20);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Top accent bar inside frame
  ctx.fillStyle = palette.accent;
  ctx.fillRect(64, 28, 120, 4);

  // Header
  ctx.fillStyle = palette.accent;
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${config.organizer.toUpperCase()}  ·  CHAVEAMENTO OFICIAL`, 64, 80);

  ctx.fillStyle = palette.text;
  ctx.font = '800 42px "Bricolage Grotesque", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    `${config.title} — ${hasRoundOf32 ? '16-avos até a Grande Final' : 'Oitavas até a Grande Final'}`,
    64,
    130,
  );

  ctx.fillStyle = palette.textMuted;
  ctx.font = '500 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    hasRoundOf32
      ? `${config.edition}  ·  64 Vagas (8 Grupos × 8 · 4 Classificados por Chave)`
      : `${config.edition}  ·  Cruzamento 1º vs 2º dos Grupos A–H`,
    64,
    162,
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = palette.text;
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText('@JPEdits00', width - 64, 82);
  ctx.fillStyle = palette.textDim;
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.fillText(
    `Atualizado em ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date())}`,
    width - 64,
    112,
  );
  ctx.fillStyle = palette.accentText;
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillText(`Tema · ${palette.label}`, width - 64, 140);

  // Header divider
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(64, 186);
  ctx.lineTo(width - 64, 186);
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
    ctx.fillStyle = palette.textDim;
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText('16-AVOS (LADO A)', colX.r32L + boxW / 2, 220);
    ctx.fillText('OITAVAS', colX.r16L + boxW / 2, 220);
    ctx.fillText('QUARTAS', colX.qfL + boxW / 2, 220);
    ctx.fillText('SEMIFINAL 01', colX.sfL + boxW / 2, 220);
    ctx.fillStyle = palette.accent;
    ctx.fillText('GRANDE FINAL', colX.final + finalW / 2, 220);
    ctx.fillStyle = palette.textDim;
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
    ctx.fillStyle = palette.textDim;
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText('OITAVAS (LADO A)', colX.r16L + boxW / 2, 224);
    ctx.fillText('QUARTAS', colX.qfL + boxW / 2, 224);
    ctx.fillText('SEMIFINAL 01', colX.sfL + boxW / 2, 224);
    ctx.fillStyle = palette.accent;
    ctx.fillText('GRANDE FINAL', colX.final + finalW / 2, 224);
    ctx.fillStyle = palette.textDim;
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
    ctx.strokeStyle = hasWinner ? palette.accent : palette.borderStrong;
    ctx.lineWidth = hasWinner ? 2.5 : 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(endX, endY, 3, 0, Math.PI * 2);
    ctx.fillStyle = hasWinner ? palette.accent : palette.borderStrong;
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

    ctx.save();
    traceRoundedRect(ctx, box.x, box.y, box.w, box.h, 10);
    ctx.fillStyle = isFinal ? palette.surfaceAlt : palette.surface;
    ctx.fill();
    ctx.clip();

    // Card top label bar
    const headerH = isFinal ? 30 : 24;
    ctx.fillStyle = isFinal ? palette.headerStripFinal : palette.headerStrip;
    ctx.fillRect(box.x, box.y, box.w, headerH);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = isFinal ? palette.accent : palette.textMuted;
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
        ctx.fillStyle = palette.accentSoft;
        ctx.fillRect(box.x, row.y, box.w, rowH);
      }
      if (idx === 1) {
        ctx.strokeStyle = palette.border;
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
        palette,
      );

      const voteEntry =
        published && row.part
          ? published.standings.find((s) => s.participantId === row.part!.id)
          : undefined;
      const rightReserve = won ? 40 : voteEntry ? 44 : 12;
      const textMaxW = box.w - 42 - rightReserve;

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = row.part ? (won ? palette.accentText : palette.text) : palette.textDim;
      ctx.font = `${won ? '700' : '600'} ${isFinal ? 15 : 12.5}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const labelText = row.part ? row.part.name : row.seed;
      ctx.fillText(truncateText(ctx, labelText, textMaxW), box.x + 36, centerY);

      if (won) {
        ctx.textAlign = 'right';
        ctx.fillStyle = palette.accent;
        ctx.font = '700 11px "JetBrains Mono", monospace';
        ctx.fillText('VENC', box.x + box.w - 10, centerY);
      } else if (voteEntry) {
        const pct = Number.isFinite(voteEntry.percentage) ? Math.round(voteEntry.percentage) : 0;
        ctx.textAlign = 'right';
        ctx.fillStyle = palette.textMuted;
        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.fillText(`${pct}%`, box.x + box.w - 10, centerY);
      }
    });
    ctx.restore();

    traceRoundedRect(ctx, box.x, box.y, box.w, box.h, 10);
    ctx.strokeStyle = isFinal ? palette.accent : m.winnerId ? palette.borderStrong : palette.border;
    ctx.lineWidth = isFinal ? 2.25 : 1.25;
    ctx.stroke();
  }

  // Champion Spotlight Box
  const finalM = matchups.find((m) => m.id === 'f1');
  const champion = finalM?.winnerId
    ? participants.find((p) => p.id === finalM.winnerId)
    : undefined;

  const champBoxW = 380;
  const champBoxH = 98;
  const champBoxX = (width - champBoxW) / 2;
  const champBoxY = finalY + finalH + 46;

  traceRoundedRect(ctx, champBoxX, champBoxY, champBoxW, champBoxH, 14);
  ctx.fillStyle = champion ? palette.headerStripFinal : palette.surface;
  ctx.fill();
  ctx.strokeStyle = champion ? palette.accent : palette.border;
  ctx.lineWidth = champion ? 2 : 1.25;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = palette.accent;
  ctx.font = '700 12px "JetBrains Mono", monospace';
  ctx.fillText(
    champion ? 'CAMPEÃO OFICIAL DO CAMP JP' : 'TROFÉU CAMP JP · CAMPEÃO',
    champBoxX + champBoxW / 2,
    champBoxY + 32,
  );
  ctx.fillStyle = champion ? palette.text : palette.textDim;
  ctx.font = '800 24px "Bricolage Grotesque", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    champion ? truncateText(ctx, champion.name, champBoxW - 36) : 'A definir na Grande Final',
    champBoxX + champBoxW / 2,
    champBoxY + 70,
  );

  // Footer Bar
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.textDim;
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText(
    `CAMP JP · Organização @JPEdits00 · Cruzamento oficial 1º vs 2º · Tema: ${palette.label}`,
    width / 2,
    height - 46,
  );

  triggerCanvasDownload(canvas, `camp-jp-chaveamento-${palette.id}.png`);
}

export async function exportMatchupCardPng(params: {
  config: ChampionshipConfig;
  matchup: Matchup;
  participantA?: Participant;
  participantB?: Participant;
  seedA: string;
  seedB: string;
  themeId?: string;
}): Promise<void> {
  const { config, matchup, participantA, participantB, seedA, seedB, themeId } = params;
  const palette = getExportPalette(themeId);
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

  // Background matching active theme
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient glow
  const glow = ctx.createRadialGradient(width / 2, height / 2, 30, width / 2, height / 2, 580);
  glow.addColorStop(0, palette.accentGlow);
  glow.addColorStop(1, palette.isLight ? 'rgba(247, 244, 236, 0)' : 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Subtle grid lines
  ctx.strokeStyle = palette.gridStroke;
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

  // Outer frame
  traceRoundedRect(ctx, 24, 24, width - 48, height - 48, 22);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Top centered accent bar
  ctx.fillStyle = palette.accent;
  ctx.fillRect(width / 2 - 56, 24, 112, 4);

  // Header
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.accent;
  ctx.font = '700 15px "JetBrains Mono", monospace';
  ctx.fillText(`${config.title.toUpperCase()}  ·  CONFRONTO OFICIAL  ·  @JPEdits00`, width / 2, 78);

  ctx.fillStyle = palette.text;
  ctx.font = '800 38px "Bricolage Grotesque", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(matchup.label, width / 2, 128);

  // Cards A & B
  const cardW = 472;
  const cardH = 420;
  const cardY = 182;
  const leftX = 76;
  const rightX = width - 76 - cardW;

  const sides = [
    { x: leftX, part: participantA, img: imgA, seed: seedA },
    { x: rightX, part: participantB, img: imgB, seed: seedB },
  ];

  for (const side of sides) {
    const isWinner = Boolean(matchup.winnerId && side.part && matchup.winnerId === side.part.id);
    traceRoundedRect(ctx, side.x, cardY, cardW, cardH, 18);
    ctx.fillStyle = isWinner ? palette.surfaceAlt : palette.surface;
    ctx.fill();
    ctx.strokeStyle = isWinner ? palette.accent : palette.border;
    ctx.lineWidth = isWinner ? 2.5 : 1.5;
    ctx.stroke();

    const cx = side.x + cardW / 2;
    drawCircularAvatar(
      ctx,
      side.img,
      side.part?.name || side.seed,
      cx,
      cardY + 135,
      80,
      isWinner,
      palette,
    );

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = palette.accent;
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.fillText(side.seed.toUpperCase(), cx, cardY + 258);

    ctx.fillStyle = palette.text;
    ctx.font = '800 30px "Bricolage Grotesque", "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      truncateText(ctx, side.part?.name || 'A definir', cardW - 52),
      cx,
      cardY + 306,
    );

    ctx.fillStyle = palette.textMuted;
    ctx.font = '500 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      truncateText(
        ctx,
        side.part?.channelName || side.part?.editTitle || 'Aguardando definição',
        cardW - 52,
      ),
      cx,
      cardY + 344,
    );

    if (isWinner) {
      ctx.fillStyle = palette.accent;
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillText('VENCEDOR OFICIAL', cx, cardY + 388);
    }
  }

  // Center VS badge
  traceRoundedRect(ctx, width / 2 - 46, cardY + cardH / 2 - 36, 92, 72, 16);
  ctx.fillStyle = palette.surfaceAlt;
  ctx.fill();
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 2.25;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.accent;
  ctx.font = '800 28px "JetBrains Mono", monospace';
  ctx.fillText('VS', width / 2, cardY + cardH / 2 + 2);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = palette.textDim;
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText(
    `${config.edition}  ·  Vote ao vivo no site oficial  ·  Tema: ${palette.label}`,
    width / 2,
    height - 46,
  );

  triggerCanvasDownload(canvas, `camp-jp-confronto-${matchup.id}-${palette.id}.png`);
}
