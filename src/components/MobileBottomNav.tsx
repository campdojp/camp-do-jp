import { GitBranch, Home, Settings, Trophy, Vote } from 'lucide-react';
import { motion } from 'motion/react';
import { useRouter } from '../context/RouterContext';

const MOBILE_TABS = [
  { label: 'Início', path: '/', icon: Home },
  { label: 'Votar', path: '/chaveamento', icon: Vote },
  { label: 'Grupos', path: '/grupos', icon: GitBranch },
  { label: 'Placar', path: '/resultados', icon: Trophy },
  { label: 'Temas', path: '/configuracoes', icon: Settings },
] as const;

export function MobileBottomNav() {
  const { pathname, navigate } = useRouter();

  const isActive = (path: string) => {
    if (path === '/') return pathname === '/';
    return pathname === path || pathname.startsWith(`${path}/`);
  };

  return (
    <nav
      aria-label="Navegação rápida mobile"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-zinc-800/90 bg-[#070709]/92 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 h-[56px]">
        {MOBILE_TABS.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.path);
          return (
            <button
              key={item.path}
              type="button"
              onClick={() => navigate(item.path)}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[46px] px-1 transition-colors whitespace-nowrap shrink-0 touch-manipulation select-none active:scale-95 ${
                active ? 'text-amber-400 bg-amber-400/[0.06]' : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  transition={{ type: 'spring', stiffness: 580, damping: 38, mass: 0.6 }}
                  aria-hidden="true"
                  className="absolute top-0 inset-x-3 h-[2px] bg-amber-400 rounded-b-full shadow-[0_0_12px_rgba(251,191,36,0.75)]"
                />
              )}
              <motion.span
                animate={{ scale: active ? 1.08 : 1, y: active ? -0.5 : 0 }}
                transition={{ type: 'spring', stiffness: 540, damping: 32, mass: 0.6 }}
                className="inline-flex"
              >
                <Icon className="w-4 h-4 shrink-0" />
              </motion.span>
              <span className="text-[10px] font-semibold leading-none tracking-tight">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

