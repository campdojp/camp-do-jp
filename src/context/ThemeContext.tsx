import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import type { CustomSiteTheme } from '../types/championship';
import { publishLiveSync, subscribeLiveSync } from '../utils/liveSyncBus';

export type SiteThemeId =
  | 'dourado'
  | 'natal'
  | 'anonovo'
  | 'claro'
  | 'escuro'
  | 'pb'
  | 'esmeralda'
  | 'carmesim'
  | 'brasa'
  | 'ametista'
  | 'menta';

export interface SiteThemeDefinition {
  id: SiteThemeId | string;
  name: string;
  subtitle: string;
  badge: string;
  isNew?: boolean;
  mode: 'dark' | 'light';
  swatches: [string, string, string];
  featureTitle: string;
  featureDescription: string;
  isCustom?: boolean;
  customData?: CustomSiteTheme;
}

export const SITE_THEMES: SiteThemeDefinition[] = [
  {
    id: 'dourado',
    name: 'Ouro de Oscar',
    subtitle: 'Noite de gala e ouro metálico',
    badge: 'Oficial',
    mode: 'dark',
    swatches: ['#070709', '#14141a', '#facc15'],
    featureTitle: 'Paleta oficial',
    featureDescription:
      'Preto profundo de sala escura com o dourado clássico do troféu CAMP JP.',
  },
  {
    id: 'natal',
    name: 'Noite de Natal',
    subtitle: 'Pinheiro profundo, carmesim e neve suave',
    badge: 'NOVO!',
    isNew: true,
    mode: 'dark',
    swatches: ['#07110d', '#11241c', '#e11d48'],
    featureTitle: 'Edição especial de Natal',
    featureDescription:
      'Neve caindo em câmera lenta e luzes quentes discretas no topo da tela.',
  },
  {
    id: 'anonovo',
    name: 'Virada de Ano',
    subtitle: 'Céu da meia-noite, champanhe e fogos',
    badge: 'NOVO!',
    isNew: true,
    mode: 'dark',
    swatches: ['#060714', '#101530', '#fde047'],
    featureTitle: 'Show de fogos ao vivo',
    featureDescription:
      'Solta fogos de artifício de vez em quando — e você pode disparar quando quiser.',
  },
  {
    id: 'pb',
    name: 'Noir 35mm',
    subtitle: 'Preto e branco de alto contraste',
    badge: 'Cinema',
    mode: 'dark',
    swatches: ['#030303', '#161616', '#f4f4f5'],
    featureTitle: 'Película monocromática',
    featureDescription:
      'Transforma capas e vitrines em preto e branco com clique de obturador.',
  },
  {
    id: 'claro',
    name: 'Papel Editorial',
    subtitle: 'Claro suave para leitura no sol',
    badge: 'Claro',
    mode: 'light',
    swatches: ['#f7f4ec', '#ffffff', '#b45309'],
    featureTitle: 'Leitura diurna',
    featureDescription:
      'Títulos sempre completos sobre papel quente claro com excelente nitidez.',
  },
  {
    id: 'escuro',
    name: 'Ilha de Corte',
    subtitle: 'Grafite frio de pós-produção',
    badge: 'Estúdio',
    mode: 'dark',
    swatches: ['#060b14', '#101827', '#cbd5e1'],
    featureTitle: 'Zero distração',
    featureDescription:
      'Tons neutros de timeline para deixar as edits dos participantes em evidência.',
  },
  {
    id: 'esmeralda',
    name: 'Horizonte Ciano',
    subtitle: 'Azul profundo com acento ciano',
    badge: 'Ao vivo',
    mode: 'dark',
    swatches: ['#040b10', '#0c1c26', '#22d3ee'],
    featureTitle: 'Clima de transmissão',
    featureDescription:
      'Prioriza automaticamente os grupos abertos no topo e destaca prazos.',
  },
  {
    id: 'carmesim',
    name: 'Tapete Rubi',
    subtitle: 'Ameixa escuro e rosa intenso',
    badge: 'Final',
    mode: 'dark',
    swatches: ['#0a060f', '#170f22', '#fb7185'],
    featureTitle: 'Tensão de decisão',
    featureDescription:
      'Atmosfera de mata-mata decisivo com destaque rubi nos duelos eliminatórios.',
  },
  {
    id: 'brasa',
    name: 'Âmbar Solar',
    subtitle: 'Carvão quente e laranja vivo',
    badge: 'Arena',
    mode: 'dark',
    swatches: ['#0b0604', '#1a0f0a', '#fb923c'],
    featureTitle: 'Energia quente',
    featureDescription:
      'Contraste firme entre carvão e brasa laranja, confortável em qualquer brilho.',
  },
  {
    id: 'ametista',
    name: 'Prisma Violeta',
    subtitle: 'Índigo noturno e lilás limpo',
    badge: 'Color',
    mode: 'dark',
    swatches: ['#07050f', '#140f24', '#c084fc'],
    featureTitle: 'Assinatura criativa',
    featureDescription:
      'Inspirado em painéis de color grading com contraste limpo para leitura rápida.',
  },
  {
    id: 'menta',
    name: 'Jade Digital',
    subtitle: 'Petróleo suave e verde menta',
    badge: 'Leve',
    mode: 'dark',
    swatches: ['#040b09', '#0b1d18', '#34d399'],
    featureTitle: 'Conforto prolongado',
    featureDescription:
      'Verde-petróleo calmo com botões menta nítidos, ideal para votar pelo celular.',
  },
];

const THEME_STORAGE_KEY = 'campjp_theme_v2';
const PREFS_STORAGE_KEY = 'campjp_ui_prefs_v2';

interface UiPrefsState {
  soundEnabled: boolean;
  reducedEffects: boolean;
  studioRecHud: boolean;
  compactCards: boolean;
  expandedTitles: boolean;
  largeText: boolean;
  thumbMode: boolean;
  highContrastBorders: boolean;
}

const DEFAULT_PREFS: UiPrefsState = {
  soundEnabled: true,
  reducedEffects: false,
  studioRecHud: false,
  compactCards: false,
  expandedTitles: false,
  largeText: false,
  thumbMode: false,
  highContrastBorders: false,
};

let sharedAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  sharedAudioCtx = new AudioCtx();
  return sharedAudioCtx;
}

export function playStudioTone(
  type: 'theme' | 'click' | 'egg' | 'shutter',
  enabled = true,
) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (type === 'shutter') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.045);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    } else if (type === 'egg') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.07);
      osc.frequency.setValueAtTime(783.99, now + 0.14);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.27);
    } else if (type === 'theme') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(660, now + 0.09);
      gain.gain.setValueAtTime(0.075, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(580, now);
      osc.frequency.exponentialRampToValueAtTime(380, now + 0.04);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    }
  } catch {
    // Ignore browser audio autoplay restrictions
  }
}

interface ThemeContextValue {
  theme: string;
  themeMeta: SiteThemeDefinition;
  availableThemes: SiteThemeDefinition[];
  customThemes: CustomSiteTheme[];
  disabledThemeIds: string[];
  syncDynamicThemes: (customThemes?: CustomSiteTheme[], disabledThemeIds?: string[]) => void;
  setTheme: (next: string, silent?: boolean) => void;
  soundEnabled: boolean;
  setSoundEnabled: (v: boolean) => void;
  reducedEffects: boolean;
  setReducedEffects: (v: boolean) => void;
  studioRecHud: boolean;
  setStudioRecHud: (v: boolean) => void;
  compactCards: boolean;
  setCompactCards: (v: boolean) => void;
  expandedTitles: boolean;
  setExpandedTitles: (v: boolean) => void;
  largeText: boolean;
  setLargeText: (v: boolean) => void;
  thumbMode: boolean;
  setThumbMode: (v: boolean) => void;
  highContrastBorders: boolean;
  setHighContrastBorders: (v: boolean) => void;
  resetVisualDefaults: () => void;
  activeToast: string | null;
  showNotice: (message: string) => void;
  dismissToast: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const CUSTOM_CSS_VAR_KEYS = [
  '--camp-bg',
  '--camp-surface',
  '--camp-surface-alt',
  '--camp-panel-top',
  '--camp-panel-bottom',
  '--camp-accent-bg-1',
  '--camp-accent-bg-2',
  '--camp-border',
  '--camp-border-strong',
  '--camp-text',
  '--camp-text-muted',
  '--camp-accent',
  '--camp-accent-hover',
  '--camp-accent-contrast',
  '--camp-glow-1',
  '--camp-glow-2',
  '--camp-grid-line',
] as const;

function hexToRgbTuple(hex: unknown): [number, number, number] {
  if (typeof hex !== 'string') return [20, 20, 26];
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [20, 20, 26];
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return [20, 20, 26];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function safeHex(hex: unknown, fallback: string): string {
  return typeof hex === 'string' && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(hex.trim())
    ? hex.trim()
    : fallback;
}

function isLightHex(hex: string): boolean {
  const [r, g, b] = hexToRgbTuple(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 > 155;
}

function mixHex(hexA: string, hexB: string, ratio: number): string {
  const [ar, ag, ab] = hexToRgbTuple(hexA);
  const [br, bg, bb] = hexToRgbTuple(hexB);
  const r = Math.round(ar + (br - ar) * ratio);
  const g = Math.round(ag + (bg - ag) * ratio);
  const b = Math.round(ab + (bb - ab) * ratio);
  return `#${[r, g, b].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('')}`;
}

function customThemeToDefinition(ct: CustomSiteTheme): SiteThemeDefinition {
  const mode: 'dark' | 'light' = ct.mode === 'light' ? 'light' : 'dark';
  const bg = safeHex(ct.bg, mode === 'light' ? '#f7f4ec' : '#0b0b10');
  const surface = safeHex(ct.surface, mode === 'light' ? '#ffffff' : '#14141b');
  const accent = safeHex(ct.accent, '#fbbf24');
  const text = safeHex(ct.text, mode === 'light' ? '#1c1917' : '#f4f4f5');
  const normalized: CustomSiteTheme = {
    ...ct,
    mode,
    bg,
    surface,
    accent,
    text,
    surfaceAlt: safeHex(ct.surfaceAlt, surface),
    swatches: [bg, surface, accent],
  };
  return {
    id: ct.id,
    name: typeof ct.name === 'string' && ct.name.trim() ? ct.name.trim() : 'Tema Personalizado',
    subtitle: (typeof ct.subtitle === 'string' && ct.subtitle.trim()) || 'Paleta criada no Estúdio',
    badge: (typeof ct.badge === 'string' && ct.badge.trim()) || 'Custom',
    mode,
    swatches: [bg, surface, accent],
    featureTitle: 'Tema exclusivo',
    featureDescription: `Criado pela organização do CAMP JP (${mode === 'light' ? 'claro' : 'escuro'}).`,
    isCustom: true,
    customData: normalized,
  };
}

function applyCustomCssVars(root: HTMLElement, ct: CustomSiteTheme) {
  const [ar, ag, ab] = hexToRgbTuple(ct.accent);
  const [tr, tg, tb] = hexToRgbTuple(ct.text);
  const isLight = ct.mode === 'light';
  const surfaceAlt = ct.surfaceAlt || mixHex(ct.surface, isLight ? '#000000' : '#ffffff', 0.05);
  const accentContrast = isLightHex(ct.accent) ? '#09090b' : '#ffffff';
  const vars: Record<(typeof CUSTOM_CSS_VAR_KEYS)[number], string> = {
    '--camp-bg': ct.bg,
    '--camp-surface': ct.surface,
    '--camp-surface-alt': surfaceAlt,
    '--camp-panel-top': mixHex(ct.surface, isLight ? '#ffffff' : '#ffffff', isLight ? 0.2 : 0.03),
    '--camp-panel-bottom': mixHex(ct.bg, ct.surface, 0.55),
    '--camp-accent-bg-1': `rgba(${ar}, ${ag}, ${ab}, ${isLight ? '0.14' : '0.18'})`,
    '--camp-accent-bg-2': mixHex(ct.surface, ct.bg, 0.55),
    '--camp-border': `rgba(${tr}, ${tg}, ${tb}, ${isLight ? '0.15' : '0.13'})`,
    '--camp-border-strong': `rgba(${ar}, ${ag}, ${ab}, 0.55)`,
    '--camp-text': ct.text,
    '--camp-text-muted': `rgba(${tr}, ${tg}, ${tb}, ${isLight ? '0.68' : '0.64'})`,
    '--camp-accent': ct.accent,
    '--camp-accent-hover': mixHex(ct.accent, '#ffffff', isLight ? 0 : 0.18),
    '--camp-accent-contrast': accentContrast,
    '--camp-glow-1': `rgba(${ar}, ${ag}, ${ab}, ${isLight ? '0.12' : '0.16'})`,
    '--camp-glow-2': `rgba(${ar}, ${ag}, ${ab}, ${isLight ? '0.07' : '0.09'})`,
    '--camp-grid-line': `rgba(${tr}, ${tg}, ${tb}, ${isLight ? '0.05' : '0.035'})`,
  };
  for (const key of CUSTOM_CSS_VAR_KEYS) {
    root.style.setProperty(key, vars[key]);
  }
}

function clearCustomCssVars(root: HTMLElement) {
  for (const key of CUSTOM_CSS_VAR_KEYS) {
    root.style.removeProperty(key);
  }
}

function isBuiltInTheme(v: unknown): v is SiteThemeId {
  return typeof v === 'string' && SITE_THEMES.some((t) => t.id === v);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [customThemes, setCustomThemes] = useState<CustomSiteTheme[]>([]);
  const [disabledThemeIds, setDisabledThemeIds] = useState<string[]>([]);

  const [theme, setThemeState] = useState<string>(() => {
    if (typeof window === 'undefined') return 'dourado';
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      return saved && saved.trim() ? saved.trim() : 'dourado';
    } catch {
      return 'dourado';
    }
  });

  const syncDynamicThemes = useCallback(
    (nextCustom?: CustomSiteTheme[], nextDisabled?: string[]) => {
      if (Array.isArray(nextCustom)) {
        const clean = nextCustom.filter(
          (ct): ct is CustomSiteTheme =>
            Boolean(ct && typeof ct === 'object' && typeof ct.id === 'string' && ct.id.trim()),
        );
        setCustomThemes((prev) => {
          try {
            if (JSON.stringify(prev) === JSON.stringify(clean)) return prev;
          } catch {
            // fallback to updating
          }
          return clean;
        });
      }
      if (Array.isArray(nextDisabled)) {
        const clean = nextDisabled.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()));
        setDisabledThemeIds((prev) => {
          if (prev.length === clean.length && prev.every((v, i) => v === clean[i])) return prev;
          return clean;
        });
      }
    },
    [],
  );

  const availableThemes = useMemo<SiteThemeDefinition[]>(() => {
    const disabledSet = new Set(disabledThemeIds);
    const enabledBuiltIns = SITE_THEMES.filter((t) => !disabledSet.has(t.id));
    const customs = customThemes
      .filter((ct) => ct && typeof ct.id === 'string' && !disabledSet.has(ct.id))
      .map(customThemeToDefinition);
    const merged = [...customs, ...enabledBuiltIns];
    return merged.length > 0 ? merged : [SITE_THEMES[0]];
  }, [customThemes, disabledThemeIds]);

  const [prefs, setPrefs] = useState<UiPrefsState>(() => {
    if (typeof window === 'undefined') return DEFAULT_PREFS;
    try {
      const raw =
        window.localStorage.getItem(PREFS_STORAGE_KEY) ||
        window.localStorage.getItem('campjp_ui_prefs_v1');
      if (!raw) return DEFAULT_PREFS;
      const parsed = JSON.parse(raw) as Partial<UiPrefsState>;
      return {
        soundEnabled: parsed.soundEnabled !== false,
        reducedEffects: Boolean(parsed.reducedEffects),
        studioRecHud: Boolean(parsed.studioRecHud),
        compactCards: Boolean(parsed.compactCards),
        expandedTitles: Boolean(parsed.expandedTitles),
        largeText: Boolean(parsed.largeText),
        thumbMode: Boolean(parsed.thumbMode),
        highContrastBorders: Boolean(parsed.highContrastBorders),
      };
    } catch {
      return DEFAULT_PREFS;
    }
  });

  const [activeToast, setActiveToast] = useState<string | null>(null);

  const themeMeta = useMemo<SiteThemeDefinition>(() => {
    const foundAvail = availableThemes.find((t) => t.id === theme);
    if (foundAvail) return foundAvail;
    if (isBuiltInTheme(theme)) {
      const built = SITE_THEMES.find((t) => t.id === theme);
      if (built) return built;
    }
    return availableThemes[0] || SITE_THEMES[0];
  }, [availableThemes, theme]);

  // If active theme was deleted or hidden (and server themes loaded), switch gracefully
  useEffect(() => {
    if (customThemes.length === 0 && disabledThemeIds.length === 0) return;
    if (!availableThemes.some((t) => t.id === theme) && !isBuiltInTheme(theme)) {
      const fallbackId = availableThemes[0]?.id || 'dourado';
      setThemeState(fallbackId);
    } else if (disabledThemeIds.includes(theme)) {
      const fallbackId = availableThemes[0]?.id || 'dourado';
      if (fallbackId !== theme) setThemeState(fallbackId);
    }
  }, [availableThemes, customThemes.length, disabledThemeIds, theme]);

  // Sync HTML attributes & characteristic classes synchronously before paint
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (themeMeta.isCustom && themeMeta.customData) {
      root.setAttribute('data-theme', themeMeta.mode === 'light' ? 'claro' : 'dourado');
      applyCustomCssVars(root, themeMeta.customData);
    } else {
      clearCustomCssVars(root);
      root.setAttribute('data-theme', themeMeta.id);
    }

    if (themeMeta.mode === 'light') {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    } else {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    }

    root.classList.toggle('camp-reduced-effects', prefs.reducedEffects);
    root.classList.toggle('studio-grid-overlay', prefs.studioRecHud);
    root.classList.toggle('camp-compact-cards', prefs.compactCards);
    root.classList.toggle(
      'theme-daylight-expanded',
      themeMeta.mode === 'light' || prefs.expandedTitles,
    );
    root.classList.toggle('theme-cinema-35mm', themeMeta.id === 'pb');
    root.classList.toggle('theme-dim-chrome', themeMeta.id === 'escuro');
    root.classList.toggle('theme-finale-tension', themeMeta.id === 'carmesim');
    root.classList.toggle('theme-natal-eve', themeMeta.id === 'natal');
    root.classList.toggle('theme-newyear-gala', themeMeta.id === 'anonovo');
    root.classList.toggle(
      'newyear-gold-theme',
      (themeMeta.id === 'dourado' || themeMeta.id === 'anonovo') && !prefs.reducedEffects,
    );
    root.classList.toggle('camp-large-text', prefs.largeText);
    root.classList.toggle('camp-thumb-mode', prefs.thumbMode);
    root.classList.toggle('camp-high-contrast', prefs.highContrastBorders);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme && typeof themeMeta.swatches?.[0] === 'string') {
      metaTheme.setAttribute('content', themeMeta.swatches[0]);
    }
  }, [
    themeMeta,
    prefs.reducedEffects,
    prefs.studioRecHud,
    prefs.compactCards,
    prefs.expandedTitles,
    prefs.largeText,
    prefs.thumbMode,
    prefs.highContrastBorders,
  ]);

  const setTheme = useCallback(
    (next: string, silent = false) => {
      setThemeState(next);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      publishLiveSync({ type: 'theme-changed', themeId: next });
      if (!silent) {
        playStudioTone(next === 'pb' ? 'shutter' : 'theme', prefs.soundEnabled);
      }
    },
    [prefs.soundEnabled],
  );

  const updatePrefs = useCallback((patch: Partial<UiPrefsState>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const unsub = subscribeLiveSync((event) => {
      if (event.type === 'theme-changed' && event.themeId) {
        setThemeState(event.themeId);
      }
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY && e.newValue?.trim()) {
        setThemeState(e.newValue.trim());
      } else if (e.key === PREFS_STORAGE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as Partial<UiPrefsState>;
          setPrefs({
            soundEnabled: parsed.soundEnabled !== false,
            reducedEffects: Boolean(parsed.reducedEffects),
            studioRecHud: Boolean(parsed.studioRecHud),
            compactCards: Boolean(parsed.compactCards),
            expandedTitles: Boolean(parsed.expandedTitles),
            largeText: Boolean(parsed.largeText),
            thumbMode: Boolean(parsed.thumbMode),
            highContrastBorders: Boolean(parsed.highContrastBorders),
          });
        } catch {
          // Ignore malformed preference JSON
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const resetVisualDefaults = useCallback(() => {
    setThemeState('dourado');
    setPrefs(DEFAULT_PREFS);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, 'dourado');
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(DEFAULT_PREFS));
    } catch {
      // Ignore storage errors
    }
    publishLiveSync({ type: 'theme-changed', themeId: 'dourado' });
    playStudioTone('theme', true);
  }, []);

  const showNotice = useCallback((message: string) => {
    setActiveToast(message);
  }, []);

  const dismissToast = useCallback(() => {
    setActiveToast(null);
  }, []);

  useEffect(() => {
    if (!activeToast) return;
    const t = window.setTimeout(() => setActiveToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [activeToast]);

  const setSoundEnabled = useCallback((v: boolean) => updatePrefs({ soundEnabled: v }), [updatePrefs]);
  const setReducedEffects = useCallback((v: boolean) => updatePrefs({ reducedEffects: v }), [updatePrefs]);
  const setStudioRecHud = useCallback((v: boolean) => updatePrefs({ studioRecHud: v }), [updatePrefs]);
  const setCompactCards = useCallback((v: boolean) => updatePrefs({ compactCards: v }), [updatePrefs]);
  const setExpandedTitles = useCallback((v: boolean) => updatePrefs({ expandedTitles: v }), [updatePrefs]);
  const setLargeText = useCallback((v: boolean) => updatePrefs({ largeText: v }), [updatePrefs]);
  const setThumbMode = useCallback((v: boolean) => updatePrefs({ thumbMode: v }), [updatePrefs]);
  const setHighContrastBorders = useCallback(
    (v: boolean) => updatePrefs({ highContrastBorders: v }),
    [updatePrefs],
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      themeMeta,
      availableThemes,
      customThemes,
      disabledThemeIds,
      syncDynamicThemes,
      setTheme,
      soundEnabled: prefs.soundEnabled,
      setSoundEnabled,
      reducedEffects: prefs.reducedEffects,
      setReducedEffects,
      studioRecHud: prefs.studioRecHud,
      setStudioRecHud,
      compactCards: prefs.compactCards,
      setCompactCards,
      expandedTitles: prefs.expandedTitles,
      setExpandedTitles,
      largeText: prefs.largeText,
      setLargeText,
      thumbMode: prefs.thumbMode,
      setThumbMode,
      highContrastBorders: prefs.highContrastBorders,
      setHighContrastBorders,
      resetVisualDefaults,
      activeToast,
      showNotice,
      dismissToast,
    }),
    [
      theme,
      themeMeta,
      availableThemes,
      customThemes,
      disabledThemeIds,
      syncDynamicThemes,
      setTheme,
      prefs.soundEnabled,
      setSoundEnabled,
      prefs.reducedEffects,
      setReducedEffects,
      prefs.studioRecHud,
      setStudioRecHud,
      prefs.compactCards,
      setCompactCards,
      prefs.expandedTitles,
      setExpandedTitles,
      prefs.largeText,
      setLargeText,
      prefs.thumbMode,
      setThumbMode,
      prefs.highContrastBorders,
      setHighContrastBorders,
      resetVisualDefaults,
      activeToast,
      showNotice,
      dismissToast,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme deve ser utilizado dentro de ThemeProvider');
  }
  return ctx;
}
