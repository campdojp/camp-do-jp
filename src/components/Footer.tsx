import { useRouter } from '../context/RouterContext';

interface FooterProps {
  customFooterNote?: string;
  onSecretTrigger?: () => void;
  onOpenArcade?: () => void;
}

export function Footer({ customFooterNote, onSecretTrigger, onOpenArcade }: FooterProps) {
  const { navigate } = useRouter();

  return (
    <footer className="relative border-t border-zinc-800/80 bg-[#050506] mt-16">
      <div
        aria-hidden="true"
        className="h-[1px] w-full bg-gradient-to-r from-transparent via-amber-400/40 to-transparent"
      />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 text-xs text-zinc-500">
        <div className="space-y-1.5">
          <div className="flex items-center gap-3">
            <p className="font-display text-sm font-bold text-zinc-100">
              CAMP <span className="text-amber-400">JP</span>
            </p>
            <button
              type="button"
              onClick={() => onSecretTrigger?.()}
              className="font-mono-tabular text-[11px] text-zinc-500/80 hover:text-zinc-300 transition-colors py-1"
            >
              00:24:00
            </button>
          </div>
          <p>
            Campeonato oficial de edição de vídeos ·{' '}
            <a
              href="https://www.youtube.com/@JPEdits00"
              target="_blank"
              rel="noopener noreferrer"
              className="text-zinc-300 hover:text-amber-300 transition-colors"
            >
              @JPEdits00
            </a>
          </p>
          {customFooterNote?.trim() && (
            <p className="text-[11px] text-amber-400/90 font-medium">{customFooterNote}</p>
          )}
        </div>

        <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-x-6 gap-y-2 w-full md:w-auto">
          {[
            { label: 'Grupos', path: '/grupos' },
            { label: 'Chaveamento', path: '/chaveamento' },
            { label: 'Inscrição', path: '/inscricao' },
            { label: 'Resultados', path: '/resultados' },
            { label: 'Regulamento', path: '/regulamento' },
            { label: 'Configurações', path: '/configuracoes' },
            { label: 'Administração', path: '/admin' },
          ].map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => navigate(item.path)}
              className="min-h-[36px] text-left hover:text-zinc-100 transition-colors whitespace-nowrap"
            >
              {item.label}
            </button>
          ))}
          {onOpenArcade && (
            <button
              type="button"
              onClick={onOpenArcade}
              className="min-h-[36px] text-left text-amber-400 hover:text-amber-300 font-semibold transition-colors whitespace-nowrap"
            >
              Arcade · Beat-Sync
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
