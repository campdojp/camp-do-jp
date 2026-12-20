import {
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Lock,
  Mail,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  REMINDER_PHASE_OPTIONS,
  type ReminderClientStatus,
  type ReminderPhaseKey,
  fetchReminderStatus,
  getBrowserNotificationSupport,
  readLocalReminderPrefs,
  requestBrowserNotificationPermission,
  showLocalVoteReminderNotification,
  subscribeVoteReminder,
  unsubscribeVoteReminder,
  updateVoteReminderPreferences,
  writeLocalReminderPrefs,
} from '../services/reminderService';

interface VoteReminderModalProps {
  open: boolean;
  onClose: () => void;
}

type ModalStep = 'email' | 'notifications';

export function VoteReminderModal({ open, onClose }: VoteReminderModalProps) {
  const [step, setStep] = useState<ModalStep>('email');
  const [email, setEmail] = useState('');
  const [phases, setPhases] = useState<ReminderPhaseKey[]>(() => readLocalReminderPrefs().phases);
  const [followUpEnabled, setFollowUpEnabled] = useState<boolean>(
    () => readLocalReminderPrefs().followUpEnabled,
  );
  const [followUpHours, setFollowUpHours] = useState<number>(
    () => readLocalReminderPrefs().followUpHours,
  );
  const [status, setStatus] = useState<ReminderClientStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () => getBrowserNotificationSupport().permission,
  );
  const [testingNotif, setTestingNotif] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotifFeedback(null);
    setNotifPermission(getBrowserNotificationSupport().permission);
    let active = true;
    setLoadingStatus(true);
    fetchReminderStatus()
      .then((res) => {
        if (!active) return;
        setStatus(res);
        if (res.subscribed) {
          setPhases(res.phases);
          setFollowUpEnabled(res.followUpEnabled);
          setFollowUpHours(res.followUpHours);
          writeLocalReminderPrefs({
            ...readLocalReminderPrefs(),
            phases: res.phases,
            followUpEnabled: res.followUpEnabled,
            followUpHours: res.followUpHours,
          });
        }
      })
      .catch(() => {
        // Silent fallback to local prefs
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const togglePhase = (phase: ReminderPhaseKey) => {
    setPhases((prev) => {
      if (prev.includes(phase)) {
        if (prev.length === 1) return prev; // Keep at least 1 phase selected
        return prev.filter((p) => p !== phase);
      }
      return [...prev, phase];
    });
  };

  const handleSubmitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = email.trim();
    if (!trimmed && status?.subscribed) {
      setSubmitting(true);
      try {
        const saved = await updateVoteReminderPreferences({
          phases,
          followUpEnabled,
          followUpHours,
        });
        setStatus(saved);
        setStep('notifications');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao atualizar preferências.');
      } finally {
        setSubmitting(false);
      }
      return;
    }
    if (!trimmed || !trimmed.includes('@')) {
      setError('Digite um e-mail válido para receber os avisos.');
      return;
    }
    setSubmitting(true);
    try {
      const saved = await subscribeVoteReminder({
        email: trimmed,
        phases,
        followUpEnabled,
        followUpHours,
      });
      setStatus(saved);
      setEmail('');
      setStep('notifications');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar seu lembrete.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnableNotifications = async () => {
    setNotifFeedback(null);
    const result = await requestBrowserNotificationPermission();
    setNotifPermission(result.permission);
    if (result.granted) {
      setNotifFeedback('Notificações ativadas neste dispositivo! Vamos te avisar quando a votação abrir.');
      await showLocalVoteReminderNotification({
        title: 'Lembretes do CAMP JP ativados',
        body: 'Tudo certo! Você será avisado nas fases escolhidas para não perder nenhum voto.',
        url: '/chaveamento',
        tag: 'campjp-reminder-welcome',
      });
    } else if (result.permission === 'denied') {
      setNotifFeedback(
        'As notificações foram bloqueadas pelo navegador. Você pode liberar nas configurações do site quando quiser.',
      );
    } else {
      setNotifFeedback('Seu navegador não suporta notificações push locais, mas seu e-mail já está garantido.');
    }
  };

  const handleTestNotification = async () => {
    setTestingNotif(true);
    setNotifFeedback(null);
    const ok = await showLocalVoteReminderNotification({
      title: 'Teste de alerta · CAMP JP',
      body: 'É assim que você será lembrado quando as Oitavas, Quartas, Semis e Final abrirem!',
      url: '/chaveamento',
      tag: 'campjp-reminder-test',
    });
    setTestingNotif(false);
    if (ok) {
      setNotifFeedback('Notificação de teste enviada! Olhe na barra do celular ou do computador.');
    } else {
      setNotifFeedback('Ative a permissão de notificações primeiro para receber o teste.');
    }
  };

  const handleUnsubscribe = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await unsubscribeVoteReminder();
      setStatus((prev) => (prev ? { ...prev, subscribed: false } : null));
      setStep('email');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cancelar lembrete.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vote-reminder-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[75] min-h-[100dvh] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
    >
      <div
        data-preserve-dark="true"
        className="relative w-full max-w-md my-auto rounded-2xl border border-amber-400/25 bg-[#0b0b0f] text-zinc-100 shadow-[0_24px_80px_-20px_rgba(245,158,11,0.28)] overflow-hidden"
      >
        {/* Top Accent Line */}
        <div className="h-1 w-full bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-600" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4 border-b border-zinc-800/80">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-400/12 border border-amber-400/35 flex items-center justify-center shrink-0">
              {step === 'email' ? (
                <BellRing className="w-5 h-5 text-amber-300" />
              ) : (
                <Smartphone className="w-5 h-5 text-amber-300" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="vote-reminder-title"
                className="font-display text-lg font-bold tracking-tight text-white"
              >
                {step === 'email' ? 'Me lembre de votar' : 'Notificações no celular'}
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                {step === 'email'
                  ? 'Enviado automaticamente por campdojp@gmail.com'
                  : 'Passo final: receba alerta direto na tela do aparelho'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de lembrete"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-2 gap-2 px-5 pt-4">
          <button
            type="button"
            onClick={() => setStep('email')}
            className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border ${
              step === 'email'
                ? 'border-amber-400/60 bg-amber-400/12 text-amber-200'
                : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>1. E-mail seguro</span>
          </button>
          <button
            type="button"
            onClick={() => setStep('notifications')}
            className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border ${
              step === 'notifications'
                ? 'border-amber-400/60 bg-amber-400/12 text-amber-200'
                : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>2. Alertas no celular</span>
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-5 max-h-[calc(100dvh-13rem)] overflow-y-auto space-y-4">
          {step === 'email' ? (
            <form onSubmit={handleSubmitEmail} className="space-y-4">
              {status?.subscribed && !loadingStatus && (
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-950/30 p-3 text-xs text-emerald-100">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">Seu e-mail já está cadastrado neste aparelho.</p>
                    <p className="text-emerald-200/80">
                      Você pode atualizar as fases abaixo, ativar alertas no celular ou cancelar.
                    </p>
                  </div>
                </div>
              )}

              {/* Email input */}
              <div className="space-y-1.5">
                <label
                  htmlFor="reminder-email-input"
                  className="block text-xs font-semibold text-zinc-200"
                >
                  Seu e-mail para receber o convite de votação
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reminder-email-input"
                    type="email"
                    required={!status?.subscribed}
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={
                      status?.subscribed
                        ? 'Opcional: deixe vazio para manter seu e-mail atual'
                        : 'voce@exemplo.com'
                    }
                    className="w-full min-h-[48px] pl-10 pr-4 rounded-xl border border-zinc-700/90 bg-zinc-950 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20 transition-all"
                  />
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-300/90 pt-0.5">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Criptografado com AES-256 — nem o banco expõe seu e-mail.</span>
                </div>
              </div>

              {/* Phase selection */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-zinc-200">
                  Quais fases você quer ser lembrado?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {REMINDER_PHASE_OPTIONS.map((item) => {
                    const active = phases.includes(item.key);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => togglePhase(item.key)}
                        className={`min-h-[46px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-all ${
                          active
                            ? item.highlight
                              ? 'border-amber-400 bg-amber-400/18 text-amber-100 shadow-[inset_0_0_0_1px_rgba(251,191,36,0.2)]'
                              : 'border-amber-400/60 bg-amber-400/10 text-white'
                            : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-600'
                        }`}
                      >
                        <span className="text-xs font-semibold truncate flex items-center gap-1.5">
                          {item.highlight && <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                          {item.shortLabel}
                        </span>
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                            active
                              ? 'bg-amber-400 border-amber-300 text-zinc-950'
                              : 'border-zinc-700 bg-zinc-900'
                          }`}
                        >
                          {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Follow-up toggle */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-2.5">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={followUpEnabled}
                    onChange={(e) => setFollowUpEnabled(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-amber-400 rounded shrink-0"
                  />
                  <div className="space-y-0.5">
                    <span className="block text-xs font-semibold text-zinc-100">
                      Lembrar de novo se eu esquecer de votar
                    </span>
                    <span className="block text-[11px] text-zinc-400 leading-relaxed">
                      Se você ainda não tiver votado, enviamos um segundo aviso automático mais tarde.
                    </span>
                  </div>
                </label>

                {followUpEnabled && (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/80 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-zinc-400">
                      <Clock className="w-3.5 h-3.5 text-amber-400" />
                      Reenviar após:
                    </span>
                    <div className="flex items-center gap-1.5">
                      {[2, 3, 6].map((hrs) => (
                        <button
                          key={hrs}
                          type="button"
                          onClick={() => setFollowUpHours(hrs)}
                          className={`min-h-[32px] min-w-[42px] px-2.5 rounded-lg text-[11px] font-mono-tabular font-bold border transition-colors ${
                            followUpHours === hrs
                              ? 'border-amber-400 bg-amber-400 text-zinc-950'
                              : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500'
                          }`}
                        >
                          {hrs}h
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {error && (
                <div className="rounded-xl border border-red-800/70 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-200">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-[0.99] text-zinc-950 font-bold text-sm inline-flex items-center justify-center gap-2 transition-all disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'Criptografando e salvando...'
                    : status?.subscribed
                      ? 'Atualizar lembrete seguro'
                      : 'Ativar lembrete por e-mail'}
                </span>
              </button>

              {status?.subscribed && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleUnsubscribe()}
                  className="w-full min-h-[40px] text-xs font-medium text-zinc-400 hover:text-red-300 transition-colors"
                >
                  Cancelar meus lembretes por e-mail
                </button>
              )}
            </form>
          ) : (
            <div className="space-y-4">
              {status?.subscribed && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>E-mail protegido e ativado!</span>
                  </div>
                  <p className="text-xs text-emerald-100/85 leading-relaxed">
                    Quando{' '}
                    {phases
                      .map((p) => REMINDER_PHASE_OPTIONS.find((o) => o.key === p)?.shortLabel || p)
                      .join(', ')}{' '}
                    abrirem, enviamos o convite direto de <strong>campdojp@gmail.com</strong>.
                    {followUpEnabled
                      ? ` Se você ainda não votar em ${followUpHours}h, mandamos um lembrete extra.`
                      : ''}
                  </p>
                </div>
              )}

              <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4 space-y-3 text-center">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-400/12 border border-amber-400/35 flex items-center justify-center">
                  <BellRing className="w-6 h-6 text-amber-300" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-display text-base font-bold text-white">
                    Receber aviso direto no celular?
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Ative as notificações do navegador para que o próprio site te alerte assim que
                    uma nova votação abrir.
                  </p>
                </div>

                {notifPermission === 'granted' ? (
                  <div className="space-y-2.5 pt-1">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Notificações ativadas neste aparelho</span>
                    </div>
                    <button
                      type="button"
                      disabled={testingNotif}
                      onClick={() => void handleTestNotification()}
                      className="w-full min-h-[44px] rounded-xl border border-amber-400/50 bg-amber-400/10 hover:bg-amber-400/20 text-amber-200 font-semibold text-xs transition-colors"
                    >
                      {testingNotif ? 'Enviando teste...' : 'Enviar teste de notificação agora'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleEnableNotifications()}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>Ativar notificações no celular</span>
                  </button>
                )}

                {notifFeedback && (
                  <p className="text-xs text-amber-200/90 leading-relaxed pt-1">{notifFeedback}</p>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-100 text-xs font-semibold transition-colors"
              >
                Tudo pronto, voltar ao site
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
