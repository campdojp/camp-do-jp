import { BellRing, Mail, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { adminAuthFetch } from '../../lib/firebase';
import { parseApiJson } from '../../lib/apiResponse';

interface ReminderStats {
  activeSubscribers: number;
  totalDeliveries: number;
  initialDeliveries: number;
  followupDeliveries: number;
  lastSentAt: string | null;
  providerConfigured: boolean;
  provider: 'resend' | 'brevo' | 'gmail' | null;
  fromAddress: string;
}

interface DispatchSummary {
  ok: boolean;
  providerConfigured: boolean;
  provider: string | null;
  openContests: number;
  activeSubscribers: number;
  pendingCount: number;
  sent: number;
  followupSent: number;
  skippedAlreadyVoted: number;
  failed: number;
}

export function AdminReminderCard() {
  const [stats, setStats] = useState<ReminderStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminAuthFetch('/api/admin?view=reminder-stats', {
        method: 'GET',
        cache: 'no-store',
      });
      const data = await parseApiJson<ReminderStats>(res, 'Erro ao ler estatísticas de lembretes.');
      setStats(data);
    } catch {
      // Silent ignore on initial load
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const handleDispatchNow = async () => {
    setDispatching(true);
    setFeedback(null);
    try {
      const res = await adminAuthFetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'dispatch-reminders', dryRun: false }),
      });
      const summary = await parseApiJson<DispatchSummary>(res, 'Erro ao disparar lembretes.');
      if (!summary.providerConfigured) {
        setFeedback(
          `Há ${summary.pendingCount} lembrete(s) pendente(s), mas falta configurar o provedor de e-mail na Vercel (GMAIL_USER + GMAIL_APP_PASSWORD, RESEND_API_KEY ou BREVO_API_KEY).`,
        );
      } else {
        setFeedback(
          `Disparo concluído (${summary.provider}): ${summary.sent} enviados (${summary.followupSent} reenvios), ${summary.skippedAlreadyVoted} já votaram, ${summary.failed} falhas.`,
        );
      }
      await loadStats();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Falha ao disparar lembretes.');
    } finally {
      setDispatching(false);
    }
  };

  const providerLabel =
    stats?.provider === 'resend'
      ? 'Resend API'
      : stats?.provider === 'brevo'
        ? 'Brevo API'
        : stats?.provider === 'gmail'
          ? 'Gmail SMTP'
          : 'Pendente (configurar chave)';

  return (
    <div className="rounded-sm border border-amber-400/25 bg-[#0c0c10] p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-sm bg-amber-400/12 border border-amber-400/35 flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4 text-amber-300" />
          </div>
          <div>
            <h3 className="font-display text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <span>Lembretes por E-mail (Criptografados)</span>
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Endereços protegidos com AES-256 · Remetente:{' '}
              <span className="text-zinc-200 font-mono-tabular">
                {stats?.fromAddress || 'campdojp@gmail.com'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadStats()}
            className="min-h-[40px] px-3 py-2 rounded-sm border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-200 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            disabled={dispatching}
            onClick={() => void handleDispatchNow()}
            className="min-h-[40px] px-3.5 py-2 rounded-sm bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{dispatching ? 'Enviando...' : 'Disparar Agora'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        <div className="rounded-sm border border-zinc-800 bg-zinc-950/70 p-3">
          <p className="text-[11px] text-zinc-500">Inscritos ativos</p>
          <p className="font-mono-tabular text-lg font-bold text-white mt-0.5">
            {stats?.activeSubscribers ?? '—'}
          </p>
        </div>
        <div className="rounded-sm border border-zinc-800 bg-zinc-950/70 p-3">
          <p className="text-[11px] text-zinc-500">Avisos enviados</p>
          <p className="font-mono-tabular text-lg font-bold text-amber-300 mt-0.5">
            {stats?.initialDeliveries ?? '—'}
          </p>
        </div>
        <div className="rounded-sm border border-zinc-800 bg-zinc-950/70 p-3">
          <p className="text-[11px] text-zinc-500">Reenvios (não votou)</p>
          <p className="font-mono-tabular text-lg font-bold text-zinc-200 mt-0.5">
            {stats?.followupDeliveries ?? '—'}
          </p>
        </div>
        <div className="rounded-sm border border-zinc-800 bg-zinc-950/70 p-3">
          <p className="text-[11px] text-zinc-500 inline-flex items-center gap-1">
            <Mail className="w-3 h-3" /> Provedor
          </p>
          <p
            className={`text-xs font-semibold mt-1.5 truncate ${
              stats?.providerConfigured ? 'text-emerald-400' : 'text-amber-300'
            }`}
          >
            {providerLabel}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span>
          Envio automático sem cron: dispara na hora em que você abre uma votação, quando alguém se
          inscreve com fase aberta e automaticamente em segundo plano para reenviar a quem ainda
          não votou. Nenhum e-mail é exibido neste painel.
        </span>
      </div>

      {feedback && (
        <div className="rounded-sm border border-amber-400/40 bg-amber-950/20 px-3 py-2.5 text-xs text-amber-100 leading-relaxed">
          {feedback}
        </div>
      )}
    </div>
  );
}
