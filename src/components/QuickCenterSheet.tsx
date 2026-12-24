import {
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Lock,
  Mail,
  MessageSquarePlus,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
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
import type { Group, Matchup, Participant } from '../types/championship';
import { CampJpLogo } from './CampJpLogo';
import { FanPassportTab } from './FanPassportTab';
import { FeedbackDrawerPanel } from './chat/FeedbackDrawerPanel';

export type QuickCenterTab = 'alerts' | 'feedback' | 'passport';

interface QuickCenterSheetProps {
  isAdmin?: boolean;
  defaultAuthor?: string;
  groups?: Group[];
  matchups?: Matchup[];
  participants?: Participant[];
}

/**
 * Central compacta estilo app de celular para Alertas, Feedback e Passaporte do Fã.
 * Fica recolhida num botão discreto no canto inferior para não poluir as páginas.
 */
export function QuickCenterSheet({
  isAdmin = false,
  defaultAuthor = '',
  groups = [],
  matchups = [],
  participants = [],
}: QuickCenterSheetProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<QuickCenterTab>('alerts');
  const [unreadFeedback, setUnreadFeedback] = useState(0);

  // Reminder state
  const [email, setEmail] = useState('');
  const [phases, setPhases] = useState<ReminderPhaseKey[]>(() => readLocalReminderPrefs().phases);
  const [followUpEnabled, setFollowUpEnabled] = useState<boolean>(
    () => readLocalReminderPrefs().followUpEnabled,
  );
  const [followUpHours, setFollowUpHours] = useState<number>(
    () => readLocalReminderPrefs().followUpHours,
  );
  const [status, setStatus] = useState<ReminderClientStatus | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () => getBrowserNotificationSupport().permission,
  );
  const [testingNotif, setTestingNotif] = useState(false);

  useEffect(() => {
    const onOpenReminder = () => {
      setTab('alerts');
      setOpen(true);
    };
    const onOpenFeedback = () => {
      setTab('feedback');
      setOpen(true);
    };
    const onOpenPassport = () => {
      setTab('passport');
      setOpen(true);
    };
    const onOpenCenter = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab?: QuickCenterTab }>).detail;
      setTab(
        detail?.tab === 'feedback'
          ? 'feedback'
          : detail?.tab === 'passport'
            ? 'passport'
            : 'alerts',
      );
      setOpen(true);
    };
    window.addEventListener('campjp:open-reminder', onOpenReminder);
    window.addEventListener('campjp:open-feedback', onOpenFeedback);
    window.addEventListener('campjp:open-passport', onOpenPassport);
    window.addEventListener('campjp:open-quick-center', onOpenCenter);
    return () => {
      window.removeEventListener('campjp:open-reminder', onOpenReminder);
      window.removeEventListener('campjp:open-feedback', onOpenFeedback);
      window.removeEventListener('campjp:open-passport', onOpenPassport);
      window.removeEventListener('campjp:open-quick-center', onOpenCenter);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSavedBanner(null);
    setNotifFeedback(null);
    setNotifPermission(getBrowserNotificationSupport().permission);
    let active = true;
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
        // Fallback silencioso para preferências locais
      });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const togglePhase = (phase: ReminderPhaseKey) => {
    setPhases((prev) => {
      if (prev.includes(phase)) {
        if (prev.length === 1) return prev;
        return prev.filter((p) => p !== phase);
      }
      return [...prev, phase];
    });
  };

  const handleSubmitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedBanner(null);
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
        setSavedBanner('Preferências atualizadas com sucesso!');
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
      setSavedBanner('Lembrete ativado! Avisamos por campdojp@gmail.com.');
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
      setNotifFeedback('Notificações ativadas neste aparelho!');
      await showLocalVoteReminderNotification({
        title: 'CAMP JP · Alertas ativados!',
        body: 'Vamos te avisar assim que a próxima fase abrir.',
        url: '/chaveamento',
        tag: 'campjp-reminder-welcome',
      });
    } else if (result.permission === 'denied') {
      setNotifFeedback(
        'Bloqueado pelo navegador. Libere no ícone de cadeado da barra de endereço.',
      );
    } else {
      setNotifFeedback('Este navegador não suporta alertas locais, mas seu e-mail funciona.');
    }
  };

  const handleTestNotification = async () => {
    setTestingNotif(true);
    setNotifFeedback(null);
    const ok = await showLocalVoteReminderNotification({
      title: 'CAMP JP · Teste de alerta',
      body: 'Assim você será avisado quando as votações do Mata-Mata abrirem!',
      url: '/chaveamento',
      tag: 'campjp-reminder-test',
    });
    setTestingNotif(false);
    setNotifFeedback(
      ok
        ? 'Teste enviado! Confira a barra de notificações.'
        : 'Ative a permissão de notificações primeiro.',
    );
  };

  const handleUnsubscribe = async () => {
    setSubmitting(true);
    setError(null);
    setSavedBanner(null);
    try {
      await unsubscribeVoteReminder();
      setStatus((prev) => (prev ? { ...prev, subscribed: false } : null));
      setSavedBanner('Lembretes por e-mail cancelados.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cancelar lembrete.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {/* Discreet mobile-app-style floating launcher button (non-intrusive on mobile) */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Abrir central de alertas, feedback e passaporte"
        title="Central CAMP JP"
        className="fixed right-2.5 sm:right-5 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-5 z-40 h-10 w-10 sm:w-auto sm:h-11 sm:px-3.5 rounded-full border border-amber-400/35 sm:border-amber-400/45 bg-[#0e0e13]/95 hover:bg-[#16161e] sm:backdrop-blur-sm text-zinc-100 shadow-[0_10px_26px_-8px_rgba(0,0,0,0.85)] inline-flex items-center justify-center gap-2 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
      >
        <Bell className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="text-[11px] font-bold tracking-tight hidden sm:inline whitespace-nowrap">
          Central
        </span>
        {isAdmin && unreadFeedback > 0 && (
          <span className="absolute -top-1 -right-1 sm:static min-w-[17px] h-[17px] px-1 rounded-full bg-amber-400 text-zinc-950 font-mono-tabular text-[10px] font-extrabold inline-flex items-center justify-center shadow">
            {unreadFeedback > 9 ? '9+' : unreadFeedback}
          </span>
        )}
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                role="dialog"
                aria-modal="true"
                aria-label="Central de Alertas e Feedback"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setOpen(false);
                }}
                className="fixed inset-0 z-[78] bg-black/84 sm:backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
              >
                <motion.div
                  data-preserve-dark="true"
                  initial={{ opacity: 0, y: 14, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.97 }}
                  transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                  className="w-full max-w-[460px] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col rounded-2xl border border-zinc-800 bg-[#0c0c11] text-zinc-100 shadow-[0_28px_80px_-14px_rgba(0,0,0,0.94)] overflow-hidden"
                >
                  {/* Top glowing hairline */}
                  <div className="h-[2px] shrink-0 w-full bg-gradient-to-r from-transparent via-amber-400/80 to-transparent" />

                  {/* Modal header */}
                  <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800/80 flex items-center justify-between gap-3 shrink-0 bg-[#101017]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CampJpLogo size={30} showShadow={false} />
                      <div className="min-w-0">
                        <p className="font-display text-sm font-extrabold text-white truncate">
                          {tab === 'alerts'
                            ? 'Alertas do Torneio'
                            : tab === 'passport'
                              ? 'Passaporte do Fã'
                              : 'Enviar Feedback'}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {tab === 'alerts'
                            ? 'Notificação no aparelho ou e-mail'
                            : tab === 'passport'
                              ? 'Seus votos, Oráculo e favoritos'
                              : 'Recado direto para a organização'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpen(false)}
                      aria-label="Fechar central"
                      className="w-9 h-9 rounded-full border border-zinc-800 bg-zinc-900/80 hover:border-zinc-600 text-zinc-400 hover:text-white inline-flex items-center justify-center shrink-0 transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Clean segmented tab switcher */}
                  <div className="px-4 sm:px-5 pt-3 pb-2 shrink-0 bg-[#0d0d13]">
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl border border-zinc-800 bg-zinc-950/90">
                      <button
                        type="button"
                        onClick={() => setTab('alerts')}
                        className={`relative min-h-[38px] rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors z-10 ${
                          tab === 'alerts' ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {tab === 'alerts' && (
                          <motion.span
                            layoutId="quick-center-tab"
                            transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                            className="absolute inset-0 rounded-xl bg-amber-400 -z-10"
                          />
                        )}
                        <BellRing className="w-3.5 h-3.5 shrink-0" />
                        <span>Alertas</span>
                        {notifPermission === 'granted' && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              tab === 'alerts' ? 'bg-emerald-950' : 'bg-emerald-400'
                            }`}
                          />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('passport')}
                        className={`relative min-h-[38px] rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors z-10 ${
                          tab === 'passport' ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {tab === 'passport' && (
                          <motion.span
                            layoutId="quick-center-tab"
                            transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                            className="absolute inset-0 rounded-xl bg-amber-400 -z-10"
                          />
                        )}
                        <Compass className="w-3.5 h-3.5 shrink-0" />
                        <span>Passaporte</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('feedback')}
                        className={`relative min-h-[38px] rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors z-10 ${
                          tab === 'feedback' ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {tab === 'feedback' && (
                          <motion.span
                            layoutId="quick-center-tab"
                            transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                            className="absolute inset-0 rounded-xl bg-amber-400 -z-10"
                          />
                        )}
                        <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" />
                        <span>Feedback</span>
                        {isAdmin && unreadFeedback > 0 && (
                          <span
                            className={`font-mono-tabular text-[10px] px-1 rounded-full ${
                              tab === 'feedback'
                                ? 'bg-zinc-950 text-amber-300'
                                : 'bg-amber-400 text-zinc-950'
                            }`}
                          >
                            {unreadFeedback}
                          </span>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Animated Body */}
                  <AnimatePresence mode="wait" initial={false}>
                  {tab === 'passport' ? (
                    <motion.div
                      key="qc-passport"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.14 }}
                      className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4"
                    >
                      <FanPassportTab
                        groups={groups}
                        matchups={matchups}
                        participants={participants}
                        onClose={() => setOpen(false)}
                      />
                    </motion.div>
                  ) : tab === 'feedback' ? (
                    <motion.div
                      key="qc-feedback"
                      initial={{ opacity: 0, x: 10 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -10 }}
                      transition={{ duration: 0.14 }}
                      className="flex-1 min-h-[320px] flex flex-col overflow-hidden px-4 py-3"
                    >
                      <FeedbackDrawerPanel
                        embedded
                        isAdmin={isAdmin}
                        defaultAuthor={defaultAuthor}
                        onUnreadChange={setUnreadFeedback}
                      />
                    </motion.div>
                  ) : (
                    <motion.div
                      key="qc-alerts"
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 8 }}
                      transition={{ duration: 0.14 }}
                      className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-4"
                    >
                      {/* Push Notification compact card */}
                      <div className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-xs font-bold text-white">
                            <Smartphone className="w-4 h-4 text-amber-400 shrink-0" />
                            <span>Alerta neste aparelho</span>
                          </span>
                          <span
                            className={`text-[10px] font-mono-tabular font-semibold px-2 py-0.5 rounded-full border ${
                              notifPermission === 'granted'
                                ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300'
                                : 'border-zinc-700 bg-zinc-900 text-zinc-400'
                            }`}
                          >
                            {notifPermission === 'granted' ? 'Ativo' : 'Opcional'}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-relaxed">
                          Receba um aviso discreto com a logo do troféu quando a fase abrir.
                        </p>
                        {notifPermission === 'granted' ? (
                          <button
                            type="button"
                            disabled={testingNotif}
                            onClick={() => void handleTestNotification()}
                            className="w-full min-h-[40px] rounded-xl border border-amber-400/50 bg-amber-400/10 hover:bg-amber-400/20 text-amber-200 text-xs font-semibold transition-colors"
                          >
                            {testingNotif ? 'Enviando...' : 'Testar notificação agora'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleEnableNotifications()}
                            className="w-full min-h-[42px] rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-extrabold transition-colors"
                          >
                            Ativar notificações no celular
                          </button>
                        )}
                        {notifFeedback && (
                          <p className="text-[11px] text-amber-200 leading-relaxed">
                            {notifFeedback}
                          </p>
                        )}
                      </div>

                      {/* Email Reminder Form */}
                      <form onSubmit={handleSubmitEmail} className="space-y-3.5">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="qc-reminder-email"
                            className="flex items-center justify-between text-xs font-semibold text-zinc-200"
                          >
                            <span>Lembrete por e-mail</span>
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300">
                              <Lock className="w-3 h-3" />
                              AES-256
                            </span>
                          </label>
                          <div className="relative">
                            <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              id="qc-reminder-email"
                              type="email"
                              required={!status?.subscribed}
                              autoComplete="email"
                              inputMode="email"
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              placeholder={
                                status?.subscribed
                                  ? 'Vazio mantém seu e-mail atual'
                                  : 'voce@exemplo.com'
                              }
                              className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-zinc-700/90 bg-zinc-950 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5">
                          {REMINDER_PHASE_OPTIONS.map((item) => {
                            const active = phases.includes(item.key);
                            return (
                              <button
                                key={item.key}
                                type="button"
                                onClick={() => togglePhase(item.key)}
                                className={`min-h-[40px] px-3 rounded-xl border text-left flex items-center justify-between gap-2 text-xs font-semibold transition-colors ${
                                  active
                                    ? 'border-amber-400/70 bg-amber-400/14 text-amber-100'
                                    : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-600'
                                }`}
                              >
                                <span className="truncate flex items-center gap-1">
                                  {item.highlight && (
                                    <Sparkles className="w-3 h-3 text-amber-300 shrink-0" />
                                  )}
                                  {item.shortLabel}
                                </span>
                                {active && <Check className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>

                        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 space-y-2">
                          <label className="flex items-start gap-2.5 cursor-pointer text-[11px] text-zinc-300">
                            <input
                              type="checkbox"
                              checked={followUpEnabled}
                              onChange={(e) => setFollowUpEnabled(e.target.checked)}
                              className="mt-0.5 w-4 h-4 accent-amber-400 rounded shrink-0"
                            />
                            <span>Enviar segundo lembrete se eu esquecer de votar</span>
                          </label>
                          {followUpEnabled && (
                            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-800/80 text-[11px]">
                              <span className="inline-flex items-center gap-1 text-zinc-400">
                                <Clock className="w-3 h-3 text-amber-400" />
                                Após:
                              </span>
                              <div className="flex gap-1">
                                {[2, 3, 6].map((hrs) => (
                                  <button
                                    key={hrs}
                                    type="button"
                                    onClick={() => setFollowUpHours(hrs)}
                                    className={`min-h-[28px] px-2.5 rounded-lg font-mono-tabular font-bold border ${
                                      followUpHours === hrs
                                        ? 'border-amber-300 bg-amber-400 text-zinc-950'
                                        : 'border-zinc-700 bg-zinc-900 text-zinc-300'
                                    }`}
                                  >
                                    {hrs}h
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {status?.subscribed && (
                          <div className="flex items-center gap-2 text-[11px] text-emerald-300 px-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Lembrete ativo por campdojp@gmail.com</span>
                          </div>
                        )}
                        {savedBanner && (
                          <p className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/35 rounded-xl px-3 py-2">
                            {savedBanner}
                          </p>
                        )}
                        {error && (
                          <p className="text-[11px] text-red-200 bg-red-950/40 border border-red-800/60 rounded-xl px-3 py-2">
                            {error}
                          </p>
                        )}

                        <button
                          type="submit"
                          disabled={submitting}
                          className="w-full min-h-[44px] rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>
                            {submitting
                              ? 'Salvando...'
                              : status?.subscribed
                                ? 'Atualizar preferências'
                                : 'Ativar lembrete seguro'}
                          </span>
                        </button>

                        {status?.subscribed && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleUnsubscribe()}
                            className="w-full min-h-[34px] text-[11px] text-zinc-400 hover:text-red-300 transition-colors"
                          >
                            Cancelar lembretes por e-mail
                          </button>
                        )}
                      </form>
                    </motion.div>
                  )}
                  </AnimatePresence>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
