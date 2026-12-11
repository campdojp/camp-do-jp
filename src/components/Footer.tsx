import { useRouter } from '../context/RouterContext';

interface FooterProps {
  onSecretTrigger?: () => void;
}

export function Footer({ onSecretTrigger }: FooterProps) {
  const { navigate } = useRouter();

  return (
    <footer className="border-t border-zinc-800/70 bg-[#050506] mt-14">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 text-xs text-zinc-500">
        <div className="space-y-1.5">
          <div className="flex items-center gap-3">
            <p className="font-display text-sm font-semibold text-zinc-200">CAMP JP</p>
            <button
              type="button"
              onClick={() => onSecretTrigger?.()}
              title="Bastidores da edição"
              className="font-mono-tabular text-[11px] text-zinc-600 hover:text-zinc-300 transition-colors"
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
              className="text-zinc-400 hover:text-zinc-200 transition-colors"
            >
              @JPEdits00
            </a>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-6">
          <button
            type="button"
            onClick={() => navigate('/grupos')}
            className="hover:text-zinc-200 transition-colors whitespace-nowrap"
          >
            Grupos
          </button>
          <button
            type="button"
            onClick={() => navigate('/chaveamento')}
            className="hover:text-zinc-200 transition-colors whitespace-nowrap"
          >
            Chaveamento
          </button>
          <button
            type="button"
            onClick={() => navigate('/inscricao')}
            className="hover:text-zinc-200 transition-colors whitespace-nowrap"
          >
            Inscrição
          </button>
          <button
            type="button"
            onClick={() => navigate('/resultados')}
            className="hover:text-zinc-200 transition-colors whitespace-nowrap"
          >
            Resultados
          </button>
          <button
            type="button"
            onClick={() => navigate('/regulamento')}
            className="hover:text-zinc-200 transition-colors whitespace-nowrap"
          >
            Regulamento
          </button>
          <button
            type="button"
            onClick={() => navigate('/admin')}
            className="hover:text-zinc-200 transition-colors whitespace-nowrap"
          >
            Administração
          </button>
        </div>
      </div>
    </footer>
  );
}
