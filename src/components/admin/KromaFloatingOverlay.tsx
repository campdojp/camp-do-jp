import { AlertOctagon, ArrowUpRight, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useKroma } from './KromaContext';
import { KromaMark } from './KromaMark';

export function KromaQuotaBannerStrip({ onOpenHq }: { onOpenHq: () => void }) {
  const { quotaExhausted, quotaWarning, quotaPctDay, callsToday, softDailyLimit } = useKroma();
  if (!quotaExhausted && !quotaWarning) return null;

  return (
    <div
      role="alert"
      className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
        quotaExhausted
          ? 'border-red-500/40 bg-red-950/30 text-red-100'
          : 'border-amber-400/35 bg-amber-950/20 text-amber-100'
      }`}
    >
      <span className="inline-flex items-center gap-2.5 min-w-0">
        <AlertOctagon
          className={`w-4 h-4 shrink-0 ${quotaExhausted ? 'text-red-400' : 'text-amber-400'}`}
        />
        <span className="leading-snug">
          {quotaExhausted
            ? 'Limite da Kroma atingido agora. O filtro local segue ativo no chat — aguarde alguns minutos ou acompanhe no Kroma HQ.'
            : `Uso da Kroma em ${quotaPctDay}% da cota diária (${callsToday}/${softDailyLimit} chamadas).`}
        </span>
      </span>
      <button
        type="button"
        onClick={onOpenHq}
        className="min-h-[34px] px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
      >
        <span>Abrir Kroma HQ</span>
        <ArrowUpRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function KromaNavThinkingDot({ active }: { active: boolean }) {
  const { isAsking } = useKroma();
  if (!isAsking) return null;
  return (
    <span
      title="Kroma respondendo em segundo plano"
      aria-label="Kroma respondendo em segundo plano"
      className="inline-flex items-center justify-center shrink-0"
    >
      <KromaMark size={14} state="thinking" className={active ? 'opacity-95' : 'opacity-85'} />
    </span>
  );
}

export function KromaFloatingAlert({ onOpenThread }: { onOpenThread: (threadId: string) => void }) {
  const { toastNotification, dismissToast, setActiveThreadId } = useKroma();

  return (
    <AnimatePresence>
      {toastNotification && (
        <motion.div
          key={toastNotification.id}
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          role="status"
          aria-live="polite"
          data-preserve-dark="true"
          className="fixed bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4.5rem))] lg:bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 left-4 sm:left-auto sm:w-[360px] z-50 rounded-xl border border-white/[0.14] bg-[#0d0f15]/96 backdrop-blur-md shadow-[0_20px_48px_-14px_rgba(0,0,0,0.85)] p-4 space-y-2.5"
        >
          <div className="flex items-start gap-3">
            <div className="pt-0.5 shrink-0">
              <KromaMark
                size={24}
                state={toastNotification.isError ? 'degraded' : 'success'}
              />
            </div>
            <div className="flex-1 min-w-0 space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-amber-300 truncate">
                  {toastNotification.isError ? 'Aviso da Kroma' : 'Kroma respondeu'}
                  {typeof toastNotification.elapsedMs === 'number' && !toastNotification.isError && (
                    <span className="font-mono-tabular text-zinc-400">
                      {' '}
                      · {(toastNotification.elapsedMs / 1000).toFixed(1)}s
                    </span>
                  )}
                </p>
                <button
                  type="button"
                  onClick={dismissToast}
                  aria-label="Fechar notificação"
                  className="p-1 -m-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-sm font-semibold text-white truncate">{toastNotification.title}</p>
              <p className="text-xs text-zinc-300 leading-relaxed line-clamp-2">
                {toastNotification.preview}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-0.5">
            <button
              type="button"
              onClick={dismissToast}
              className="min-h-[34px] px-3 rounded-lg text-xs font-medium text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              Agora não
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveThreadId(toastNotification.threadId);
                dismissToast();
                onOpenThread(toastNotification.threadId);
              }}
              className="min-h-[34px] px-3.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold inline-flex items-center gap-1 transition-colors"
            >
              <span>Ver resposta</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
