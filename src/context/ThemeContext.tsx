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
  | 'carmesim';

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
    name: 'Ouro Cinema',
    subtitle: 'Preto & Ouro Troféu · Padrão CAMP JP',
    badge: 'Padrão Oficial',
    mode: 'dark',
    swatches: ['#070709', '#14141a', '#facc15'],
    featureTitle: 'Identidade Oficial',
    featureDescription:
      'Combina fundo preto profundo, dourado metálico do troféu oficial e painéis de estúdio com ótimo contraste no celular.',
  },
  {
    id: 'pb',
    name: 'Película 35mm P&B',
    subtitle: 'Preto e Branco · Contraste Puro',
    badge: 'Monocromático',
    mode: 'dark',
    swatches: ['#030303', '#161616', '#f4f4f5'],
    featureTitle: 'Película 35mm & Obturador',
    featureDescription:
      'Converte fotos e vitrines em preto e branco de cinema com clique de obturador de câmera.',
  },
  {
    id: 'claro',
    name: 'Papel Editorial',
    subtitle: 'Claro · Leitura Diurna Nítida',
    badge: 'Modo Claro',
    mode: 'light',
    swatches: ['#f7f5f0', '#ffffff', '#b45309'],
    featureTitle: 'Fundo Claro de Alto Contraste',
    featureDescription:
      'Adapta cabeçalho, menus, cards, chat e janelas para leitura confortável sob luz forte no celular ou PC.',
  },
  {
    id: 'escuro',
    name: 'Noite Platina',
    subtitle: 'Azul Grafite · Ilha de Edição',
    badge: 'Modo Escuro',
    mode: 'dark',
    swatches: ['#060b14', '#101827', '#cbd5e1'],
    featureTitle: 'Foco Total nos Vídeos',
    featureDescription:
      'Visual frio azul-grafite inspirado em softwares de edição, suave para os olhos à noite.',
  },
  {
    id: 'esmeralda',
    name: 'Ciano Estúdio',
    subtitle: 'Azul Noturno & Ciano Elétrico',
    badge: 'Novo',
    mode: 'dark',
    swatches: ['#040b10', '#0c1c26', '#22d3ee'],
    featureTitle: 'Clima Broadcast Moderno',
    featureDescription:
      'Substitui o verde antigo por azul meia-noite com destaques ciano super nítidos em telas pequenas.',
  },
  {
    id: 'carmesim',
    name: 'Noite Rubi',
    subtitle: 'Roxo Escuro & Rosa Final',
    badge: 'Clímax Final',
    mode: 'dark',
    swatches: ['#0a060f', '#170f22', '#fb7185'],
    featureTitle: 'Tensão de Grande Final',
    featureDescription:
      'Combina ameixa profundo e rubi luminoso para destacar confrontos eliminatórios e placas VS.',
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
  }, [
    theme,
    themeMeta.mode,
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
