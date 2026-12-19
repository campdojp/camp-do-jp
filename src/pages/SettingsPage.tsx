import {
  ArrowLeft,
  Check,
  Contrast,
  Eye,
  Film,
  Gamepad2,
  LayoutGrid,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Type,
  Volume2,
  VolumeX,
  ZoomIn,
  type LucideIcon,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { useRouter } from '../context/RouterContext';
import { SITE_THEMES, playStudioTone, useTheme } from '../context/ThemeContext';

type SettingsSection = 'temas' | 'interface' | 'acessibilidade';

interface SwitchRowProps {
  icon: LucideIcon;
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
  activeLabel?: string;
  inactiveLabel?: string;
}

function StudioSwitchRow({
  icon: Icon,
  title,
  description,
  checked,
  onToggle,
  activeLabel = 'Ativo',
  inactiveLabel = 'Desligado',
}: SwitchRowProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="w-full min-h-[72px] px-4 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-white/[0.02] transition-colors touch-manipulation"
    >
      <div className="flex items-start gap-3 min-w-0">
        <span
          className={`w-9 h-9 rounded-sm border inline-flex items-center justify-center shrink-0 transition-colors ${
            checked
              ? 'border-amber-400/60 bg-amber-400/15 text-amber-400'
              : 'border-zinc-800 bg-[#0d0d11] text-zinc-400'
          }`}
        >
          <Icon className="w-4 h-4" />
        </span>
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-semibold text-white leading-snug">{title}</p>
          <p className="text-xs text-zinc-400 leading-relaxed">{description}</p>
        </div>
      </div>

      <div className="flex flex-col items-end gap-1 shrink-0">
        <span
          aria-hidden="true"
          className={`relative w-11 h-6 rounded-full border transition-colors ${
            checked
              ? 'bg-amber-400 border-amber-400'
              : 'bg-zinc-900 border-zinc-700'
          }`}
        >
          <span
            className={`absolute top-0.5 w-4.5 h-4.5 rounded-full transition-transform duration-150 ${
              checked
                ? 'left-0.5 translate-x-5 bg-zinc-950'
                : 'left-0.5 translate-x-0 bg-zinc-400'
            }`}
          />
        </span>
        <span
          className={`font-mono-tabular text-[10px] font-semibold ${
            checked ? 'text-amber-400' : 'text-zinc-500'
          }`}
        >
          {checked ? activeLabel : inactiveLabel}
        </span>
      </div>
    </button>
  );
}

export function SettingsPage() {
  const { navigate } = useRouter();
  const [section, setSection] = useState<SettingsSection>('temas');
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

  const activePrefsCount = [
    soundEnabled,
    reducedEffects,
    studioRecHud || theme === 'esmeralda',
    compactCards,
    expandedTitles || theme === 'claro',
    largeText,
    thumbMode,
    highContrastBorders,
  ].filter(Boolean).length;

  const SECTION_TABS: Array<{ id: SettingsSection; label: string; icon: LucideIcon }> = [
    { id: 'temas', label: 'Aparência & Temas', icon: Palette },
    { id: 'interface', label: 'Interface & Celular', icon: Smartphone },
    { id: 'acessibilidade', label: 'Áudio & Leitura', icon: SlidersHorizontal },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-16 space-y-8"
    >
      {/* Clean Studio Header */}
      <header className="border-b border-zinc-800/80 pb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-mono-tabular text-amber-400">
            Configurações · {themeMeta.name} · {activePrefsCount} ajuste
            {activePrefsCount === 1 ? '' : 's'} ativo{activePrefsCount === 1 ? '' : 's'}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white text-balance">
            Personalização do Estúdio
          </h1>
          <p className="text-sm text-zinc-300 leading-relaxed">
            Ajuste cores, tamanho de texto, botões para celular e áudio. Tudo é aplicado na hora e
            salvo automaticamente neste dispositivo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-zinc-700 bg-[#0b0b0e] hover:border-zinc-500 text-zinc-200 rounded-sm transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Início</span>
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('campjp:open-arcade'))}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-amber-400/60 bg-amber-400/10 hover:bg-amber-400/20 text-amber-300 rounded-sm transition-colors whitespace-nowrap"
          >
            <Gamepad2 className="w-3.5 h-3.5" />
            <span>Beat-Sync</span>
          </button>
          <button
            type="button"
            onClick={() => {
              resetVisualDefaults();
              showNotice('Tema e preferências restaurados para Ouro Imperial.');
            }}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar padrão</span>
          </button>
        </div>
      </header>

      {/* Section Navigation Bar */}
      <nav
        aria-label="Seções de configuração"
        className="flex items-center gap-1.5 p-1 border border-zinc-800 bg-[#08080a] rounded-sm overflow-x-auto no-scrollbar w-full sm:w-fit"
      >
        {SECTION_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 touch-manipulation ${
                active
                  ? 'bg-amber-400 text-zinc-950'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Split: Controls + Persistent Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {section === 'temas' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-white">
                  Escolha sua paleta ({SITE_THEMES.length})
                </h2>
                <span className="text-xs text-zinc-400">
                  Cada tema adapta cores e detalhes da interface
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {SITE_THEMES.map((item) => {
                  const active = theme === item.id;
                  const [bgHex, cardHex, accentHex] = item.swatches;
                  const isLightCard = item.mode === 'light';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTheme(item.id)}
                      aria-pressed={active}
                      className={`text-left rounded-sm p-4 border transition-all flex flex-col gap-3.5 touch-manipulation ${
                        active
                          ? 'studio-panel-accent ring-1 ring-amber-400/50'
                          : 'studio-panel hover:border-amber-400/50'
                      }`}
                    >
                      {/* Authentic Mini-UI Preview */}
                      <div
                        data-preserve-dark="true"
                        style={{ backgroundColor: bgHex, borderColor: `${accentHex}35` }}
                        className="w-full h-24 rounded-sm border p-3 flex flex-col justify-between overflow-hidden"
                      >
                        <div className="flex items-center justify-between">
                          <span
                            style={{ backgroundColor: accentHex }}
                            className="h-1.5 w-12 rounded-sm"
                          />
                          <div className="flex items-center gap-1">
                            <span
                              style={{ backgroundColor: cardHex }}
                              className="h-1.5 w-4 rounded-sm opacity-80"
                            />
                            <span
                              style={{ backgroundColor: accentHex }}
                              className="h-1.5 w-4 rounded-sm"
                            />
                          </div>
                        </div>
                        <div
                          style={{
                            backgroundColor: cardHex,
                            borderColor: isLightCard ? '#d6d3d1' : '#27272a',
                          }}
                          className="border rounded-sm p-2 flex items-center justify-between gap-2"
                        >
                          <div className="space-y-1 flex-1">
                            <div
                              style={{
                                backgroundColor: isLightCard ? '#1c1917' : '#f4f4f5',
                              }}
                              className="h-1.5 w-20 rounded-sm opacity-85"
                            />
                            <div
                              style={{
                                backgroundColor: isLightCard ? '#78716c' : '#71717a',
                              }}
                              className="h-1 w-14 rounded-sm opacity-70"
                            />
                          </div>
                          <span
                            style={{ backgroundColor: accentHex }}
                            className="h-5 w-10 rounded-sm shrink-0"
                          />
                        </div>
                      </div>

                      {/* Theme Copy */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-base font-bold text-white leading-snug">
                            {item.name}
                          </h3>
                          {active ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular font-bold text-amber-400 shrink-0">
                              <Check className="w-3.5 h-3.5" />
                              <span>Ativo</span>
                            </span>
                          ) : (
                            <span className="text-[11px] font-mono-tabular text-zinc-500 shrink-0">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-400">{item.subtitle}</p>
                        <p className="text-[11px] text-zinc-300 leading-relaxed pt-1 border-t border-zinc-800/70">
                          <span className="text-amber-400 font-semibold">{item.featureTitle}:</span>{' '}
                          {item.featureDescription}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {section === 'interface' && (
            <section className="studio-panel rounded-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-zinc-800/80 space-y-0.5">
                <h2 className="font-display text-lg font-bold text-white">
                  Layout &amp; Conforto no Celular
                </h2>
                <p className="text-xs text-zinc-400">
                  Adapte o tamanho dos botões, cards e títulos para votar com facilidade.
                </p>
              </div>
              <div className="divide-y divide-zinc-800/70">
                <StudioSwitchRow
                  icon={Smartphone}
                  title="Botões amplos no celular"
                  description="Aumenta a altura dos botões de voto e toque para uso confortável com uma mão."
                  checked={thumbMode}
                  onToggle={() => setThumbMode(!thumbMode)}
                />
                <StudioSwitchRow
                  icon={Type}
                  title="Títulos completos"
                  description="Exibe nomes longos de vídeos e edições sem cortar com reticências."
                  checked={expandedTitles || theme === 'claro'}
                  onToggle={() => setExpandedTitles(!expandedTitles)}
                  activeLabel={theme === 'claro' ? 'Tema' : 'Ativo'}
                />
                <StudioSwitchRow
                  icon={LayoutGrid}
                  title="Cards compactos"
                  description="Deixa os blocos de acompanhamento de votação mais enxutos na tela."
                  checked={compactCards}
                  onToggle={() => setCompactCards(!compactCards)}
                />
                <StudioSwitchRow
                  icon={Film}
                  title="Selo câmera 24FPS"
                  description="Mostra um marcador discreto de Safe Frame no canto inferior esquerdo."
                  checked={studioRecHud || theme === 'esmeralda'}
                  onToggle={() => setStudioRecHud(!studioRecHud)}
                  activeLabel={theme === 'esmeralda' ? 'Tema' : 'Ativo'}
                />
              </div>
            </section>
          )}

          {section === 'acessibilidade' && (
            <section className="studio-panel rounded-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-zinc-800/80 space-y-0.5">
                <h2 className="font-display text-lg font-bold text-white">
                  Áudio, Nitidez &amp; Leitura
                </h2>
                <p className="text-xs text-zinc-400">
                  Ajuste efeitos sonoros, tamanho de fonte e contraste visual.
                </p>
              </div>
              <div className="divide-y divide-zinc-800/70">
                <StudioSwitchRow
                  icon={soundEnabled ? Volume2 : VolumeX}
                  title="Retorno sonoro da cabine"
                  description="Toca cliques leves ao trocar temas e efeitos nos mini-jogos."
                  checked={soundEnabled}
                  onToggle={() => {
                    const next = !soundEnabled;
                    setSoundEnabled(next);
                    if (next) playStudioTone('theme', true);
                  }}
                />
                <StudioSwitchRow
                  icon={ZoomIn}
                  title="Texto ampliado"
                  description="Aumenta suavemente a fonte principal para leitura mais confortável."
                  checked={largeText}
                  onToggle={() => setLargeText(!largeText)}
                />
                <StudioSwitchRow
                  icon={Contrast}
                  title="Alto contraste nas bordas"
                  description="Reforça contornos dos painéis para melhor visibilidade sob luz forte."
                  checked={highContrastBorders}
                  onToggle={() => setHighContrastBorders(!highContrastBorders)}
                />
                <StudioSwitchRow
                  icon={Eye}
                  title="Modo foco estático"
                  description="Reduz luzes radiais de fundo para máxima leveza em aparelhos simples."
                  checked={reducedEffects}
                  onToggle={() => setReducedEffects(!reducedEffects)}
                  activeLabel="Foco"
                  inactiveLabel="Padrão"
                />
              </div>
            </section>
          )}
        </div>

        {/* Right Column: Live Preview & Quick Actions */}
        <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-24">
          <section className="studio-panel rounded-sm p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
              <div>
                <p className="text-[11px] font-mono-tabular text-amber-400">
                  Prévia ao vivo
                </p>
                <h2 className="font-display text-base font-bold text-white">
                  {themeMeta.name}
                </h2>
              </div>
              <span className="camp-vs-badge px-2 py-1 border border-amber-400/40 rounded-sm text-[11px] font-mono-tabular font-bold text-amber-400">
                VS
              </span>
            </div>

            <div className="border border-zinc-800/90 bg-[#0b0b0e] rounded-sm p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-display font-bold text-white">Duelo de Oitavas</span>
                <span className="font-mono-tabular text-amber-400">68% / 32%</span>
              </div>
              <p
                className={`text-xs text-zinc-300 leading-relaxed ${
                  expandedTitles || theme === 'claro' ? '' : 'line-clamp-1'
                }`}
              >
                Edição cinematográfica em 24FPS com corte no tempo, color grading e sound design
                oficial do torneio.
              </p>
              <div className="h-2 w-full bg-zinc-900 rounded-sm overflow-hidden">
                <div className="h-full w-[68%] bg-amber-400 transition-all" />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => navigate('/grupos')}
                  className={`flex-1 ${
                    thumbMode ? 'min-h-[48px]' : 'min-h-[38px]'
                  } px-3 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm transition-colors`}
                >
                  Ver grupos
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playStudioTone(theme === 'pb' ? 'shutter' : 'click', soundEnabled);
                    showNotice(`Testado no tema ${themeMeta.name}.`);
                  }}
                  className={`flex-1 ${
                    thumbMode ? 'min-h-[48px]' : 'min-h-[38px]'
                  } px-3 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors`}
                >
                  Testar som
                </button>
              </div>
            </div>

            <div className="text-[11px] text-zinc-400 space-y-1.5 pt-1 border-t border-zinc-800/70">
              <div className="flex justify-between font-mono-tabular">
                <span>Modo</span>
                <span className="text-zinc-200">
                  {themeMeta.mode === 'light' ? 'Claro Editorial' : 'Escuro Estúdio'}
                </span>
              </div>
              <div className="flex justify-between font-mono-tabular">
                <span>Botões mobile</span>
                <span className="text-zinc-200">{thumbMode ? 'Amplos' : 'Padrão'}</span>
              </div>
              <div className="flex justify-between font-mono-tabular">
                <span>Áudio</span>
                <span className="text-zinc-200">{soundEnabled ? 'Ligado' : 'Silenciado'}</span>
              </div>
            </div>
          </section>

          <section className="studio-panel rounded-sm p-5 space-y-3">
            <div className="space-y-1">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Gamepad2 className="w-4 h-4 text-amber-400" />
                <span>Beat-Sync · @JPEdits00</span>
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Treine seu corte na batida com ranking separado entre Normal, Pro e Insano.
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('campjp:open-arcade'))}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold border border-amber-400/50 bg-amber-400/10 hover:bg-amber-400/20 text-amber-300 rounded-sm transition-colors touch-manipulation"
            >
              <Gamepad2 className="w-4 h-4" />
              <span>Jogar e ver ranking</span>
            </button>
          </section>
        </aside>
      </div>
    </motion.div>
  );
}
