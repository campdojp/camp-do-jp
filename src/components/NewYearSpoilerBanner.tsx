import { ArrowRight, Eye, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_NEW_YEAR_TEASER } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import { playStudioTone, useTheme } from '../context/ThemeContext';
import type { ChampionshipConfig } from '../types/championship';

interface NewYearSpoilerBannerProps {
  config: ChampionshipConfig;
}

export function NewYearSpoilerBanner({ config }: NewYearSpoilerBannerProps) {
  const { navigate } = useRouter();
  const { soundEnabled } = useTheme();
  const [decoded, setDecoded] = useState(false);

  const teaser = config.newYearTeaser || DEFAULT_NEW_YEAR_TEASER;
  if (!teaser.enabled || teaser.level === 'off') return null;
  if (config.tournamentFormat === '64_8x8') return null;

  const badgeText = teaser.badge?.trim() || DEFAULT_NEW_YEAR_TEASER.badge;
  const titleText = teaser.title?.trim() || DEFAULT_NEW_YEAR_TEASER.title;
  const messageText = teaser.message?.trim() || DEFAULT_NEW_YEAR_TEASER.message;
  const clueCode = teaser.clueCode?.trim() || DEFAULT_NEW_YEAR_TEASER.clueCode;

  let formattedDate = '';
  if (teaser.targetDateIso) {
    const ms = Date.parse(teaser.targetDateIso);
    if (!Number.isNaN(ms) && ms > 0) {
      formattedDate = new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(new Date(ms));
    }
  }

  return (
    <section
      aria-label="Spoiler Oficial da Próxima Temporada"
      className="max-w-6xl mx-auto px-4 sm:px-6"
    >
      <div className="studio-panel-accent rounded-sm p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular uppercase tracking-wider text-amber-300">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>{badgeText}</span>
              {formattedDate && (
                <>
                  <span className="text-zinc-500">·</span>
                  <span className="text-zinc-200">Previsão: {formattedDate}</span>
                </>
              )}
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              {titleText}
            </h2>
            <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">{messageText}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {teaser.level === 'enigma' && (
              <button
                type="button"
                onClick={() => {
                  playStudioTone('click', soundEnabled);
                  setDecoded((prev) => !prev);
                }}
                className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-amber-400/55 bg-amber-400/10 hover:bg-amber-400/20 text-amber-200 rounded-sm whitespace-nowrap transition-colors"
              >
                {decoded ? <Lock className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{decoded ? 'Ocultar Pista' : 'Decodificar Pista'}</span>
              </button>
            )}

            {!config.preRegistrationHidden && (
              <button
                type="button"
                onClick={() => navigate('/inscricao')}
                className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap transition-colors"
              >
                <span>Ver Fila de Prioridade</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {teaser.level === 'enigma' && decoded && (
          <div className="border-t border-zinc-800/80 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="border border-zinc-800 bg-[#09090d] p-3.5 rounded-sm space-y-1">
              <p className="font-mono-tabular text-[10px] text-amber-400 uppercase tracking-wider">
                CÓDIGO · {clueCode}
              </p>
              <p className="font-semibold text-white">Escala Expandida</p>
              <p className="text-[11px] text-zinc-400">
                Vagas ampliadas para revelar ainda mais editores da comunidade na virada de temporada.
              </p>
            </div>

            <div className="border border-zinc-800 bg-[#09090d] p-3.5 rounded-sm space-y-1">
              <p className="font-mono-tabular text-[10px] text-emerald-400 uppercase tracking-wider">
                STATUS · CONFIDENCIAL
              </p>
              <p className="font-semibold text-white">Nova Jornada de Chaves</p>
              <p className="text-[11px] text-zinc-400">
                Mais duelos decisivos, maior competição desde a abertura e transmissão sincronizada.
              </p>
            </div>

            <div className="border border-zinc-800 bg-[#09090d] p-3.5 rounded-sm space-y-1">
              <p className="font-mono-tabular text-[10px] text-zinc-400 uppercase tracking-wider inline-flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-amber-400" />
                <span>ACESSO ANTECIPADO</span>
              </p>
              <p className="font-semibold text-white">Prioridade Estreantes</p>
              <p className="text-[11px] text-zinc-400">
                Novos nomes continuam com prioridade na pré-inscrição enquanto o edital está selado.
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
