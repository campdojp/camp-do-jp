import { Compass, Menu, Palette, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useRef, useState } from 'react';
import { useRouter } from '../context/RouterContext';
import { useTheme } from '../context/ThemeContext';
import { CampJpLogo } from './CampJpLogo';

const NAV_ITEMS = [
  { label: 'Início', path: '/' },
  { label: 'Votar', path: '/chaveamento' },
  { label: 'Grupos', path: '/grupos' },
  { label: 'Inscrição', path: '/inscricao' },
  { label: 'Resultados', path: '/resultados' },
  { label: 'Regulamento', path: '/regulamento' },
];

interface NavbarProps {
  onSecretTrigger?: () => void;
}

export function Navbar({ onSecretTrigger }: NavbarProps) {
  const { pathname, navigate } = useRouter();
  const { theme, themeMeta, availableThemes } = useTheme();
  const hasNewThemes = availableThemes.some((t) => t.isNew);
  const [mobileOpen, setMobileOpen] = useState(false);
  const tapTimesRef = useRef<number[]>([]);

  const isActive = (path: string) => {
    if (path === '/') return pathname === '/';
    return pathname === path || pathname.startsWith(`${path}/`);
  };

  const handleNav = (path: string) => {
    setMobileOpen(false);
    navigate(path);
  };

  const handleBrandClick = (e: React.MouseEvent) => {
    e.preventDefault();
    const now = Date.now();
    tapTimesRef.current = [...tapTimesRef.current.filter((t) => now - t < 2500), now];
    if (tapTimesRef.current.length >= 5) {
      tapTimesRef.current = [];
      onSecretTrigger?.();
      return;
    }
    handleNav('/');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-[#050506]/98 sm:backdrop-blur-sm">
      {/* Signature studio gold/accent hairline glow along top edge */}
      <div
        aria-hidden="true"
        className="h-[1px] w-full bg-gradient-to-r from-transparent via-amber-400/75 to-transparent shadow-[0_0_16px_rgba(251,191,36,0.45)]"
      />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4 lg:gap-6">
        {/* Zone 1: Brand wordmark (5 rapid clicks unlocks @JPEdits00 Director's Cut) */}
        <motion.a
          href="/"
          whileTap={{ scale: 0.97 }}
          onClick={handleBrandClick}
          className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-sm select-none"
        >
          <CampJpLogo size={26} />
          <span className="font-display text-base font-extrabold tracking-tight text-white">
            CAMP <span className="text-amber-400">JP</span>
          </span>
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => {
              if (theme === 'pb') {
                e.preventDefault();
                e.stopPropagation();
                window.dispatchEvent(
                  new CustomEvent('campjp:theme-secret', {
                    detail: { theme: 'pb', source: 'navbar-tag' },
                  }),
                );
              }
            }}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && theme === 'pb') {
                e.preventDefault();
                e.stopPropagation();
                window.dispatchEvent(
                  new CustomEvent('campjp:theme-secret', {
                    detail: { theme: 'pb', source: 'navbar-tag' },
                  }),
                );
              }
            }}
            className="inline text-[10px] sm:text-[11px] font-mono-tabular text-zinc-500 hover:text-zinc-300"
          >
            · @JPEdits00
          </span>
        </motion.a>

        {/* Zone 2: Public navigation (6 focused single-line links) */}
        <nav aria-label="Navegação principal" className="hidden md:flex items-center gap-4 lg:gap-6">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.path);
            return (
              <a
                key={item.path}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  handleNav(item.path);
                }}
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-sm ${
                  active ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {item.label}
                {active && (
                  <motion.span
                    layoutId="nav-active-underline"
                    transition={{ type: 'spring', stiffness: 560, damping: 36, mass: 0.6 }}
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[21px] h-[2px] bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.75)] rounded-full"
                  />
                )}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Settings/Theme Studio + Admin entry + mobile menu trigger */}
        <div className="flex items-center gap-2 shrink-0">
          <a
            href="/configuracoes"
            onClick={(e) => {
              e.preventDefault();
              handleNav('/configuracoes');
            }}
            title={`Configurações e Temas (${themeMeta.name})`}
            className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              isActive('/configuracoes')
                ? 'border-amber-400/75 bg-amber-400/15 text-amber-300 shadow-[0_0_16px_-6px_rgba(251,191,36,0.55)]'
                : 'border-zinc-800/90 text-zinc-300 hover:border-amber-400/50 hover:text-white'
            }`}
          >
            <Palette className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Configurações</span>
            {hasNewThemes && (
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
              />
            )}
          </a>

          <a
            href="/admin"
            onClick={(e) => {
              e.preventDefault();
              handleNav('/admin');
            }}
            className={`hidden md:inline-flex items-center justify-center px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              isActive('/admin')
                ? 'border-amber-400/70 bg-amber-400/10 text-amber-200'
                : 'border-zinc-800/90 text-zinc-400 hover:border-zinc-600 hover:text-zinc-100'
            }`}
          >
            Admin
          </a>

          <button
            type="button"
            aria-label={mobileOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 text-zinc-200 hover:text-white border border-zinc-800/90 bg-[#0b0b0e] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence initial={false}>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="md:hidden border-t border-zinc-800/80 bg-[#0b0b0e] px-4 py-3 space-y-1.5"
          >
            {NAV_ITEMS.map((item) => {
              const active = isActive(item.path);
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => handleNav(item.path)}
                  className={`w-full min-h-[44px] text-left px-3.5 py-2.5 text-sm font-medium rounded-xl transition-colors flex items-center justify-between ${
                    active
                      ? 'bg-[#121216] text-white border border-amber-400/50'
                      : 'text-zinc-300 hover:text-white hover:bg-[#121216]/60'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && <span className="text-[11px] font-mono-tabular text-amber-400">Atual</span>}
                </button>
              );
            })}
            <div className="pt-2 border-t border-zinc-800/80 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  window.dispatchEvent(new CustomEvent('campjp:open-passport'));
                }}
                className="w-full min-h-[44px] text-left px-3.5 py-2.5 text-sm font-medium text-zinc-200 hover:text-white hover:bg-[#121216]/60 rounded-xl flex items-center justify-between"
              >
                <span className="inline-flex items-center gap-2">
                  <Compass className="w-4 h-4 text-amber-400" />
                  <span>Passaporte do Fã</span>
                </span>
                <span className="text-[11px] font-mono-tabular text-zinc-400">Favoritos &amp; Votos</span>
              </button>
              <button
                type="button"
                onClick={() => handleNav('/configuracoes')}
                className={`w-full min-h-[44px] text-left px-3.5 py-2.5 text-sm font-medium rounded-xl flex items-center justify-between ${
                  isActive('/configuracoes')
                    ? 'bg-[#121216] text-amber-300 border border-amber-400/50'
                    : 'text-zinc-200 hover:text-white hover:bg-[#121216]/60'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Palette className="w-4 h-4 text-amber-400" />
                  <span>Configurações & Temas</span>
                  {hasNewThemes && (
                    <span className="font-mono-tabular text-[10px] font-extrabold text-amber-400">
                      NOVO!
                    </span>
                  )}
                </span>
                <span className="text-[11px] font-mono-tabular text-amber-400">{themeMeta.name}</span>
              </button>
              <button
                type="button"
                onClick={() => handleNav('/admin')}
                className="w-full min-h-[44px] text-left px-3.5 py-2.5 text-xs font-medium text-zinc-400 hover:text-white rounded-xl"
              >
                Painel Administrativo
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
