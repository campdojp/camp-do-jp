import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type SiteThemeId =
  | 'dourado'
  | 'claro'
  | 'escuro'
  | 'pb'
  | 'esmeralda'
  | 'carmesim'
  | 'brasa'
  | 'ametista'
  | 'menta';

export interface SiteThemeDefinition {
  id: SiteThemeId;
  name: string;
  subtitle: string;
  badge: string;
  mode: 'dark' | 'light';
  swatches: [string, string, string];
  featureTitle: string;
  featureDescription: string;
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

export function playStudioTone(
  type: 'theme' | 'click' | 'egg' | 'shutter',
  enabled = true,
) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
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

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // Ignore browser audio autoplay restrictions
  }
}

interface ThemeContextValue {
  theme: SiteThemeId;
  themeMeta: SiteThemeDefinition;
  setTheme: (next: SiteThemeId, silent?: boolean) => void;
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

function isValidTheme(v: unknown): v is SiteThemeId {
  return typeof v === 'string' && SITE_THEMES.some((t) => t.id === v);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<SiteThemeId>(() => {
    if (typeof window === 'undefined') return 'dourado';
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      return isValidTheme(saved) ? saved : 'dourado';
    } catch {
      return 'dourado';
    }
  });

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

  const themeMeta = useMemo(
    () => SITE_THEMES.find((t) => t.id === theme) || SITE_THEMES[0],
    [theme],
  );

  // Sync HTML attributes & characteristic classes whenever theme or preferences change
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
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
      theme === 'claro' || prefs.expandedTitles,
    );
    root.classList.toggle('theme-cinema-35mm', theme === 'pb');
    root.classList.toggle('theme-dim-chrome', theme === 'escuro');
    root.classList.toggle('theme-finale-tension', theme === 'carmesim');
    root.classList.toggle('newyear-gold-theme', theme === 'dourado' && !prefs.reducedEffects);
    root.classList.toggle('camp-large-text', prefs.largeText);
    root.classList.toggle('camp-thumb-mode', prefs.thumbMode);
    root.classList.toggle('camp-high-contrast', prefs.highContrastBorders);

    // Match mobile browser address bar / status bar color to active theme
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', themeMeta.swatches[0]);
    }
  }, [
    theme,
    themeMeta.mode,
    themeMeta.swatches,
    prefs.reducedEffects,
    prefs.studioRecHud,
    prefs.compactCards,
    prefs.expandedTitles,
    prefs.largeText,
    prefs.thumbMode,
    prefs.highContrastBorders,
  ]);

  const setTheme = useCallback(
    (next: SiteThemeId, silent = false) => {
      setThemeState(next);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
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

  const resetVisualDefaults = useCallback(() => {
    setThemeState('dourado');
    setPrefs(DEFAULT_PREFS);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, 'dourado');
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(DEFAULT_PREFS));
    } catch {
      // Ignore storage errors
    }
    playStudioTone('theme', true);
  }, []);

  const showNotice = useCallback((message: string) => {
    setActiveToast(message);
  }, []);

  useEffect(() => {
    if (!activeToast) return;
    const t = window.setTimeout(() => setActiveToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [activeToast]);

  const value: ThemeContextValue = {
    theme,
    themeMeta,
    setTheme,
    soundEnabled: prefs.soundEnabled,
    setSoundEnabled: (v) => updatePrefs({ soundEnabled: v }),
    reducedEffects: prefs.reducedEffects,
    setReducedEffects: (v) => updatePrefs({ reducedEffects: v }),
    studioRecHud: prefs.studioRecHud,
    setStudioRecHud: (v) => updatePrefs({ studioRecHud: v }),
    compactCards: prefs.compactCards,
    setCompactCards: (v) => updatePrefs({ compactCards: v }),
    expandedTitles: prefs.expandedTitles,
    setExpandedTitles: (v) => updatePrefs({ expandedTitles: v }),
    largeText: prefs.largeText,
    setLargeText: (v) => updatePrefs({ largeText: v }),
    thumbMode: prefs.thumbMode,
    setThumbMode: (v) => updatePrefs({ thumbMode: v }),
    highContrastBorders: prefs.highContrastBorders,
    setHighContrastBorders: (v) => updatePrefs({ highContrastBorders: v }),
    resetVisualDefaults,
    activeToast,
    showNotice,
    dismissToast: () => setActiveToast(null),
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme deve ser utilizado dentro de ThemeProvider');
  }
  return ctx;
}
