import {
  ArrowLeft,
  Check,
  Contrast,
  Eye,
  Film,
  LayoutGrid,
  Palette,
  RotateCcw,
  Smartphone,
  Type,
  Volume2,
  VolumeX,
  Zap,
  ZoomIn,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useRouter } from '../context/RouterContext';
import {
  SITE_THEMES,
  playStudioTone,
  useTheme,
} from '../context/ThemeContext';

export function SettingsPage() {
  const { navigate } = useRouter();
  const {
    theme,
    themeMeta,
    setTheme,
    soundEnabled,
    setSoundEnabled,
    reducedEffects,
    setReducedEffects,
    studioRecHud,
    setStudioRecHud,
    compactCards,
    setCompactCards,
    expandedTitles,
    setExpandedTitles,
    largeText,
    setLargeText,
    thumbMode,
    setThumbMode,
    highContrastBorders,
    setHighContrastBorders,
    resetVisualDefaults,
    showNotice,
  } = useTheme();

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-16 space-y-10"
    >
      {/* Header */}
      <header className="studio-panel-accent rounded-sm p-6 sm:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-2.5 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular text-amber-400">
            <Palette className="w-3.5 h-3.5 shrink-0" />
            <span>CONFIGURAÇÕES DE APARÊNCIA</span>
            <span aria-hidden="true" className="text-zinc-500">
              ·
            </span>
            <span className="text-zinc-300">{themeMeta.name}</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white text-balance">
            Personalização Visual & Modos de Leitura
          </h1>
          <p className="text-sm text-zinc-300 leading-relaxed">
            Escolha a paleta e o comportamento da interface no seu navegador. Cada tema ajusta as
            cores e ativa uma característica exclusiva na navegação do CAMP JP.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-zinc-700 bg-[#0b0b0e] hover:border-zinc-500 text-zinc-200 rounded-sm transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Voltar para Início</span>
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('campjp:open-arcade'))}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-amber-400/60 bg-amber-400/10 hover:bg-amber-400/20 text-amber-300 rounded-sm transition-colors"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Arcade · Beat-Sync Pro</span>
          </button>
          <button
            type="button"
            onClick={() => {
              resetVisualDefaults();
              showNotice('Tema e preferências restaurados para Ouro Imperial.');
            }}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar Ouro Padrão</span>
          </button>
        </div>
      </header>

      {/* 6 Themes Grid */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              Temas Oficiais ({SITE_THEMES.length})
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Alterações aplicadas instantaneamente e salvas neste dispositivo.
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-amber-400">
            Ativo: {themeMeta.name}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {SITE_THEMES.map((item) => {
            const active = theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTheme(item.id)}
                aria-pressed={active}
                className={`text-left rounded-sm p-5 border transition-all flex flex-col justify-between gap-4 min-h-[210px] ${
                  active
                    ? 'studio-panel-accent ring-1 ring-amber-400/50'
                    : 'studio-panel hover:border-amber-400/50'
                }`}
              >
                <div className="space-y-3 w-full">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-1.5" data-preserve-dark="true">
                      {item.swatches.map((hex, i) => (
                        <span
                          key={hex + i}
                          style={{ backgroundColor: hex }}
                          className="w-5 h-5 rounded-sm border border-zinc-500/50 shrink-0"
                        />
                      ))}
                    </div>

                    {active ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular font-bold text-amber-400">
                        <Check className="w-3.5 h-3.5" />
                        <span>ATIVO</span>
                      </span>
                    ) : (
                      <span className="text-[11px] font-mono-tabular text-zinc-400">
                        {item.badge}
                      </span>
                    )}
                  </div>

                  <div>
                    <h3 className="font-display text-lg font-bold text-white leading-snug">
                      {item.name}
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">{item.subtitle}</p>
                  </div>
                </div>

                <div className="w-full pt-3 border-t border-zinc-800/70 space-y-1">
                  <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-amber-400">
                    Característica Exclusiva
                  </p>
                  <p className="text-xs font-semibold text-zinc-100">{item.featureTitle}</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    {item.featureDescription}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Preferences + Interactive Theme Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 studio-panel rounded-sm p-6 space-y-4">
          <div className="border-b border-zinc-800/80 pb-3">
            <h2 className="font-display text-lg font-bold text-white">
              Preferências de Exibição & Interface
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Personalize áudio, leitura de títulos, densidade dos blocos e efeitos visuais.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) playStudioTone('theme', true);
              }}
              aria-pressed={soundEnabled}
              className={`p-4 rounded-sm border flex items-start justify-between gap-3 text-left transition-colors ${
                soundEnabled
                  ? 'border-amber-400/55 bg-amber-400/10'
                  : 'border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/40'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                {soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <VolumeX className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <p className="font-semibold text-white">Retorno Sonoro</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Cliques suaves ao alternar paletas ou interagir na cabine.
                  </p>
                </div>
              </div>
              <span className="font-mono-tabular font-bold text-amber-400 shrink-0">
                {soundEnabled ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setExpandedTitles(!expandedTitles)}
              aria-pressed={expandedTitles || theme === 'claro'}
              className={`p-4 rounded-sm border flex items-start justify-between gap-3 text-left transition-colors ${
                expandedTitles || theme === 'claro'
                  ? 'border-amber-400/55 bg-amber-400/10'
                  : 'border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/40'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Type className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-white">Títulos Completos</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Mostra títulos longos das edições inteiros sem reticências.
                  </p>
                </div>
              </div>
              <span className="font-mono-tabular font-bold text-amber-400 shrink-0">
                {expandedTitles || theme === 'claro' ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setCompactCards(!compactCards)}
              aria-pressed={compactCards}
              className={`p-4 rounded-sm border flex items-start justify-between gap-3 text-left transition-colors ${
                compactCards
                  ? 'border-amber-400/55 bg-amber-400/10'
                  : 'border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/40'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <LayoutGrid className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-white">Cards Compactos</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Visual mais direto nos blocos de acompanhamento de votação.
                  </p>
                </div>
              </div>
              <span className="font-mono-tabular font-bold text-amber-400 shrink-0">
                {compactCards ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setStudioRecHud(!studioRecHud)}
              aria-pressed={studioRecHud || theme === 'esmeralda'}
              className={`p-4 rounded-sm border flex items-start justify-between gap-3 text-left transition-colors ${
                studioRecHud || theme === 'esmeralda'
                  ? 'border-amber-400/55 bg-amber-400/10'
                  : 'border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/40'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Film className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-white">Selo Câmera 24FPS</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Fixa o marcador discreto de Safe Frame no canto inferior.
                  </p>
                </div>
              </div>
              <span className="font-mono-tabular font-bold text-amber-400 shrink-0">
                {studioRecHud || theme === 'esmeralda' ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setLargeText(!largeText)}
              aria-pressed={largeText}
              className={`min-h-[68px] p-4 rounded-sm border flex items-start justify-between gap-3 text-left transition-colors touch-manipulation ${
                largeText
                  ? 'border-amber-400/55 bg-amber-400/10'
                  : 'border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/40'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <ZoomIn className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-white">Texto Ampliado</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Aumenta levemente a fonte base do site para leitura fácil no celular.
                  </p>
                </div>
              </div>
              <span className="font-mono-tabular font-bold text-amber-400 shrink-0">
                {largeText ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setThumbMode(!thumbMode)}
              aria-pressed={thumbMode}
              className={`min-h-[68px] p-4 rounded-sm border flex items-start justify-between gap-3 text-left transition-colors touch-manipulation ${
                thumbMode
                  ? 'border-amber-400/55 bg-amber-400/10'
                  : 'border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/40'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Smartphone className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-white">Botões Amplos Mobile</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Expande botões de voto e toque para uso confortável com uma mão.
                  </p>
                </div>
              </div>
              <span className="font-mono-tabular font-bold text-amber-400 shrink-0">
                {thumbMode ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setHighContrastBorders(!highContrastBorders)}
              aria-pressed={highContrastBorders}
              className={`min-h-[68px] p-4 rounded-sm border flex items-start justify-between gap-3 text-left transition-colors touch-manipulation ${
                highContrastBorders
                  ? 'border-amber-400/55 bg-amber-400/10'
                  : 'border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/40'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Contrast className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-white">Alto Contraste</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Reforça contornos dos cards e nitidez sob luz forte ou sol.
                  </p>
                </div>
              </div>
              <span className="font-mono-tabular font-bold text-amber-400 shrink-0">
                {highContrastBorders ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setReducedEffects(!reducedEffects)}
              aria-pressed={reducedEffects}
              className={`min-h-[68px] p-4 rounded-sm border flex items-start justify-between gap-3 text-left transition-colors touch-manipulation ${
                reducedEffects
                  ? 'border-amber-400/55 bg-amber-400/10'
                  : 'border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/40'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Eye className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-white">Modo Foco Estático</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Desativa iluminação radial de fundo para maior leveza visual.
                  </p>
                </div>
              </div>
              <span className="font-mono-tabular font-bold text-amber-400 shrink-0">
                {reducedEffects ? 'ATIVO' : 'PADRÃO'}
              </span>
            </button>
          </div>
        </section>

        {/* Live Interactive Theme Preview */}
        <section className="lg:col-span-5 studio-panel rounded-sm p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
            <div>
              <p className="text-[11px] font-mono-tabular text-amber-400 uppercase">
                Prévia em Tempo Real · {themeMeta.name}
              </p>
              <h2 className="font-display text-lg font-bold text-white">
                Contraste & Componentes
              </h2>
            </div>
            <span className="camp-vs-badge px-2.5 py-1 border border-amber-400/40 rounded-sm text-[11px] font-mono-tabular font-bold text-amber-400 transition-transform">
              VS
            </span>
          </div>

          <div className="border border-zinc-800/90 bg-[#0b0b0e] rounded-sm p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-display font-bold text-white">
                Confronto Exemplo · Oitavas
              </span>
              <span className="font-mono-tabular text-amber-400">68% / 32%</span>
            </div>
            <p className="text-xs text-zinc-300 line-clamp-1 leading-relaxed">
              Edição cinematográfica em 24FPS com transição sincronizada, color grading e sound
              design oficial.
            </p>
            <div className="h-2 w-full bg-zinc-900 rounded-sm overflow-hidden flex">
              <div className="h-full w-[68%] bg-amber-400 transition-all" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-zinc-400">{themeMeta.featureTitle}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/grupos')}
                  className="px-3 py-1.5 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm transition-colors"
                >
                  Ir p/ Grupos
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playStudioTone(theme === 'pb' ? 'shutter' : 'click', soundEnabled);
                    showNotice(`Prévia testada no tema ${themeMeta.name}.`);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors"
                >
                  Testar Botão
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </motion.div>
  );
}
