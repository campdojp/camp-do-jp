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
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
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
import { CampJpLogo } from './CampJpLogo';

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

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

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
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const togglePhase = (phase: ReminderPhaseKey) => {
    setPhases((prev) => {
      if (prev.includes(phase)) {
        if (prev.length === 1) return prev;
        return prev.filter((p) => p !== phase);
      }
      return [...prev, phase];
    });
  };

  const selectedPhaseLabels = phases
    .map((p) => REMINDER_PHASE_OPTIONS.find((o) => o.key === p)?.shortLabel || p)
    .join(', ');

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
      setNotifFeedback(
        'Notificações ativadas neste aparelho! Você vai receber um alerta assim que a fase abrir.',
      );
      await showLocalVoteReminderNotification({
        title: 'CAMP JP · Alertas ativados!',
        body: 'Tudo certo! Vamos te avisar nas fases escolhidas para não perder nenhum voto.',
        url: '/chaveamento',
        tag: 'campjp-reminder-welcome',
      });
    } else if (result.permission === 'denied') {
      setNotifFeedback(
        'O navegador bloqueou as notificações. Libere no ícone de cadeado da barra de endereço quando quiser.',
      );
    } else {
      setNotifFeedback(
        'Este navegador não suporta alertas locais, mas seu e-mail já está garantido com segurança.',
      );
    }
  };

  const handleTestNotification = async () => {
    setTestingNotif(true);
    setNotifFeedback(null);
    const ok = await showLocalVoteReminderNotification({
      title: 'CAMP JP · Teste de alerta!',
      body: 'É assim que você será lembrado quando as Oitavas, Quartas, Semis e Final abrirem!',
      url: '/chaveamento',
      tag: 'campjp-reminder-test',
    });
    setTestingNotif(false);
    if (ok) {
      setNotifFeedback('Teste enviado! Confira na barra de notificações do celular ou computador.');
    } else {
      setNotifFeedback('Ative a permissão de notificações primeiro para testar.');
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
      <motion.div
        data-preserve-dark="true"
        initial={{ opacity: 0, y: 18, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 400, damping: 32 }}
        className="relative w-full max-w-[460px] max-h-[calc(100dvh-1.5rem)] my-auto flex flex-col rounded-3xl border border-amber-400/35 bg-gradient-to-b from-[#121117] via-[#0c0c11] to-[#08080b] text-zinc-100 shadow-[0_30px_90px_-18px_rgba(0,0,0,0.92),0_0_50px_-24px_rgba(250,204,21,0.42)] overflow-hidden"
      >
        {/* Top glowing signature bar */}
        <div className="h-[3px] shrink-0 w-full bg-gradient-to-r from-amber-600 via-yellow-300 to-amber-500" />

        {/* Ambient radial highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-44 rounded-full bg-amber-400/14 blur-3xl"
        />

        {/* Header with golden trophy emblem */}
        <div className="relative shrink-0 flex items-start justify-between gap-3 px-5 pt-5 pb-4 border-b border-zinc-800/80">
          <div className="flex items-center gap-3.5 min-w-0">
            <motion.div
              animate={{ rotate: [0, -3, 3, 0] }}
              transition={{ duration: 0.65, delay: 0.15 }}
              className="shrink-0"
            >
              <CampJpLogo size={46} />
            </motion.div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id="vote-reminder-title"
                  className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-white truncate"
                >
                  Central de Lembretes
                </h2>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5 leading-snug">
                Aviso direto de <span className="text-amber-300 font-medium">campdojp@gmail.com</span>{' '}
                e alerta no celular
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de lembrete"
            className="min-w-[42px] min-h-[42px] -mr-1.5 -mt-1 inline-flex items-center justify-center rounded-full border border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-white hover:border-zinc-600 transition-colors shrink-0"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Animated Segmented Switcher */}
        <div className="relative shrink-0 px-5 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl border border-zinc-800/90 bg-zinc-950/90">
            {([
              { id: 'email' as const, label: 'E-mail seguro', icon: Mail },
              { id: 'notifications' as const, label: 'Alerta no celular', icon: Bell },
            ]).map((item) => {
              const Icon = item.icon;
              const active = step === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStep(item.id)}
                  className={`relative min-h-[40px] rounded-xl px-3 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors z-10 ${
                    active ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="reminder-step-pill"
                      transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                      className="absolute inset-0 rounded-xl bg-gradient-to-b from-yellow-300 to-amber-400 shadow-[0_6px_18px_-6px_rgba(250,204,21,0.55)] -z-10"
                    />
                  )}
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                  {item.id === 'notifications' && notifPermission === 'granted' && (
                    <span
                      aria-label="Ativo"
                      className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-emerald-950' : 'bg-emerald-400'}`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="relative flex-1 min-h-0 px-5 py-5 overflow-y-auto overscroll-contain">
          <AnimatePresence mode="wait" initial={false}>
            {step === 'email' ? (
              <motion.form
                key="step-email"
                onSubmit={handleSubmitEmail}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                {status?.subscribed && !loadingStatus && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs text-emerald-100">
                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-bold">Lembrete ativo neste aparelho!</p>
                      <p className="text-emerald-200/80 leading-relaxed">
                        Ajuste suas fases abaixo, configure o alerta no celular ou cancele quando
                        quiser.
                      </p>
                    </div>
                  </div>
                )}

                {/* Email Input Card */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="reminder-email-input"
                    className="flex items-center justify-between text-xs font-semibold text-zinc-200"
                  >
                    <span>Seu e-mail</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                      <Lock className="w-3 h-3" />
                      AES-256
                    </span>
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
                          ? 'Opcional: deixe vazio para manter seu e-mail'
                          : 'voce@exemplo.com'
                      }
                      className="w-full min-h-[48px] pl-10 pr-4 rounded-2xl border border-zinc-700/90 bg-zinc-950/90 text-base sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20 transition-all"
                    />
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Criptografamos seu endereço antes de gravar — usado só para avisar a abertura
                    das votações.
                  </p>
                </div>

                {/* Phase Selection Grid */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-200">Fases que você quer acompanhar</span>
                    <span className="font-mono-tabular text-[11px] text-amber-300">
                      {phases.length}/4
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {REMINDER_PHASE_OPTIONS.map((item) => {
                      const active = phases.includes(item.key);
                      return (
                        <motion.button
                          key={item.key}
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          onClick={() => togglePhase(item.key)}
                          className={`min-h-[48px] px-3.5 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-2 transition-all ${
                            active
                              ? item.highlight
                                ? 'border-amber-300 bg-gradient-to-br from-amber-400/25 via-amber-400/12 to-zinc-950 text-amber-100 shadow-[0_6px_22px_-12px_rgba(250,204,21,0.75)]'
                                : 'border-amber-400/70 bg-amber-400/12 text-white'
                              : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-600'
                          }`}
                        >
                          <span className="text-xs font-bold truncate flex items-center gap-1.5">
                            {item.highlight && (
                              <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                            )}
                            {item.shortLabel}
                          </span>
                          <span
                            className={`w-5 h-5 rounded-lg flex items-center justify-center shrink-0 border transition-colors ${
                              active
                                ? 'bg-amber-400 border-amber-300 text-zinc-950'
                                : 'border-zinc-700 bg-zinc-900'
                            }`}
                          >
                            {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>

                {/* Follow-up Smart Reminder Box */}
                <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/80 p-3.5 space-y-3">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={followUpEnabled}
                      onChange={(e) => setFollowUpEnabled(e.target.checked)}
                      className="mt-0.5 w-4.5 h-4.5 accent-amber-400 rounded shrink-0"
                    />
                    <div className="space-y-0.5">
                      <span className="block text-xs font-bold text-zinc-100">
                        Segundo aviso se eu esquecer de votar
                      </span>
                      <span className="block text-[11px] text-zinc-400 leading-relaxed">
                        Mandamos mais um toque automático só se seu voto ainda não tiver entrado.
                      </span>
                    </div>
                  </label>

                  {followUpEnabled && (
                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-zinc-800/80 text-xs">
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
                            className={`min-h-[34px] min-w-[44px] px-2.5 rounded-xl text-[11px] font-mono-tabular font-bold border transition-all ${
                              followUpHours === hrs
                                ? 'border-amber-300 bg-amber-400 text-zinc-950 shadow-sm'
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
                  <div className="rounded-2xl border border-red-800/70 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200">
                    {error}
                  </div>
                )}

                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.98 }}
                  disabled={submitting}
                  className="w-full min-h-[50px] px-4 py-3 rounded-2xl bg-gradient-to-b from-yellow-300 to-amber-400 hover:from-yellow-200 hover:to-amber-300 text-zinc-950 font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-[0_12px_28px_-10px_rgba(250,204,21,0.55)] transition-all disabled:opacity-50"
                >
                  <ShieldCheck className="w-4.5 h-4.5" />
                  <span>
                    {submitting
                      ? 'Protegendo e salvando...'
                      : status?.subscribed
                        ? 'Salvar alterações e ver alertas'
                        : 'Ativar lembrete seguro'}
                  </span>
                </motion.button>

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
              </motion.form>
            ) : (
              <motion.div
                key="step-notifications"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                {status?.subscribed && (
                  <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-1">
                    <div className="flex items-center gap-2 text-emerald-300 font-bold text-xs">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>E-mail protegido e ativado!</span>
                    </div>
                    <p className="text-[11px] text-emerald-100/85 leading-relaxed">
                      Fases: <strong>{selectedPhaseLabels}</strong> · envio por{' '}
                      <strong>campdojp@gmail.com</strong>
                      {followUpEnabled ? ` (reenvio em ${followUpHours}h se não votar)` : ''}.
                    </p>
                  </div>
                )}

                {/* Realistic Mobile Push Notification Preview */}
                <div className="space-y-2">
                  <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-zinc-400 px-1">
                    Prévia da notificação no celular
                  </p>
                  <div className="rounded-2xl border border-amber-400/35 bg-gradient-to-br from-[#191920] to-[#101016] p-3.5 shadow-[0_14px_34px_-16px_rgba(0,0,0,0.85)] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <CampJpLogo size={26} />
                        <span className="font-display text-xs font-extrabold text-white truncate">
                          CAMP <span className="text-amber-300">JP</span>
                        </span>
                      </div>
                      <span className="font-mono-tabular text-[10px] text-zinc-400">agora</span>
                    </div>
                    <div className="pl-0.5 space-y-0.5">
                      <p className="text-xs font-bold text-white leading-snug">
                        Votação aberta · {REMINDER_PHASE_OPTIONS.find((o) => o.key === phases[0])?.shortLabel || 'Mata-Mata'}!
                      </p>
                      <p className="text-[11px] text-zinc-300 leading-relaxed">
                        As edits do duelo acabaram de entrar. Toque para assistir e registrar seu
                        voto secreto.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Permission Action Card */}
                <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/80 p-4 space-y-3 text-center">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                    <BellRing className="w-4 h-4 text-amber-300" />
                    <span>
                      {notifPermission === 'granted'
                        ? 'Alertas liberados neste aparelho'
                        : 'Ative o alerta direto neste dispositivo'}
                    </span>
                  </div>

                  {notifPermission === 'granted' ? (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      disabled={testingNotif}
                      onClick={() => void handleTestNotification()}
                      className="w-full min-h-[46px] rounded-2xl border border-amber-400/55 bg-amber-400/12 hover:bg-amber-400/20 text-amber-200 font-bold text-xs transition-colors"
                    >
                      {testingNotif ? 'Enviando teste...' : 'Enviar notificação de teste agora'}
                    </motion.button>
                  ) : (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={() => void handleEnableNotifications()}
                      className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-gradient-to-b from-yellow-300 to-amber-400 hover:from-yellow-200 hover:to-amber-300 text-zinc-950 font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_-10px_rgba(250,204,21,0.55)] transition-all"
                    >
                      <Smartphone className="w-4.5 h-4.5" />
                      <span>Ativar notificações no celular</span>
                    </motion.button>
                  )}

                  {notifFeedback && (
                    <p className="text-xs text-amber-200 leading-relaxed pt-0.5">{notifFeedback}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full min-h-[44px] rounded-2xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-100 text-xs font-semibold transition-colors"
                >
                  Tudo pronto, voltar ao site
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
