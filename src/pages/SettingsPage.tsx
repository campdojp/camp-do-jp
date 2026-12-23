import {
  ArrowLeft,
  Bell,
  BookOpen,
  Check,
  Contrast,
  Copy,
  Eye,
  Film,
  Gamepad2,
  GitBranch,
  LayoutGrid,
  MessageSquarePlus,
  Palette,
  RotateCcw,
  Smartphone,
  Sparkles,
  Trash2,
  Type,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  ZoomIn,
  type LucideIcon,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { triggerFireworksBurst } from '../components/SeasonalAtmosphere';
import { useRouter } from '../context/RouterContext';
import { playStudioTone, useTheme } from '../context/ThemeContext';
import { clearAvatarCache } from '../services/youtubeLookupService';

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
  activeLabel = 'Ligado',
  inactiveLabel = 'Desligado',
}: SwitchRowProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="w-full min-h-[70px] py-3.5 px-2 flex items-center justify-between gap-4 text-left hover:bg-white/[0.02] rounded-md transition-colors touch-manipulation"
    >
      <div className="flex items-start gap-3 min-w-0">
        <span
          className={`w-9 h-9 rounded-md border inline-flex items-center justify-center shrink-0 transition-colors ${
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

      <div className="flex items-center gap-2.5 shrink-0">
        <span
          className={`hidden sm:inline font-mono-tabular text-[11px] font-medium ${
            checked ? 'text-amber-400' : 'text-zinc-500'
          }`}
        >
          {checked ? activeLabel : inactiveLabel}
        </span>
        <span
          aria-hidden="true"
          className={`relative w-11 h-6 rounded-full border transition-colors ${
            checked ? 'bg-amber-400 border-amber-400' : 'bg-zinc-900 border-zinc-700'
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
      </div>
    </button>
  );
}

export function SettingsPage() {
  const { navigate } = useRouter();
  const {
    theme,
    themeMeta,
    availableThemes,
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
  const [copiedLink, setCopiedLink] = useState(false);
  const [themeFilter, setThemeFilter] = useState<'all' | 'new' | 'dark' | 'light'>('all');

  const newThemesCount = availableThemes.filter((t) => t.isNew).length;
  const filteredThemes = availableThemes.filter((item) => {
    if (themeFilter === 'new') return Boolean(item.isNew);
    if (themeFilter === 'dark') return item.mode === 'dark';
    if (themeFilter === 'light') return item.mode === 'light';
    return true;
  });

  const activePrefsCount = [
    soundEnabled,
    reducedEffects,
    studioRecHud,
    compactCards,
    expandedTitles || theme === 'claro',
    largeText,
    thumbMode,
    highContrastBorders,
  ].filter(Boolean).length;

  const handleCopySiteLink = async () => {
    const shareUrl = typeof window !== 'undefined' ? window.location.origin : 'https://campjp.com';
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      showNotice('Link do CAMP JP copiado.');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showNotice('Não foi possível copiar automaticamente.');
    }
  };

  const handleClearCache = () => {
    clearAvatarCache();
    showNotice('Cache de fotos dos canais limpo.');
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-16 space-y-8"
    >
      {/* Clean Header */}
      <header className="border-b border-zinc-800/80 pb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-mono-tabular text-amber-400">
            Configurações · {themeMeta.name} · {activePrefsCount} ativo
            {activePrefsCount === 1 ? '' : 's'}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white text-balance">
            Ajustes do site
          </h1>
          <p className="text-sm text-zinc-300 leading-relaxed">
            Tudo em um só lugar: escolha a cor do site, facilite o uso no celular e ajuste som ou
            leitura. Salvo automaticamente neste aparelho.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-zinc-700 bg-[#0b0b0e] hover:border-zinc-500 text-zinc-200 rounded-md transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Início</span>
          </button>
          <button
            type="button"
            onClick={() => {
              resetVisualDefaults();
              showNotice('Tema e preferências restaurados para Ouro de Oscar.');
            }}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-md transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar padrão</span>
          </button>
        </div>
      </header>

      {/* Quick Anchor Jump Bar (everything visible on scroll!) */}
      <nav
        aria-label="Atalhos das configurações"
        className="flex flex-wrap items-center gap-2 text-xs"
      >
        {[
          { id: 'cfg-cores', label: '1. Cores e temas', icon: Palette },
          { id: 'cfg-celular', label: '2. Celular e visual', icon: Smartphone },
          { id: 'cfg-audio', label: '3. Áudio e leitura', icon: Volume2 },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => scrollToSection(item.id)}
              className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 border border-zinc-800 bg-[#0b0b0e] hover:border-amber-400/60 text-zinc-200 hover:text-white rounded-md transition-colors whitespace-nowrap touch-manipulation"
            >
              <Icon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Split: All Settings Visible + Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-10">
          {/* 1. CORES & TEMAS */}
          <section id="cfg-cores" className="scroll-mt-24 space-y-4">
            <div className="border-b border-zinc-800/80 pb-3 flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="font-display text-lg font-bold text-white">1. Cores e temas</h2>
                <p className="text-xs text-zinc-400">
                  Cada tema muda a paleta e ativa um detalhe próprio no site.
                </p>
              </div>
              {theme === 'anonovo' && (
                <button
                  type="button"
                  onClick={() => triggerFireworksBurst(4)}
                  className="min-h-[38px] px-3.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Soltar fogos agora</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-5 border-b border-zinc-800/60 text-xs">
              {(
                [
                  { id: 'all', label: `Todos (${availableThemes.length})` },
                  ...(newThemesCount > 0
                    ? [{ id: 'new', label: `Novos (${newThemesCount})` }]
                    : []),
                  {
                    id: 'dark',
                    label: `Escuros (${availableThemes.filter((t) => t.mode === 'dark').length})`,
                  },
                  {
                    id: 'light',
                    label: `Claros (${availableThemes.filter((t) => t.mode === 'light').length})`,
                  },
                ] as Array<{ id: 'all' | 'new' | 'dark' | 'light'; label: string }>
              ).map((tab) => {
                const active = themeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setThemeFilter(tab.id)}
                    className={`relative pb-2.5 font-semibold transition-colors whitespace-nowrap ${
                      active ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {active && (
                      <motion.span
                        layoutId="theme-filter-underline"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-x-0 bottom-0 h-[2px] bg-amber-400 rounded-full"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {filteredThemes.map((item) => {
                const active = theme === item.id;
                const [bgHex, cardHex, accentHex] = item.swatches;
                const isLightCard = item.mode === 'light';
                const isNewTheme = Boolean(item.isNew);
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={{ scale: 0.985 }}
                    onClick={() => {
                      setTheme(item.id);
                      if (item.id === 'anonovo') {
                        window.setTimeout(() => triggerFireworksBurst(3), 180);
                      }
                    }}
                    aria-pressed={active}
                    className={`relative text-left rounded-xl p-4 border transition-all flex flex-col gap-3.5 touch-manipulation ${
                      active
                        ? 'studio-panel-accent ring-1 ring-amber-400/55 shadow-[0_0_26px_-14px_rgba(251,191,36,0.5)]'
                        : isNewTheme
                          ? 'studio-panel border-amber-400/45 hover:border-amber-400/80 shadow-[0_10px_28px_-18px_rgba(251,191,36,0.4)]'
                          : 'studio-panel hover:border-amber-400/50'
                    }`}
                  >
                    <div
                      data-preserve-dark="true"
                      style={{ backgroundColor: bgHex, borderColor: `${accentHex}55` }}
                      className="w-full h-20 rounded-lg border p-3 flex flex-col justify-between overflow-hidden relative"
                    >
                      {isNewTheme && (
                        <span
                          style={{
                            backgroundColor: item.id === 'natal' ? '#e11d48' : '#fde047',
                            color: item.id === 'natal' ? '#ffffff' : '#09090b',
                          }}
                          className="absolute top-2 right-2 px-1.5 py-0.5 rounded-sm font-mono-tabular text-[9px] font-extrabold tracking-wider leading-none"
                        >
                          NOVO!
                        </span>
                      )}
                      <div className="flex items-center justify-between">
                        <span
                          style={{ backgroundColor: accentHex }}
                          className="h-1.5 w-12 rounded-sm"
                        />
                        {!isNewTheme && (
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
                        )}
                      </div>
                      <div
                        style={{
                          backgroundColor: cardHex,
                          borderColor: isLightCard ? '#d6d3d1' : `${accentHex}28`,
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
                          className="h-4 w-9 rounded-sm shrink-0"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-bold text-white leading-snug">
                          {item.name}
                        </h3>
                        {active ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular font-bold text-amber-400 shrink-0">
                            <Check className="w-3.5 h-3.5" />
                            <span>Ativo</span>
                          </span>
                        ) : isNewTheme ? (
                          <span className="text-[11px] font-mono-tabular font-extrabold text-amber-400 shrink-0">
                            NOVO!
                          </span>
                        ) : (
                          <span className="text-[11px] font-mono-tabular text-zinc-500 shrink-0">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400">{item.subtitle}</p>
                      <p className="text-[11px] text-zinc-300 leading-relaxed pt-1.5 border-t border-zinc-800/70">
                        <span className="text-amber-400 font-semibold">{item.featureTitle}:</span>{' '}
                        {item.featureDescription}
                      </p>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </section>

          {/* 2. CELULAR & VISUAL */}
          <section id="cfg-celular" className="scroll-mt-24 space-y-2">
            <div className="border-b border-zinc-800/80 pb-3 space-y-0.5">
              <h2 className="font-display text-lg font-bold text-white">2. Celular e visual</h2>
              <p className="text-xs text-zinc-400">
                Facilite o clique nos votos e escolha como os blocos aparecem na tela.
              </p>
            </div>
            <div className="divide-y divide-zinc-800/70">
              <StudioSwitchRow
                icon={Smartphone}
                title="Botões maiores no celular"
                description="Deixa os botões de voto e toque mais altos para usar com uma mão."
                checked={thumbMode}
                onToggle={() => setThumbMode(!thumbMode)}
              />
              <StudioSwitchRow
                icon={Type}
                title="Mostrar títulos inteiros"
                description="Exibe nomes longos de vídeos sem cortar com reticências."
                checked={expandedTitles || theme === 'claro'}
                onToggle={() => setExpandedTitles(!expandedTitles)}
                activeLabel={theme === 'claro' ? 'Tema' : 'Ligado'}
              />
              <StudioSwitchRow
                icon={LayoutGrid}
                title="Cards compactos"
                description="Deixa os blocos de votação mais enxutos para ver mais duelos de uma vez."
                checked={compactCards}
                onToggle={() => setCompactCards(!compactCards)}
              />
              <StudioSwitchRow
                icon={Film}
                title="Selo câmera 24FPS"
                description="Mostra um marcador discreto no canto inferior esquerdo."
                checked={studioRecHud}
                onToggle={() => setStudioRecHud(!studioRecHud)}
                activeLabel="Ligado"
              />
            </div>
          </section>

          {/* 3. ÁUDIO & LEITURA */}
          <section id="cfg-audio" className="scroll-mt-24 space-y-2">
            <div className="border-b border-zinc-800/80 pb-3 space-y-0.5">
              <h2 className="font-display text-lg font-bold text-white">3. Áudio e leitura</h2>
              <p className="text-xs text-zinc-400">
                Som dos cliques, tamanho da letra e nitidez das bordas.
              </p>
            </div>
            <div className="divide-y divide-zinc-800/70">
              <StudioSwitchRow
                icon={soundEnabled ? Volume2 : VolumeX}
                title="Efeitos sonoros"
                description="Toca sons leves ao trocar tema e durante o Beat-Sync."
                checked={soundEnabled}
                onToggle={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  if (next) playStudioTone('theme', true);
                }}
              />
              <StudioSwitchRow
                icon={ZoomIn}
                title="Texto maior"
                description="Aumenta um pouco a fonte do site para facilitar a leitura."
                checked={largeText}
                onToggle={() => setLargeText(!largeText)}
              />
              <StudioSwitchRow
                icon={Contrast}
                title="Bordas mais nítidas"
                description="Reforça o contorno dos quadros para enxergar melhor em telas claras."
                checked={highContrastBorders}
                onToggle={() => setHighContrastBorders(!highContrastBorders)}
              />
              <StudioSwitchRow
                icon={Eye}
                title="Reduzir luzes de fundo"
                description="Deixa o site mais leve e sem brilhos extras."
                checked={reducedEffects}
                onToggle={() => setReducedEffects(!reducedEffects)}
                activeLabel="Leve"
                inactiveLabel="Padrão"
              />
            </div>
          </section>
        </div>

        {/* Right Sticky Useful Tools */}
        <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-24">
          <section className="studio-panel rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
              <div>
                <p className="text-[11px] font-mono-tabular text-amber-400">Central rápida</p>
                <h2 className="font-display text-base font-bold text-white">Alertas e utilitários</h2>
              </div>
              <span className="text-[11px] font-mono-tabular text-zinc-400">
                {themeMeta.mode === 'light' ? 'Claro' : 'Escuro'}
              </span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('campjp:open-quick-center', { detail: { tab: 'alerts' } }),
                  )
                }
                className="w-full min-h-[42px] px-3.5 rounded-lg border border-amber-400/45 bg-amber-400/10 hover:bg-amber-400/20 text-amber-200 text-xs font-semibold flex items-center justify-between gap-2 transition-colors touch-manipulation"
              >
                <span className="inline-flex items-center gap-2">
                  <Bell className="w-3.5 h-3.5 shrink-0" />
                  <span>Lembretes de votação</span>
                </span>
                <span className="font-mono-tabular text-[10px] opacity-80">E-mail / Push</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('campjp:open-quick-center', { detail: { tab: 'feedback' } }),
                  )
                }
                className="w-full min-h-[42px] px-3.5 rounded-lg border border-zinc-800 bg-[#0d0d12] hover:border-zinc-600 text-zinc-200 text-xs font-medium flex items-center gap-2 transition-colors touch-manipulation"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span>Enviar feedback ou bug</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopySiteLink()}
                className="w-full min-h-[42px] px-3.5 rounded-lg border border-zinc-800 bg-[#0d0d12] hover:border-zinc-600 text-zinc-200 text-xs font-medium flex items-center justify-between gap-2 transition-colors touch-manipulation"
              >
                <span className="inline-flex items-center gap-2">
                  {copiedLink ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  )}
                  <span>{copiedLink ? 'Link copiado' : 'Copiar link do site'}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={handleClearCache}
                className="w-full min-h-[42px] px-3.5 rounded-lg border border-zinc-800 bg-[#0d0d12] hover:border-zinc-600 text-zinc-200 text-xs font-medium flex items-center gap-2 transition-colors touch-manipulation"
              >
                <Trash2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span>Atualizar fotos dos canais</span>
              </button>
            </div>

            <div className="pt-3 border-t border-zinc-800/80 space-y-2">
              <p className="text-[11px] font-mono-tabular text-zinc-400">Atalhos do torneio</p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { path: '/grupos', label: 'Grupos', icon: Users },
                  { path: '/chaveamento', label: 'Mata-Mata', icon: GitBranch },
                  { path: '/inscricao', label: 'Inscrição', icon: UserPlus },
                  { path: '/regulamento', label: 'Regras', icon: BookOpen },
                ].map((link) => {
                  const Icon = link.icon;
                  return (
                    <button
                      key={link.path}
                      type="button"
                      onClick={() => navigate(link.path)}
                      className="min-h-[38px] px-3 rounded-lg border border-zinc-800/90 bg-[#0b0b0f] hover:border-amber-400/50 text-zinc-200 hover:text-white text-xs font-medium inline-flex items-center gap-2 transition-colors touch-manipulation"
                    >
                      <Icon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span className="truncate">{link.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="text-[11px] text-zinc-400 space-y-1.5 pt-3 border-t border-zinc-800/80 font-mono-tabular">
              <div className="flex justify-between">
                <span>Tema ativo</span>
                <span className="text-zinc-200">{themeMeta.name}</span>
              </div>
              <div className="flex justify-between">
                <span>Botões mobile</span>
                <span className="text-zinc-200">{thumbMode ? 'Maiores' : 'Padrão'}</span>
              </div>
              <div className="flex justify-between">
                <span>Efeitos</span>
                <span className="text-zinc-200">{reducedEffects ? 'Leve' : 'Padrão'}</span>
              </div>
              <div className="flex justify-between">
                <span>Áudio</span>
                <span className="text-zinc-200">{soundEnabled ? 'Ligado' : 'Mudo'}</span>
              </div>
            </div>
          </section>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('campjp:open-arcade'))}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold border border-zinc-800 bg-[#0d0d12] hover:border-amber-400/50 text-zinc-200 hover:text-amber-300 rounded-xl transition-colors touch-manipulation"
          >
            <Gamepad2 className="w-4 h-4 text-amber-400" />
            <span>Abrir Beat-Sync e ranking</span>
          </button>
        </aside>
      </div>
    </motion.div>
  );
}
