import { BellRing, CheckCircle2, Mail, RefreshCw, Send, ShieldCheck, AlertTriangle } from 'lucide-react';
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
  lastError?: string | null;
}

interface TestEmailResponse {
  ok: boolean;
  provider: string | null;
  fromAddress: string;
  to: string;
}

type TestPhase = 'round_of_16' | 'quarterfinals' | 'semifinals' | 'final';
type TestKind = 'initial' | 'followup';

const TEST_PHASES: Array<{ id: TestPhase; label: string }> = [
  { id: 'round_of_16', label: 'Oitavas' },
  { id: 'quarterfinals', label: 'Quartas' },
  { id: 'semifinals', label: 'Semis' },
  { id: 'final', label: 'Final' },
];

export function AdminReminderCard() {
  const [stats, setStats] = useState<ReminderStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [testingAll, setTestingAll] = useState(false);
  const [testPhase, setTestPhase] = useState<TestPhase>('round_of_16');
  const [testKind, setTestKind] = useState<TestKind>('initial');
  const [testTo, setTestTo] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(
    null,
  );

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
        setFeedback({
          kind: 'warn',
          text: `Há ${summary.pendingCount} lembrete(s) pendente(s), mas nenhum provedor de e-mail está configurado neste ambiente (configure BREVO_API_KEY + EMAIL_FROM na Vercel e faça Redeploy).`,
        });
      } else if (summary.failed > 0 && summary.lastError) {
        setFeedback({
          kind: 'err',
          text: `Enviados: ${summary.sent} · Falhas: ${summary.failed}. Motivo: ${summary.lastError}`,
        });
      } else if (summary.openContests === 0) {
        setFeedback({
          kind: 'warn',
          text: 'Não há confrontos abertos agora para disparar lembretes em massa. Use o campo "Enviar E-mail de Teste" abaixo para validar a chegada no seu e-mail!',
        });
      } else {
        setFeedback({
          kind: 'ok',
          text: `Disparo concluído (${summary.provider}): ${summary.sent} enviados (${summary.followupSent} reenvios), ${summary.skippedAlreadyVoted} já votaram, ${summary.failed} falhas.`,
        });
      }
      await loadStats();
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Falha ao disparar lembretes.',
      });
    } finally {
      setDispatching(false);
    }
  };

  const sendSingleTest = async (phase: TestPhase, kind: TestKind) => {
    const res = await adminAuthFetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'send-test-reminder',
        to: testTo.trim(),
        phase,
        kind,
      }),
    });
    return parseApiJson<TestEmailResponse>(res, 'Falha ao enviar e-mail de teste.');
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestingEmail(true);
    setFeedback(null);
    try {
      const data = await sendSingleTest(testPhase, testKind);
      const pLabel = TEST_PHASES.find((p) => p.id === testPhase)?.label || testPhase;
      setFeedback({
        kind: 'ok',
        text: `Teste enviado (${pLabel}${testKind === 'followup' ? ' · Reenvio' : ''}) via ${data.provider || 'provedor'} para ${data.to}. Confira a caixa de entrada e spam/promoções.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível enviar o e-mail de teste.',
      });
    } finally {
      setTestingEmail(false);
    }
  };

  const handleSendAllPhaseTests = async () => {
    setTestingAll(true);
    setFeedback(null);
    const sequence: Array<{ phase: TestPhase; kind: TestKind; name: string }> = [
      { phase: 'round_of_16', kind: 'initial', name: 'Oitavas' },
      { phase: 'quarterfinals', kind: 'initial', name: 'Quartas' },
      { phase: 'semifinals', kind: 'initial', name: 'Semis' },
      { phase: 'final', kind: 'initial', name: 'Final' },
      { phase: 'final', kind: 'followup', name: 'Lembrete' },
    ];
    let okCount = 0;
    let lastErr = '';
    for (const step of sequence) {
      try {
        await sendSingleTest(step.phase, step.kind);
        okCount += 1;
      } catch (err) {
        lastErr = `${step.name}: ${err instanceof Error ? err.message : 'erro'}`;
      }
    }
    setTestingAll(false);
    if (okCount === sequence.length) {
      setFeedback({
        kind: 'ok',
        text: `Os ${okCount} e-mails de teste foram enviados (Oitavas, Quartas, Semis, Final e Lembrete).`,
      });
    } else {
      setFeedback({
        kind: okCount > 0 ? 'warn' : 'err',
        text: `${okCount}/${sequence.length} enviados. ${lastErr}`,
      });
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
            <h3 className="font-display text-sm sm:text-base font-bold text-white">
              Lembretes por E-mail (Criptografados)
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Endereços protegidos com AES-256 · Remetente:{' '}
              <span className="text-zinc-200 font-mono-tabular">
                {stats?.fromAddress || 'campdojp@gmail.com'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

      {/* Real test email sender with per-phase selector */}
      <form
        onSubmit={handleSendTestEmail}
        className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-zinc-200">
            Testar chegada do e-mail por fase
          </p>
          <div className="inline-flex items-center p-0.5 rounded-lg border border-zinc-800 bg-[#08080b] text-[11px]">
            <button
              type="button"
              onClick={() => setTestKind('initial')}
              className={`min-h-[28px] px-2.5 rounded-md font-semibold transition-colors ${
                testKind === 'initial'
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Abertura
            </button>
            <button
              type="button"
              onClick={() => setTestKind('followup')}
              className={`min-h-[28px] px-2.5 rounded-md font-semibold transition-colors ${
                testKind === 'followup'
                  ? 'bg-amber-400 text-zinc-950'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Lembrete
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {TEST_PHASES.map((ph) => {
            const active = testPhase === ph.id;
            return (
              <button
                key={ph.id}
                type="button"
                onClick={() => setTestPhase(ph.id)}
                className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold transition-colors ${
                  active
                    ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                    : 'border-zinc-800 bg-[#0b0b10] text-zinc-400 hover:text-white hover:border-zinc-700'
                }`}
              >
                {ph.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="email"
            value={testTo}
            onChange={(e) => setTestTo(e.target.value)}
            placeholder="Deixe vazio para enviar ao seu e-mail admin"
            className="flex-1 min-h-[42px] px-3 rounded-lg border border-zinc-700 bg-[#08080b] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
          />
          <button
            type="submit"
            disabled={testingEmail || testingAll}
            className="min-h-[42px] px-4 py-2 rounded-lg border border-amber-400/50 bg-amber-400/12 hover:bg-amber-400/22 text-amber-200 font-semibold text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>{testingEmail ? 'Enviando...' : 'Testar fase'}</span>
          </button>
          <button
            type="button"
            disabled={testingEmail || testingAll}
            onClick={() => void handleSendAllPhaseTests()}
            className="min-h-[42px] px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{testingAll ? 'Enviando 5...' : 'Testar todas (5)'}</span>
          </button>
        </div>
      </form>

      <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span>
          Envio automático sem cron: dispara na hora em que você abre uma votação, quando alguém se
          inscreve com fase aberta e automaticamente em segundo plano para reenviar a quem ainda
          não votou. Nenhum e-mail é exibido neste painel.
        </span>
      </div>

      {feedback && (
        <div
          className={`rounded-sm border px-3 py-2.5 text-xs leading-relaxed flex items-start gap-2 ${
            feedback.kind === 'ok'
              ? 'border-emerald-700/60 bg-emerald-950/25 text-emerald-100'
              : feedback.kind === 'err'
                ? 'border-red-800/70 bg-red-950/30 text-red-100'
                : 'border-amber-400/40 bg-amber-950/20 text-amber-100'
          }`}
        >
          {feedback.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                feedback.kind === 'err' ? 'text-red-400' : 'text-amber-300'
              }`}
            />
          )}
          <span className="break-words">{feedback.text}</span>
        </div>
      )}
    </div>
  );
}
