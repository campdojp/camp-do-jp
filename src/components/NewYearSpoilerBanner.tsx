import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, CalendarClock, Eye, KeyRound, Lock, ShieldCheck, Unlock } from 'lucide-react';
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
  let daysRemaining: number | null = null;
  if (teaser.targetDateIso) {
    const ms = Date.parse(teaser.targetDateIso);
    if (!Number.isNaN(ms) && ms > 0) {
      formattedDate = new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
        .format(new Date(ms))
        .replace('.', '');
      const diffMs = ms - Date.now();
      if (diffMs > 0) {
        daysRemaining = Math.ceil(diffMs / 86_400_000);
      }
    }
  }

  return (
    <section
      aria-label="Arquivo confidencial da próxima temporada"
      className="max-w-6xl mx-auto px-4 sm:px-6"
    >
      <div className="relative overflow-hidden rounded-2xl border border-amber-400/25 bg-[color:var(--surface)]/95 p-5 sm:p-7">
        {/* Subtle hairline top accent */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-400/70 to-transparent"
        />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-tabular uppercase tracking-[0.14em]">
              <span className="inline-flex items-center gap-1.5 text-amber-400 font-semibold">
                {decoded ? (
                  <Unlock className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{badgeText}</span>
              </span>

              {formattedDate && (
                <span className="inline-flex items-center gap-1.5 text-zinc-400">
                  <CalendarClock className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
                  <span>{formattedDate}</span>
                  {daysRemaining !== null && daysRemaining <= 365 && (
                    <span className="text-amber-300 font-semibold">
                      · em {daysRemaining} {daysRemaining === 1 ? 'dia' : 'dias'}
                    </span>
                  )}
                </span>
              )}
            </div>

            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
              {titleText}
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-xl">
              {messageText}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            {teaser.level === 'enigma' && (
              <button
                type="button"
                aria-expanded={decoded}
                onClick={() => {
                  playStudioTone(decoded ? 'click' : 'egg', soundEnabled);
                  setDecoded((prev) => !prev);
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border border-amber-400/40 bg-amber-400/10 hover:bg-amber-400/18 text-amber-200 whitespace-nowrap transition-colors"
              >
                {decoded ? (
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{decoded ? 'Selar pista' : 'Decodificar pista'}</span>
              </button>
            )}

            {!config.preRegistrationHidden && (
              <button
                type="button"
                onClick={() => navigate('/inscricao')}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 whitespace-nowrap transition-colors"
              >
                <span>Fila de prioridade</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            )}
          </div>
        </div>

        <AnimatePresence initial={false}>
          {teaser.level === 'enigma' && decoded && (
            <motion.div
              key="dossier-panel"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="mt-5 pt-5 border-t border-zinc-800/80 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular uppercase tracking-[0.14em] text-zinc-500">
                <span className="inline-flex items-center gap-1.5 text-amber-300">
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>Arquivo desbloqueado · {clueCode}</span>
                </span>
                <span>Apenas pistas autorizadas</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-zinc-800/90 bg-black/25 p-4 space-y-1.5">
                  <p className="font-mono-tabular text-[10px] font-semibold text-amber-400 uppercase tracking-[0.14em]">
                    01 · Escala
                  </p>
                  <p className="font-semibold text-white text-sm">Temporada maior</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Estrutura ampliada para dar palco a ainda mais editores da comunidade na próxima virada.
                  </p>
                </div>

                <div className="rounded-xl border border-zinc-800/90 bg-black/25 p-4 space-y-1.5">
                  <p className="font-mono-tabular text-[10px] font-semibold text-emerald-400 uppercase tracking-[0.14em]">
                    02 · Formato
                  </p>
                  <p className="font-semibold text-white text-sm">Chaves inéditas</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Mais confrontos eliminatórios desde a abertura e transmissão sincronizada com a galera.
                  </p>
                </div>

                <div className="rounded-xl border border-zinc-800/90 bg-black/25 p-4 space-y-1.5">
                  <p className="font-mono-tabular text-[10px] font-semibold text-zinc-300 uppercase tracking-[0.14em] inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>03 · Acesso</span>
                  </p>
                  <p className="font-semibold text-white text-sm">Prioridade estreantes</p>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Quem garante lugar na fila agora sai na frente quando o regulamento oficial for revelado.
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
