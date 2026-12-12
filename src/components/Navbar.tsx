import { Menu, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useRef, useState } from 'react';
import { useRouter } from '../context/RouterContext';

const NAV_ITEMS = [
  { label: 'Início', path: '/' },
  { label: 'Votar', path: '/grupos' },
  { label: 'Mata-Mata', path: '/chaveamento' },
  { label: 'Inscrição', path: '/inscricao' },
  { label: 'Resultados', path: '/resultados' },
  { label: 'Regulamento', path: '/regulamento' },
];

interface NavbarProps {
  onSecretTrigger?: () => void;
}

export function Navbar({ onSecretTrigger }: NavbarProps) {
  const { pathname, navigate } = useRouter();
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
    <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-[#050506]/95 backdrop-blur-md">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-6">
        {/* Zone 1: Brand wordmark (5 rapid clicks unlocks @JPEdits00 Director's Cut) */}
        <motion.a
          href="/"
          whileTap={{ scale: 0.97 }}
          onClick={handleBrandClick}
          className="inline-flex items-baseline gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 rounded-sm select-none"
        >
          <span className="font-display text-base font-extrabold tracking-tight text-white">
            CAMP JP
          </span>
          <span className="hidden lg:inline text-[11px] font-mono-tabular text-zinc-500">
            · @JPEdits00
          </span>
        </motion.a>

        {/* Zone 2: Public navigation (6 focused single-line links) */}
        <nav aria-label="Navegação principal" className="hidden md:flex items-center gap-5 lg:gap-7">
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
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 rounded-sm ${
                  active ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {item.label}
                {active && (
                  <motion.span
                    layoutId="nav-active-underline"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[21px] h-[2px] bg-amber-400"
                  />
                )}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Subtle separated admin entry + mobile menu trigger */}
        <div className="flex items-center gap-3 shrink-0">
          <a
            href="/admin"
            onClick={(e) => {
              e.preventDefault();
              handleNav('/admin');
            }}
            className={`hidden md:inline-flex items-center justify-center px-3.5 py-1.5 text-xs font-medium rounded-sm border transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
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
            className="md:hidden inline-flex items-center justify-center w-11 h-11 text-zinc-200 hover:text-white border border-zinc-800/90 bg-[#0b0b0e] rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15 }}
          className="md:hidden border-t border-zinc-800/80 bg-[#0b0b0e] px-4 py-3 space-y-1.5"
        >
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.path);
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => handleNav(item.path)}
                className={`w-full min-h-[44px] text-left px-3.5 py-2.5 text-sm font-medium rounded-sm transition-colors flex items-center justify-between ${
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
          <div className="pt-2 border-t border-zinc-800/80">
            <button
              type="button"
              onClick={() => handleNav('/admin')}
              className="w-full min-h-[44px] text-left px-3.5 py-2.5 text-xs font-medium text-zinc-400 hover:text-white rounded-sm"
            >
              Painel Administrativo
            </button>
          </div>
        </motion.div>
      )}
    </header>
  );
}
