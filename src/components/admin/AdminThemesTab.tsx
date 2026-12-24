import {
  Check,
  Eye,
  EyeOff,
  Palette,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { SITE_THEMES, useTheme } from '../../context/ThemeContext';
import { adminAction, askAdminAiAssistantStream } from '../../services/adminApiClient';
import type {
  AtmosphereMotion,
  AtmosphereShape,
  ChampionshipConfig,
  CustomSiteTheme,
  CustomThemeAtmosphere,
} from '../../types/championship';
import { AtmosphereCanvas } from '../AtmosphereCanvas';
import { KromaMark } from './KromaMark';
import type { AdminActionRunner } from './adminUtils';

interface AdminThemesTabProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  busyAction: string | null;
  runAction: AdminActionRunner;
}

interface ThemeFormState {
  name: string;
  subtitle: string;
  badge: string;
  mode: 'dark' | 'light';
  bg: string;
  surface: string;
  surfaceAlt: string;
  accent: string;
  text: string;
  atmosphere: CustomThemeAtmosphere;
}

const DEFAULT_ATMOSPHERE: CustomThemeAtmosphere = {
  enabled: false,
  label: 'Brilhos suaves',
  shape: 'orb',
  glyphs: ['✦', '★'],
  colors: ['#f59e0b', '#fef3c7'],
  motion: 'fall',
  density: 'balanced',
  speed: 1,
  size: 1,
  sway: 0.65,
  wind: 0,
  opacity: 0.72,
  glow: true,
  twinkle: true,
  spin: false,
  interactiveBurst: false,
  burstLabel: 'Soltar efeito',
};

const DEFAULT_EDITOR_THEME: ThemeFormState = {
  name: '',
  subtitle: '',
  badge: 'Custom',
  mode: 'dark',
  bg: '#08090e',
  surface: '#12141f',
  surfaceAlt: '#191c2b',
  accent: '#f59e0b',
  text: '#f4f4f6',
  atmosphere: DEFAULT_ATMOSPHERE,
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return [20, 20, 26];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function isLightColor(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 > 155;
}

function buildCompleteCustomTheme(form: ThemeFormState, id: string, createdByAi = false): CustomSiteTheme {
  const [ar, ag, ab] = hexToRgb(form.accent);
  const [tr, tg, tb] = hexToRgb(form.text);
  const isLight = form.mode === 'light';
  const cleanColors = form.atmosphere.colors.filter((c) => /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c));
  const cleanGlyphs = (form.atmosphere.glyphs || [])
    .map((g) => g.trim())
    .filter(Boolean)
    .slice(0, 8);
  return {
    id,
    name: form.name.trim().slice(0, 36),
    subtitle: (form.subtitle.trim() || 'Paleta exclusiva do CAMP JP').slice(0, 64),
    badge: (form.badge.trim() || 'Custom').slice(0, 16),
    mode: form.mode,
    swatches: [form.bg, form.surface, form.accent],
    bg: form.bg,
    surface: form.surface,
    surfaceAlt: form.surfaceAlt || form.surface,
    text: form.text,
    textMuted: `rgba(${tr}, ${tg}, ${tb}, ${isLight ? '0.68' : '0.64'})`,
    accent: form.accent,
    accentHover: form.accent,
    accentContrast: isLightColor(form.accent) ? '#09090b' : '#ffffff',
    border: `rgba(${tr}, ${tg}, ${tb}, ${isLight ? '0.15' : '0.13'})`,
    borderStrong: `rgba(${ar}, ${ag}, ${ab}, 0.55)`,
    atmosphere: form.atmosphere.enabled
      ? {
          ...form.atmosphere,
          label: (form.atmosphere.label.trim() || 'Efeito especial').slice(0, 40),
          colors: cleanColors.length > 0 ? cleanColors.slice(0, 4) : [form.accent, form.text],
          glyphs: form.atmosphere.shape === 'glyph' ? (cleanGlyphs.length > 0 ? cleanGlyphs : ['✦']) : undefined,
          burstLabel: (form.atmosphere.burstLabel || `Soltar ${form.atmosphere.label || 'efeito'}`).slice(0, 28),
        }
      : undefined,
    createdAtIso: new Date().toISOString(),
    createdByAi,
  };
}

function slugifyId(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return `custom_${base || 'tema'}_${Date.now().toString(36).slice(-4)}`;
}

export function AdminThemesTab({
  configDraft,
  setConfigDraft,
  busyAction,
  runAction,
}: AdminThemesTabProps) {
  const { theme: activeThemeId, setTheme, syncDynamicThemes } = useTheme();
  const customThemes = configDraft.customThemes || [];
  const disabledIds = configDraft.disabledThemeIds || [];

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(DEFAULT_EDITOR_THEME);

  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const saveThemeState = async (
    nextCustom: CustomSiteTheme[],
    nextDisabled: string[],
    successMsg: string,
  ) => {
    return runAction(
      'save-themes',
      async () => {
        await adminAction('save-config', {
          config: { customThemes: nextCustom, disabledThemeIds: nextDisabled },
        });
        setConfigDraft((prev) => ({
          ...prev,
          customThemes: nextCustom,
          disabledThemeIds: nextDisabled,
          updatedAt: new Date().toISOString(),
        }));
        syncDynamicThemes(nextCustom, nextDisabled);
      },
      successMsg,
    );
  };

  const [glyphInput, setGlyphInput] = useState('✦ ★');

  const handleGenerateWithKroma = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = aiPrompt.trim();
    if (!clean || aiBusy) return;
    setAiBusy(true);
    setAiError(null);
    try {
      const res = await askAdminAiAssistantStream(
        `/tema Crie um tema visual customizado com paleta de alto contraste e atmosfera animada de partículas exatamente como pedido: "${clean}".`,
        { mode: 'fast' },
      );
      if (res.suggestedTheme) {
        const nextAtmos: CustomThemeAtmosphere = res.suggestedTheme.atmosphere
          ? {
              ...DEFAULT_ATMOSPHERE,
              ...res.suggestedTheme.atmosphere,
              colors: res.suggestedTheme.atmosphere.colors?.length
                ? res.suggestedTheme.atmosphere.colors
                : [res.suggestedTheme.accent, res.suggestedTheme.text],
            }
          : {
              ...DEFAULT_ATMOSPHERE,
              colors: [res.suggestedTheme.accent, res.suggestedTheme.text],
            };
        setEditingId(null);
        setForm({
          name: res.suggestedTheme.name,
          subtitle: res.suggestedTheme.subtitle,
          badge: res.suggestedTheme.badge || 'IA',
          mode: res.suggestedTheme.mode,
          bg: res.suggestedTheme.bg,
          surface: res.suggestedTheme.surface,
          surfaceAlt: res.suggestedTheme.surfaceAlt || res.suggestedTheme.surface,
          accent: res.suggestedTheme.accent,
          text: res.suggestedTheme.text,
          atmosphere: nextAtmos,
        });
        setGlyphInput((nextAtmos.glyphs || ['✦']).join(' '));
        setAiPrompt('');
      } else {
        setAiError('A Kroma não retornou uma paleta completa desta vez. Descreva cores, clima ou partículas.');
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Falha ao gerar tema com a Kroma.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) return;

    const newItem = buildCompleteCustomTheme(form, editingId || slugifyId(name));

    const nextCustom = editingId
      ? customThemes.map((t) => (t.id === editingId ? newItem : t))
      : [newItem, ...customThemes].slice(0, 24);

    const ok = await saveThemeState(
      nextCustom,
      disabledIds,
      editingId ? `Tema "${newItem.name}" atualizado!` : `Tema "${newItem.name}" criado e liberado no site!`,
    );
    if (ok) {
      setTheme(newItem.id);
      setEditingId(null);
      setForm(DEFAULT_EDITOR_THEME);
    }
  };

  const handleDeleteCustom = async (ct: CustomSiteTheme) => {
    const nextCustom = customThemes.filter((t) => t.id !== ct.id);
    const nextDisabled = disabledIds.filter((id) => id !== ct.id);
    const ok = await saveThemeState(
      nextCustom,
      nextDisabled,
      `Tema "${ct.name}" excluído do site.`,
    );
    if (ok && activeThemeId === ct.id) {
      setTheme('dourado');
    }
  };

  const handleToggleBuiltIn = async (themeId: string, themeName: string) => {
    const isHidden = disabledIds.includes(themeId);
    const enabledBuiltInsCount = SITE_THEMES.filter((t) => !disabledIds.includes(t.id)).length;
    const totalEnabled = enabledBuiltInsCount + customThemes.filter((c) => !disabledIds.includes(c.id)).length;

    if (!isHidden && totalEnabled <= 1) {
      return; // Always keep at least 1 active theme
    }

    const nextDisabled = isHidden
      ? disabledIds.filter((id) => id !== themeId)
      : [...disabledIds, themeId];

    const ok = await saveThemeState(
      customThemes,
      nextDisabled,
      isHidden ? `Tema "${themeName}" restaurado no site!` : `Tema "${themeName}" ocultado para os visitantes.`,
    );
    if (ok && !isHidden && activeThemeId === themeId) {
      const nextActive = SITE_THEMES.find((t) => !nextDisabled.includes(t.id))?.id || customThemes[0]?.id || 'dourado';
      setTheme(nextActive);
    }
  };

  const startEditCustom = (ct: CustomSiteTheme) => {
    const nextAtmos: CustomThemeAtmosphere = ct.atmosphere
      ? {
          ...DEFAULT_ATMOSPHERE,
          ...ct.atmosphere,
          colors: ct.atmosphere.colors?.length ? ct.atmosphere.colors : [ct.accent, ct.text],
        }
      : { ...DEFAULT_ATMOSPHERE, colors: [ct.accent, ct.text] };
    setEditingId(ct.id);
    setForm({
      name: ct.name,
      subtitle: ct.subtitle,
      badge: ct.badge,
      mode: ct.mode,
      bg: ct.bg,
      surface: ct.surface,
      surfaceAlt: ct.surfaceAlt || ct.surface,
      accent: ct.accent,
      text: ct.text,
      atmosphere: nextAtmos,
    });
    setGlyphInput((nextAtmos.glyphs || ['✦']).join(' '));
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl border border-amber-400/30 bg-amber-400/10 flex items-center justify-center shrink-0">
              <Palette className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h2 className="font-display text-xl font-extrabold text-white">Estúdio de Temas</h2>
              <p className="text-xs text-zinc-400">
                Crie temas exclusivos (manualmente ou com a Kroma), aplique ao vivo ou oculte temas antigos.
              </p>
            </div>
          </div>
          <span className="font-mono-tabular text-xs text-zinc-400">
            {customThemes.length} custom · {SITE_THEMES.length - disabledIds.filter((id) => SITE_THEMES.some((t) => t.id === id)).length}/{SITE_THEMES.length} nativos ativos
          </span>
        </div>

        {/* Create with Kroma AI bar */}
        <form
          onSubmit={(e) => void handleGenerateWithKroma(e)}
          className="rounded-xl border border-amber-400/30 bg-[#100f16] p-3.5 flex flex-col sm:flex-row gap-2.5"
        >
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <KromaMark size={22} spinning={aiBusy} />
            <input
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="Peça qualquer tema e efeito: ex. 'sakura com pétalas rosas caindo', 'chuva neon roxa', 'halloween com 🎃🦇'..."
              className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none py-2"
            />
          </div>
          <button
            type="submit"
            disabled={!aiPrompt.trim() || aiBusy}
            className="min-h-[40px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{aiBusy ? 'Criando paleta…' : 'Gerar com a Kroma'}</span>
          </button>
        </form>
        {aiError && <p className="text-xs text-red-300">{aiError}</p>}
      </motion.section>

      {/* Creator / Live Preview Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <form
          onSubmit={(e) => void handleSaveEditor(e)}
          className="xl:col-span-7 rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white">
              {editingId ? 'Editar tema customizado' : 'Criar novo tema'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm(DEFAULT_EDITOR_THEME);
                }}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Cancelar edição
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs text-zinc-400">
              <span>Nome do tema</span>
              <input
                type="text"
                required
                maxLength={36}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Ex.: Néon de Madrugada"
                className="w-full min-h-[40px] rounded-xl border border-zinc-700/80 bg-[#12121a] px-3 text-white placeholder:text-zinc-600 focus:outline-none focus:border-amber-400"
              />
            </label>
            <label className="space-y-1 text-xs text-zinc-400">
              <span>Subtítulo curto</span>
              <input
                type="text"
                maxLength={64}
                value={form.subtitle}
                onChange={(e) => setForm((f) => ({ ...f, subtitle: e.target.value }))}
                placeholder="Ex.: Azul elétrico e alto contraste"
                className="w-full min-h-[40px] rounded-xl border border-zinc-700/80 bg-[#12121a] px-3 text-white placeholder:text-zinc-600 focus:outline-none focus:border-amber-400"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {(
              [
                ['bg', 'Fundo'],
                ['surface', 'Cartões'],
                ['accent', 'Destaque'],
                ['text', 'Texto'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="space-y-1.5 text-xs text-zinc-400">
                <span>{label}</span>
                <div className="flex items-center gap-2 rounded-xl border border-zinc-700/80 bg-[#12121a] px-2.5 py-1.5">
                  <input
                    type="color"
                    value={form[key]}
                    onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                  />
                  <span className="font-mono-tabular text-[11px] text-zinc-200 uppercase">
                    {form[key]}
                  </span>
                </div>
              </label>
            ))}
          </div>

          {/* Atmosphere / Freeform Particle Engine Controls */}
          <div className="rounded-xl border border-zinc-800 bg-[#0f1018] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-white">Atmosfera e partículas animadas</p>
                <p className="text-[11px] text-zinc-400">
                  Adicione efeitos tipo neve, pétalas, chuva, vagalumes ou qualquer emoji/símbolo.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.atmosphere.enabled}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      atmosphere: { ...f.atmosphere, enabled: e.target.checked },
                    }))
                  }
                  className="accent-amber-400 w-4 h-4"
                />
                <span>Ativar efeito</span>
              </label>
            </div>

            {form.atmosphere.enabled && (
              <div className="space-y-3 pt-1 border-t border-zinc-800/80">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="space-y-1 text-[11px] text-zinc-400">
                    <span>Nome do efeito</span>
                    <input
                      type="text"
                      maxLength={40}
                      value={form.atmosphere.label}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          atmosphere: { ...f.atmosphere, label: e.target.value },
                        }))
                      }
                      placeholder="Ex.: Pétalas de Sakura"
                      className="w-full min-h-[36px] rounded-lg border border-zinc-700/80 bg-[#141622] px-2.5 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-zinc-400">
                    <span>Elemento / Formato</span>
                    <select
                      value={form.atmosphere.shape}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          atmosphere: {
                            ...f.atmosphere,
                            shape: e.target.value as AtmosphereShape,
                          },
                        }))
                      }
                      className="w-full min-h-[36px] rounded-lg border border-zinc-700/80 bg-[#141622] px-2 text-xs text-white focus:outline-none focus:border-amber-400"
                    >
                      <option value="orb">Esferas / Neve / Bokeh</option>
                      <option value="petal">Pétalas / Folhas</option>
                      <option value="spark">Faíscas / Estrelas</option>
                      <option value="diamond">Cristais / Losangos</option>
                      <option value="ring">Bolhas / Anéis</option>
                      <option value="heart">Corações</option>
                      <option value="glyph">Emojis ou Símbolos livres</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-[11px] text-zinc-400">
                    <span>Movimento</span>
                    <select
                      value={form.atmosphere.motion}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          atmosphere: {
                            ...f.atmosphere,
                            motion: e.target.value as AtmosphereMotion,
                          },
                        }))
                      }
                      className="w-full min-h-[36px] rounded-lg border border-zinc-700/80 bg-[#141622] px-2 text-xs text-white focus:outline-none focus:border-amber-400"
                    >
                      <option value="fall">Cair suave (tipo neve)</option>
                      <option value="rise">Subir (brasas/bolhas)</option>
                      <option value="diagonal">Diagonal (chuva/vento)</option>
                      <option value="drift">Flutuar de lado</option>
                      <option value="orbit">Orbitar devagar</option>
                      <option value="pulse">Pulsar no lugar</option>
                    </select>
                  </label>
                </div>

                {form.atmosphere.shape === 'glyph' && (
                  <label className="block space-y-1 text-[11px] text-zinc-400">
                    <span>Emojis ou símbolos (separados por espaço — ex: 🎃 🦇 🕸️ ou 0 1)</span>
                    <input
                      type="text"
                      value={glyphInput}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setGlyphInput(raw);
                        const tokens = raw
                          .split(/[\s,]+/)
                          .map((t) => t.trim())
                          .filter(Boolean)
                          .slice(0, 8);
                        setForm((f) => ({
                          ...f,
                          atmosphere: { ...f.atmosphere, glyphs: tokens.length ? tokens : ['✦'] },
                        }));
                      }}
                      placeholder="🌸 ✨ 🦋"
                      className="w-full min-h-[36px] rounded-lg border border-zinc-700/80 bg-[#141622] px-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                    />
                  </label>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <label className="space-y-1 text-[11px] text-zinc-400">
                    <span>Densidade</span>
                    <select
                      value={form.atmosphere.density}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          atmosphere: {
                            ...f.atmosphere,
                            density: e.target.value as CustomThemeAtmosphere['density'],
                          },
                        }))
                      }
                      className="w-full min-h-[34px] rounded-lg border border-zinc-700/80 bg-[#141622] px-2 text-xs text-white"
                    >
                      <option value="subtle">Sutil</option>
                      <option value="balanced">Equilibrada</option>
                      <option value="rich">Intensa</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-[11px] text-zinc-400">
                    <span>Velocidade ({(form.atmosphere.speed ?? 1).toFixed(1)}×)</span>
                    <input
                      type="range"
                      min="0.35"
                      max="2.2"
                      step="0.05"
                      value={form.atmosphere.speed ?? 1}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          atmosphere: { ...f.atmosphere, speed: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-amber-400"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-zinc-400">
                    <span>Vento ({(form.atmosphere.wind ?? 0).toFixed(1)})</span>
                    <input
                      type="range"
                      min="-1.2"
                      max="1.2"
                      step="0.1"
                      value={form.atmosphere.wind ?? 0}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          atmosphere: { ...f.atmosphere, wind: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-amber-400"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-zinc-400">
                    <span>Cor principal</span>
                    <input
                      type="color"
                      value={form.atmosphere.colors[0] || form.accent}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          atmosphere: {
                            ...f.atmosphere,
                            colors: [e.target.value, ...(f.atmosphere.colors.slice(1) || [])],
                          },
                        }))
                      }
                      className="w-full h-[34px] rounded border border-zinc-700 bg-transparent cursor-pointer"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[11px] text-zinc-300">
                  {(
                    [
                      ['glow', 'Brilho'],
                      ['twinkle', 'Piscar'],
                      ['spin', 'Girar'],
                      ['interactiveBurst', 'Botão interativo'],
                    ] as const
                  ).map(([field, label]) => (
                    <label key={field} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(form.atmosphere[field])}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            atmosphere: { ...f.atmosphere, [field]: e.target.checked },
                          }))
                        }
                        className="accent-amber-400"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                  {form.atmosphere.interactiveBurst && (
                    <input
                      type="text"
                      maxLength={28}
                      value={form.atmosphere.burstLabel || ''}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          atmosphere: { ...f.atmosphere, burstLabel: e.target.value },
                        }))
                      }
                      placeholder="Texto do botão"
                      className="min-h-[30px] w-36 rounded-md border border-zinc-700 bg-[#141622] px-2 text-[11px] text-white"
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-xl border border-zinc-700/80 bg-[#12121a] p-1 text-xs">
              {(['dark', 'light'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, mode: m }))}
                  className={`min-h-[32px] px-3 rounded-lg font-semibold transition-colors ${
                    form.mode === m ? 'bg-amber-400 text-zinc-950' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {m === 'dark' ? 'Escuro' : 'Claro'}
                </button>
              ))}
            </div>
            <input
              type="text"
              maxLength={16}
              value={form.badge}
              onChange={(e) => setForm((f) => ({ ...f, badge: e.target.value }))}
              placeholder="Selo (ex: Live)"
              className="w-32 min-h-[40px] rounded-xl border border-zinc-700/80 bg-[#12121a] px-3 text-xs text-white focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={!form.name.trim() || Boolean(busyAction)}
              className="ml-auto min-h-[42px] px-5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{editingId ? 'Salvar alterações' : 'Salvar e publicar tema'}</span>
            </button>
          </div>
        </form>

        {/* Live Theme Preview Card with Real Particle Canvas */}
        <section className="xl:col-span-5 rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white">Prévia ao vivo</h3>
            {form.atmosphere.enabled && (
              <span className="font-mono-tabular text-[10px] text-amber-300">
                {form.atmosphere.label}
              </span>
            )}
          </div>
          <div
            data-preserve-dark="true"
            style={{ backgroundColor: form.bg, borderColor: `${form.accent}60` }}
            className="relative overflow-hidden flex-1 min-h-[240px] rounded-xl border p-4 flex flex-col justify-between gap-4"
          >
            {form.atmosphere.enabled && (
              <AtmosphereCanvas atmosphere={form.atmosphere} embedded />
            )}

            <div className="relative z-10 flex items-center justify-between gap-2">
              <span
                style={{ color: form.accent }}
                className="font-mono-tabular text-[11px] font-bold uppercase tracking-wider"
              >
                {form.badge || 'Custom'}
              </span>
              <span
                style={{ backgroundColor: form.accent, color: form.mode === 'light' ? '#fff' : '#09090b' }}
                className="px-2.5 py-1 rounded-md text-[10px] font-bold"
              >
                Votar agora
              </span>
            </div>

            <div
              style={{ backgroundColor: form.surface, borderColor: `${form.text}20` }}
              className="relative z-10 rounded-xl border p-3.5 space-y-1.5 backdrop-blur-[1px]"
            >
              <p style={{ color: form.text }} className="font-display text-base font-extrabold">
                {form.name.trim() || 'Nome do seu tema'}
              </p>
              <p style={{ color: form.text, opacity: 0.72 }} className="text-xs">
                {form.subtitle.trim() || 'Assim ficam os cartões, títulos, partículas e botões no site.'}
              </p>
              <div className="flex items-center gap-1.5 pt-2">
                {[form.bg, form.surface, form.accent, form.text].map((hex, idx) => (
                  <span
                    key={idx}
                    style={{ backgroundColor: hex }}
                    className="w-6 h-3 rounded-sm border border-white/20"
                  />
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Custom Themes List */}
      <section className="rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 space-y-4">
        <h3 className="font-display text-sm font-bold text-white">
          Seus temas criados ({customThemes.length})
        </h3>
        {customThemes.length === 0 ? (
          <p className="text-xs text-zinc-500 py-6 text-center">
            Nenhum tema customizado ainda. Crie acima ou peça para a Kroma montar uma paleta!
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {customThemes.map((ct) => {
              const isActive = activeThemeId === ct.id;
              return (
                <article
                  key={ct.id}
                  className={`rounded-xl border p-4 space-y-3 bg-[#0e0e15] ${
                    isActive ? 'border-amber-400/70' : 'border-zinc-800/80'
                  }`}
                >
                  <div
                    data-preserve-dark="true"
                    style={{ backgroundColor: ct.bg, borderColor: `${ct.accent}55` }}
                    className="relative overflow-hidden h-20 rounded-lg border p-2.5 flex items-end justify-between"
                  >
                    {ct.atmosphere?.enabled && (
                      <AtmosphereCanvas atmosphere={ct.atmosphere} embedded />
                    )}
                    <span style={{ color: ct.text }} className="relative z-10 font-display text-xs font-bold truncate">
                      {ct.name}
                    </span>
                    <span
                      style={{ backgroundColor: ct.accent }}
                      className="relative z-10 w-4 h-4 rounded-sm shrink-0"
                    />
                  </div>
                  <p className="text-[11px] text-zinc-400 truncate">
                    {ct.subtitle}
                    {ct.atmosphere?.enabled ? ` · ${ct.atmosphere.label}` : ''}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTheme(ct.id)}
                      className={`flex-1 min-h-[34px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                        isActive
                          ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                          : 'bg-zinc-800 hover:bg-zinc-700 text-white'
                      }`}
                    >
                      {isActive && <Check className="w-3.5 h-3.5" />}
                      <span>{isActive ? 'Ativo' : 'Aplicar'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditCustom(ct)}
                      aria-label={`Editar ${ct.name}`}
                      className="w-[34px] h-[34px] rounded-lg border border-zinc-700 hover:border-amber-400/50 text-zinc-300 hover:text-white inline-flex items-center justify-center"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleDeleteCustom(ct)}
                      aria-label={`Excluir ${ct.name}`}
                      className="w-[34px] h-[34px] rounded-lg border border-zinc-700 hover:border-red-500/50 text-zinc-400 hover:text-red-300 inline-flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Built-in Themes Control */}
      <section className="rounded-2xl border border-zinc-800/90 bg-[#0b0b10] p-5 space-y-4">
        <div className="space-y-0.5">
          <h3 className="font-display text-sm font-bold text-white">Temas nativos do site</h3>
          <p className="text-xs text-zinc-400">
            Você pode ocultar temas nativos para não aparecerem aos visitantes (mantendo sempre pelo menos 1 tema visível).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {SITE_THEMES.map((item) => {
            const isHidden = disabledIds.includes(item.id);
            const isActive = activeThemeId === item.id;
            return (
              <article
                key={item.id}
                className={`rounded-xl border p-4 space-y-3 transition-opacity ${
                  isHidden ? 'border-zinc-800/50 bg-[#09090d] opacity-60' : 'border-zinc-800/80 bg-[#0e0e15]'
                } ${isActive ? 'ring-1 ring-amber-400/60' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">
                      {item.name}
                      {item.isNew && (
                        <span className="ml-1.5 font-mono-tabular text-[10px] font-extrabold text-amber-400">
                          NOVO!
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">{item.subtitle}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.swatches.map((hex, idx) => (
                      <span
                        key={idx}
                        style={{ backgroundColor: hex }}
                        className="w-3.5 h-3.5 rounded-sm border border-white/15"
                      />
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isHidden}
                    onClick={() => setTheme(item.id)}
                    className="flex-1 min-h-[34px] rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-semibold text-white transition-colors"
                  >
                    {isActive ? 'Ativo agora' : 'Usar'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleToggleBuiltIn(item.id, item.name)}
                    className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      isHidden
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                        : 'border-zinc-700 text-zinc-300 hover:border-red-500/45 hover:text-red-200'
                    }`}
                  >
                    {isHidden ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Restaurar</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Ocultar</span>
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
