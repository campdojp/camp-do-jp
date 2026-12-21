import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Crown,
  Database,
  ExternalLink,
  Send,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
  Youtube,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { CountdownTimer } from '../components/CountdownTimer';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { isSafeHttpUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import {
  checkChannelInRegistry,
  clearLocalPreRegistrationReceipt,
  clearLocalRegistrationReceipt,
  getLocalPreRegistrationReceipt,
  getLocalRegistrationReceipt,
  normalizeYouTubeChannelInput,
  submitPreRegistration,
  submitRegistration,
  validateSecretNewYearInvite,
  type LocalPreRegistrationReceipt,
  type LocalRegistrationReceipt,
  type SecretInviteValidationResult,
} from '../services/registrationService';
import { lookupPublicChannelPreview } from '../services/youtubeLookupService';
import type {
  ChampionshipConfig,
  ChannelRegistryRecord,
  Group,
  Participant,
} from '../types/championship';
import {
  formatDateTimeBR,
  resolvePreRegistrationSlots,
  resolveRegistrationMode,
  useNowTick,
} from '../utils/votingRules';

interface RegistrationPageProps {
  config: ChampionshipConfig;
  groups: Group[];
  participants: Participant[];
  onRefreshData?: () => Promise<void>;
}

function normalizeHandleForMatch(urlOrHandle: string | undefined): string {
  const raw = (urlOrHandle || '').trim().toLowerCase();
  if (!raw) return '';
  return raw
    .replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//, '')
    .replace(/\/+$/, '');
}

const LOCAL_SECRET_NY_RECEIPT_KEY = 'campjp_secret_newyear_receipt_v1';

interface LocalSecretNewYearReceipt {
  id: string;
  name: string;
  channelUrl: string;
  channelHandle: string;
  avatarUrl?: string;
  slotCount?: number;
  slotLimit?: number;
  submittedAtIso: string;
}

function getLocalSecretNewYearReceipt(): LocalSecretNewYearReceipt | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_SECRET_NY_RECEIPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalSecretNewYearReceipt;
    return parsed?.id && parsed?.channelUrl ? parsed : null;
  } catch {
    return null;
  }
}

function saveLocalSecretNewYearReceipt(rec: LocalSecretNewYearReceipt): void {
  try {
    window.localStorage.setItem(LOCAL_SECRET_NY_RECEIPT_KEY, JSON.stringify(rec));
  } catch {
    // Ignore storage error
  }
}

function clearLocalSecretNewYearReceipt(): void {
  try {
    window.localStorage.removeItem(LOCAL_SECRET_NY_RECEIPT_KEY);
  } catch {
    // Ignore storage error
  }
}

export function RegistrationPage({
  config,
  groups,
  participants,
  onRefreshData,
}: RegistrationPageProps) {
  const { search, navigate } = useRouter();
  const inviteToken = useMemo(() => {
    const params = new URLSearchParams(search || '');
    return (params.get('convite') || '').trim();
  }, [search]);
  const isSecretInviteMode = inviteToken.length > 0;

  const [inviteStatus, setInviteStatus] = useState<SecretInviteValidationResult | null>(null);
  const [inviteLoading, setInviteLoading] = useState<boolean>(isSecretInviteMode);
  const [secretReceipt, setSecretReceipt] = useState<LocalSecretNewYearReceipt | null>(() =>
    getLocalSecretNewYearReceipt(),
  );

  useEffect(() => {
    if (!isSecretInviteMode) {
      setInviteStatus(null);
      setInviteLoading(false);
      return;
    }
    let active = true;
    setInviteLoading(true);
    void validateSecretNewYearInvite(inviteToken)
      .then((res) => {
        if (!active) return;
        setInviteStatus(res);
      })
      .catch(() => {
        if (!active) return;
        setInviteStatus({
          valid: false,
          enabled: false,
          full: false,
          count: 0,
          limit: 64,
          title: 'Inscrição Geral · Edição de Ano Novo (64 Vagas)',
          description: '',
        });
      })
      .finally(() => {
        if (active) setInviteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [inviteToken, isSecretInviteMode]);

  const nowMs = useNowTick(1000);
  const registrationMode = resolveRegistrationMode(config, nowMs);
  const isRegistrationOpen = registrationMode === 'open';
  const preRegSlots = useMemo(() => resolvePreRegistrationSlots(config, nowMs), [config, nowMs]);
  const isPreRegHidden = preRegSlots.hidden;
  const isPreRegOpen = preRegSlots.open;

  const scheduledOpenMs = useMemo(() => {
    if (typeof config.registrationOpensAtMs === 'number' && config.registrationOpensAtMs > 0) {
      return config.registrationOpensAtMs;
    }
    if (config.registrationOpensAt) {
      const parsed = Date.parse(config.registrationOpensAt);
      return Number.isNaN(parsed) ? 0 : parsed;
    }
    return 0;
  }, [config.registrationOpensAt, config.registrationOpensAtMs]);

  const hasFutureReopen = scheduledOpenMs > nowMs && !isRegistrationOpen && Boolean(config.registrationOpensAt);

  const [mode, setMode] = useState<'current' | 'new_year'>(() => {
    if (isPreRegHidden) return 'current';
    if (search.includes('anonovo')) return 'new_year';
    return isPreRegOpen && !isRegistrationOpen ? 'new_year' : 'current';
  });

  useEffect(() => {
    if (isPreRegHidden) {
      setMode('current');
      return;
    }
    if (search.includes('anonovo')) {
      setMode('new_year');
    } else if (isPreRegOpen && !isRegistrationOpen) {
      setMode('new_year');
    }
  }, [isPreRegHidden, isPreRegOpen, isRegistrationOpen, search]);

  const [receipt, setReceipt] = useState<LocalRegistrationReceipt | null>(() =>
    getLocalRegistrationReceipt(),
  );
  const [preReceipt, setPreReceipt] = useState<LocalPreRegistrationReceipt | null>(() =>
    getLocalPreRegistrationReceipt(),
  );

  const [name, setName] = useState('');
  const [channelInput, setChannelInput] = useState('');
  const [notes, setNotes] = useState('');
  const [firstTimePriority, setFirstTimePriority] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [autoClosedBanner, setAutoClosedBanner] = useState(false);

  const [previewMeta, setPreviewMeta] = useState<{
    channelUrl: string;
    channelName: string | null;
    avatarUrl: string | null;
    loading: boolean;
  }>({
    channelUrl: '',
    channelName: null,
    avatarUrl: null,
    loading: false,
  });

  const [registryState, setRegistryState] = useState<{
    checkedUrl: string;
    record: ChannelRegistryRecord | null;
    loading: boolean;
  }>({
    checkedUrl: '',
    record: null,
    loading: false,
  });

  const channelPreview = useMemo(() => {
    if (!channelInput.trim()) return { ok: false as const, error: null, url: '', handle: '' };
    try {
      const normalized = normalizeYouTubeChannelInput(channelInput);
      return {
        ok: true as const,
        error: null,
        url: normalized.channelUrl,
        handle: normalized.channelHandle,
      };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : 'Canal inválido.',
        url: '',
        handle: '',
      };
    }
  }, [channelInput]);

  // Automatic debounced preview of the YouTube channel + permanent ChannelRegistry lookup
  useEffect(() => {
    if (!channelPreview.ok || !channelPreview.url) {
      setPreviewMeta({ channelUrl: '', channelName: null, avatarUrl: null, loading: false });
      setRegistryState({ checkedUrl: '', record: null, loading: false });
      return;
    }

    let cancelled = false;
    setPreviewMeta((prev) => ({
      ...prev,
      channelUrl: channelPreview.url,
      loading: true,
    }));
    setRegistryState({
      checkedUrl: channelPreview.url,
      record: null,
      loading: true,
    });

    const timer = window.setTimeout(() => {
      void lookupPublicChannelPreview(channelPreview.url)
        .then((res) => {
          if (cancelled) return;
          setPreviewMeta({
            channelUrl: res.channelUrl || channelPreview.url,
            channelName: res.channelName,
            avatarUrl: res.avatarUrl,
            loading: false,
          });
        })
        .catch(() => {
          if (cancelled) return;
          setPreviewMeta({
            channelUrl: channelPreview.url,
            channelName: null,
            avatarUrl: null,
            loading: false,
          });
        });

      void checkChannelInRegistry(channelPreview.url)
        .then((rec) => {
          if (cancelled) return;
          setRegistryState({
            checkedUrl: channelPreview.url,
            record: rec,
            loading: false,
          });
        })
        .catch(() => {
          if (cancelled) return;
          setRegistryState({
            checkedUrl: channelPreview.url,
            record: null,
            loading: false,
          });
        });
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [channelPreview.ok, channelPreview.url]);

  const realParticipants = useMemo(
    () => participants.filter((p) => !p.isDemo),
    [participants],
  );
  const exampleSlotsLeft = useMemo(
    () => participants.filter((p) => p.isDemo).length,
    [participants],
  );
  const totalCapacity = Math.max(config.totalParticipants || 32, realParticipants.length);
  const currentPercent = totalCapacity > 0 ? Math.min(100, Math.round((realParticipants.length / totalCapacity) * 100)) : 0;

  // Detect if typed channel or name already competed (live participants OR permanent ChannelRegistry)
  const alreadyParticipatedMatch = useMemo(() => {
    const typedUrl = channelPreview.ok ? normalizeHandleForMatch(channelPreview.url) : '';
    const typedHandle = channelPreview.ok ? normalizeHandleForMatch(channelPreview.handle) : '';
    const typedName = name.trim().toLowerCase();
    if (!typedUrl && !typedHandle && typedName.length < 3) return null;

    return (
      realParticipants.find((p) => {
        const pCh = normalizeHandleForMatch(p.channelUrl);
        if (typedUrl && pCh && pCh === typedUrl) return true;
        if (typedHandle && pCh && pCh === typedHandle) return true;
        if (typedName.length >= 3 && p.name.trim().toLowerCase() === typedName) return true;
        return false;
      }) || null
    );
  }, [channelPreview, name, realParticipants]);

  const hasCompetedHistory = Boolean(alreadyParticipatedMatch || registryState.record?.hasCompeted);

  const approvedMatch = useMemo(() => {
    if (!receipt) return null;
    const receiptHandle = normalizeHandleForMatch(receipt.channelUrl);
    const receiptAlt = normalizeHandleForMatch(receipt.channelHandle);
    return (
      realParticipants.find((p) => {
        const pCh = normalizeHandleForMatch(p.channelUrl);
        if (receiptHandle && pCh && pCh === receiptHandle) return true;
        if (receiptAlt && pCh && pCh === receiptAlt) return true;
        return p.name.trim().toLowerCase() === receipt.name.trim().toLowerCase();
      }) || null
    );
  }, [receipt, realParticipants]);

  const approvedGroup = useMemo(
    () => (approvedMatch ? groups.find((g) => g.id === approvedMatch.groupId) : undefined),
    [approvedMatch, groups],
  );

  const resolveAvatarBeforeSubmit = async (): Promise<string> => {
    if (previewMeta.avatarUrl) return previewMeta.avatarUrl;
    if (!channelPreview.ok || !channelPreview.url) return '';
    try {
      const quick = await Promise.race([
        lookupPublicChannelPreview(channelPreview.url),
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 3000)),
      ]);
      return quick?.avatarUrl || '';
    } catch {
      return '';
    }
  };

  const handleSubmitCurrent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRegistrationOpen || submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const resolvedAvatarUrl = await resolveAvatarBeforeSubmit();
      const saved = await submitRegistration({
        name,
        channelInput,
        avatarUrl: resolvedAvatarUrl,
        contactInfo: '',
        notes,
        editionTag: config.edition,
      });
      setReceipt({
        id: saved.id,
        name: saved.name,
        channelUrl: saved.channelUrl,
        channelHandle: saved.channelHandle,
        avatarUrl: saved.avatarUrl,
        submittedAtIso: new Date().toISOString(),
      });
      setName('');
      setChannelInput('');
      setNotes('');
      await onRefreshData?.().catch(() => {});
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível enviar sua inscrição.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitPreReg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPreRegOpen || submitting) return;
    setErrorMsg(null);
    setAutoClosedBanner(false);
    setSubmitting(true);
    try {
      const resolvedAvatarUrl = await resolveAvatarBeforeSubmit();
      const effectivePriority = hasCompetedHistory ? false : firstTimePriority;
      const saved = await submitPreRegistration({
        name,
        channelInput,
        avatarUrl: resolvedAvatarUrl,
        notes,
        firstTimePriority: effectivePriority,
        editionTag: 'Edição de Ano Novo',
      });
      setPreReceipt({
        id: saved.id,
        name: saved.name,
        channelUrl: saved.channelUrl,
        channelHandle: saved.channelHandle,
        avatarUrl: saved.avatarUrl,
        firstTimePriority: saved.firstTimePriority,
        editionTag: saved.editionTag,
        submittedAtIso: new Date().toISOString(),
      });
      if (saved.autoClosedNow) {
        setAutoClosedBanner(true);
      }
      setName('');
      setChannelInput('');
      setNotes('');
      await onRefreshData?.().catch(() => {});
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível enviar sua pré-inscrição.',
      );
      await onRefreshData?.().catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitSecretNewYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteStatus?.valid || !inviteStatus.enabled || inviteStatus.full || submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const resolvedAvatarUrl = await resolveAvatarBeforeSubmit();
      const saved = await submitPreRegistration({
        name,
        channelInput,
        avatarUrl: resolvedAvatarUrl,
        notes,
        firstTimePriority: false,
        editionTag: 'Ano Novo · 64 Vagas (Geral Secreta)',
        inviteToken,
      });
      const nextCount = saved.preRegistrationCount || (inviteStatus.count || 0) + 1;
      const nextLimit = saved.preRegistrationLimit || inviteStatus.limit || 64;
      const localRec: LocalSecretNewYearReceipt = {
        id: saved.id,
        name: saved.name,
        channelUrl: saved.channelUrl,
        channelHandle: saved.channelHandle,
        avatarUrl: saved.avatarUrl,
        slotCount: nextCount,
        slotLimit: nextLimit,
        submittedAtIso: new Date().toISOString(),
      };
      saveLocalSecretNewYearReceipt(localRec);
      setSecretReceipt(localRec);
      setInviteStatus((prev) =>
        prev
          ? {
              ...prev,
              count: nextCount,
              full: nextLimit > 0 && nextCount >= nextLimit,
            }
          : prev,
      );
      setName('');
      setChannelInput('');
      setNotes('');
      await onRefreshData?.().catch(() => {});
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível concluir sua inscrição por convite.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const partnerList = useMemo(
    () => (config.showPartnersCorner === false ? [] : config.partnerYoutubers || []),
    [config.partnerYoutubers, config.showPartnersCorner],
  );

  const renderChannelInputWithPreview = (inputId: string) => (
    <div>
      <label htmlFor={inputId} className="block text-xs font-medium text-zinc-300 mb-2">
        Link ou @ do Canal do YouTube (não envie link de vídeo) *
      </label>
      <input
        id={inputId}
        type="text"
        required
        maxLength={500}
        value={channelInput}
        onChange={(e) => setChannelInput(e.target.value)}
        placeholder="Ex: https://www.youtube.com/@JPEdits00 ou @JPEdits00"
        className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-[#050506] border border-zinc-800 focus:border-amber-400/70 rounded-lg text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
      />
      {channelInput.trim() && (
        <div className="mt-3 space-y-2 text-xs">
          {channelPreview.ok ? (
            <>
              <div className="border border-emerald-900/50 bg-emerald-950/15 p-3.5 rounded-sm flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ParticipantAvatar
                    name={name || previewMeta.channelName || channelPreview.handle}
                    channelName={previewMeta.channelName || channelPreview.handle}
                    avatarUrl={previewMeta.avatarUrl || ''}
                    channelUrl={previewMeta.channelUrl || channelPreview.url}
                    sizeClass="w-12 h-12"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <p className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {previewMeta.loading
                          ? 'Buscando foto oficial e nome do canal...'
                          : previewMeta.channelName
                            ? `Canal encontrado: ${previewMeta.channelName}`
                            : 'Canal reconhecido'}
                      </span>
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {channelPreview.url}
                      {previewMeta.avatarUrl ? ' · Avatar oficial capturado ✓' : ''}
                    </p>
                  </div>
                </div>
                <a
                  href={isSafeHttpUrl(channelPreview.url) ? channelPreview.url : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-200 underline underline-offset-4 whitespace-nowrap hover:text-white shrink-0"
                >
                  <span>Conferir</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              {/* Permanent ChannelRegistry Lookup Feedback */}
              <div className="flex items-center gap-2 text-[11px] text-zinc-400 px-1">
                <Database className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
                {registryState.loading ? (
                  <span>Consultando histórico no banco permanente de canais...</span>
                ) : hasCompetedHistory ? (
                  <span className="text-zinc-300">
                    Canal registrado como veterano em edição anterior
                    {registryState.record?.editions?.length
                      ? ` (${registryState.record.editions.join(', ')})`
                      : ''}
                    .
                  </span>
                ) : registryState.record ? (
                  <span className="text-zinc-300">
                    Canal já salvo no banco de inscrições ({registryState.record.registeredCount}x) ·
                    elegível à prioridade de estreia.
                  </span>
                ) : (
                  <span className="text-emerald-300/90">
                    Canal estreante — será salvo no banco permanente e terá prioridade na Edição de Ano Novo.
                  </span>
                )}
              </div>
            </>
          ) : (
            <p className="text-amber-300 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{channelPreview.error}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );

  if (isSecretInviteMode) {
    const slotLimit = Math.max(1, inviteStatus?.limit || 64);
    const slotCount = Math.max(0, inviteStatus?.count || 0);
    const slotPct = Math.min(100, Math.round((slotCount / slotLimit) * 100));
    const slotRemaining = Math.max(0, slotLimit - slotCount);

    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-4xl mx-auto px-4 sm:px-6 pt-10 pb-20 space-y-8"
      >
        <header className="space-y-3 border-b border-zinc-800/80 pb-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
            <span className="text-amber-400">
              Convite Exclusivo · 64 Vagas · 8 Grupos × 8 · 16-avos de Final
            </span>
            {inviteStatus && (
              <span className="text-zinc-200 font-semibold">
                {slotCount}/{slotLimit} vagas preenchidas
              </span>
            )}
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
            {inviteStatus?.title || 'Inscrição Geral · Edição de Ano Novo (64 Vagas)'}
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed max-w-2xl">
            {inviteStatus?.description ||
              'Acesso reservado por convite oficial para a temporada expandida: 8 grupos com 8 competidores em cada, classificando 4 por grupo para os 16-avos de Final.'}
          </p>
        </header>

        {inviteLoading ? (
          <div className="studio-panel p-8 rounded-sm text-center text-xs text-zinc-400">
            Validando convite oficial...
          </div>
        ) : secretReceipt ? (
          <section className="studio-panel-accent p-6 sm:p-8 rounded-sm space-y-5">
            <div className="flex items-start gap-4">
              <ParticipantAvatar
                name={secretReceipt.name}
                channelName={secretReceipt.channelHandle}
                avatarUrl={secretReceipt.avatarUrl}
                channelUrl={secretReceipt.channelUrl}
                sizeClass="w-14 h-14"
              />
              <div className="space-y-1.5">
                <p className="font-mono-tabular text-[11px] text-amber-400">
                  Vaga Confirmada · Edição Especial Ano Novo (64 Vagas)
                </p>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                  {secretReceipt.name}, sua inscrição exclusiva foi registrada!
                </h2>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Canal vinculado ({secretReceipt.channelHandle}) na lista geral secreta de Ano Novo.
                </p>
              </div>
            </div>

            <div className="border border-zinc-800 bg-[#050506] p-4 rounded-sm flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <Youtube className="w-4 h-4 text-red-400 shrink-0" />
                <span className="text-zinc-200 font-medium truncate">
                  {secretReceipt.channelUrl}
                </span>
              </div>
              <a
                href={isSafeHttpUrl(secretReceipt.channelUrl) ? secretReceipt.channelUrl : undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                <span>Abrir canal</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
              <button
                type="button"
                onClick={() => navigate('/grupos')}
                className="px-5 py-2.5 text-xs font-semibold bg-zinc-100 text-zinc-950 hover:bg-white rounded-sm transition-colors whitespace-nowrap shrink-0"
              >
                Acompanhar Temporada Atual
              </button>
              <button
                type="button"
                onClick={() => {
                  clearLocalSecretNewYearReceipt();
                  setSecretReceipt(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Registrar outro editor</span>
              </button>
            </div>
          </section>
        ) : !inviteStatus?.valid || !inviteStatus.enabled ? (
          <section className="studio-panel p-8 sm:p-10 rounded-sm text-center space-y-4">
            <AlertCircle className="w-9 h-9 text-amber-400 mx-auto" />
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="font-display text-xl font-bold text-white">
                {inviteStatus?.full
                  ? 'Todas as vagas foram preenchidas'
                  : 'Link de convite indisponível'}
              </h2>
              <p className="text-sm text-zinc-400 leading-relaxed">
                {inviteStatus?.full
                  ? `As ${slotLimit} vagas desta edição especial já foram ocupadas.`
                  : 'Este link de convite foi pausado, substituído ou expirou pela organização.'}
              </p>
            </div>
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => navigate('/grupos')}
                className="px-5 py-2.5 text-xs font-semibold bg-zinc-100 text-zinc-950 hover:bg-white rounded-sm"
              >
                Ver Grupos Atuais
              </button>
            </div>
          </section>
        ) : inviteStatus.full ? (
          <section className="studio-panel p-8 sm:p-10 rounded-sm text-center space-y-4">
            <CheckCircle2 className="w-9 h-9 text-amber-400 mx-auto" />
            <h2 className="font-display text-xl font-bold text-white">
              Todas as {slotLimit} vagas foram preenchidas
            </h2>
            <p className="text-sm text-zinc-400 max-w-md mx-auto">
              A Inscrição Geral de Ano Novo atingiu a capacidade máxima.
            </p>
          </section>
        ) : (
          <section className="studio-panel-accent p-6 sm:p-8 rounded-xl space-y-6">
            <div className="space-y-2 border-b border-zinc-800/80 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
                <span className="text-amber-300 font-semibold">
                  Capacidade · 8 Grupos com 8 Vagas (32 avançam aos 16-avos)
                </span>
                <span className="text-white font-semibold">
                  {slotCount}/{slotLimit} ({slotRemaining} restantes)
                </span>
              </div>
              <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-300"
                  style={{ width: `${slotPct}%` }}
                />
              </div>
            </div>

            <form onSubmit={(e) => void handleSubmitSecretNewYear(e)} className="space-y-5">
              <div>
                <label htmlFor="secret-ny-name" className="block text-xs font-medium text-zinc-300 mb-2">
                  Nome do editor (vulgo) *
                </label>
                <input
                  id="secret-ny-name"
                  type="text"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: JP Edits"
                  className="w-full px-3.5 py-2.5 min-h-[46px] text-base sm:text-sm bg-[#050506] border border-zinc-800 focus:border-amber-400/70 rounded-lg text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                />
              </div>

              {renderChannelInputWithPreview('secret-ny-channel')}

              <div>
                <label htmlFor="secret-ny-notes" className="block text-xs font-medium text-zinc-300 mb-2">
                  Estilo de edição ou observação (opcional)
                </label>
                <textarea
                  id="secret-ny-notes"
                  rows={3}
                  maxLength={400}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex: After Effects · AMV / Velocity / 3D Motion..."
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-[#050506] border border-zinc-800 focus:border-amber-400/70 rounded-lg text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                />
              </div>

              {errorMsg && (
                <div className="border border-red-900/60 bg-red-950/30 px-4 py-3 rounded-lg text-xs text-red-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-zinc-800/80">
                <p className="text-[11px] text-zinc-500">
                  Inscrição por convite secreto · Estrutura de 64 vagas (16-avos de Final).
                </p>
                <button
                  type="submit"
                  disabled={submitting || !channelPreview.ok}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[48px] text-sm font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>{submitting ? 'Confirmando vaga...' : 'Garantir Vaga (64 Vagas)'}</span>
                </button>
              </div>
            </form>
          </section>
        )}
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-20 space-y-10"
    >
      {/* Studio Registration Header */}
      <header className="relative studio-panel-accent rounded-3xl p-5 sm:p-8 space-y-5 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-amber-400/12 blur-3xl"
        />
        <div className="relative flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-amber-400/40 bg-amber-400/12 font-mono-tabular font-semibold text-amber-300">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
            {config.edition} · {realParticipants.length}/{totalCapacity} confirmados
          </span>
          <span className="font-mono-tabular text-[11px] px-3 py-1 rounded-full border border-zinc-700/80 bg-[#08080c]/90 text-zinc-200">
            {!isPreRegHidden && isPreRegOpen
              ? preRegSlots.limit > 0
                ? `Pré Ano Novo · ${preRegSlots.count}/${preRegSlots.limit}`
                : 'Pré Ano Novo Aberta'
              : registrationMode === 'open'
                ? exampleSlotsLeft > 0
                  ? `Aberta · ${exampleSlotsLeft} vagas`
                  : 'Inscrições Abertas'
                : registrationMode === 'paused'
                  ? 'Pausada'
                  : 'Finalizada'}
          </span>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white [text-wrap:balance]">
              {mode === 'new_year' && !isPreRegHidden
                ? config.preRegistrationTitle || 'Pré-Inscrição · Edição de Ano Novo'
                : `Inscreva seu canal no ${config.title}`}
            </h1>
            <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
              {mode === 'new_year' && !isPreRegHidden
                ? config.preRegistrationDescription ||
                  'Garanta sua vaga antecipada na Edição de Ano Novo. Editores que ainda não competiram entram na fila de prioridade automática.'
                : (
                  <>
                    Informe seu nome (vulgo) de editor e o link do seu{' '}
                    <strong className="text-zinc-200 font-medium">canal no YouTube</strong>. Todos os
                    canais enviados ficam registrados no banco do campeonato para prioridade em
                    edições futuras.
                  </>
                )}
            </p>
          </div>

          {/* Mode Segmented Control (hidden when Admin enables Focus on Voting) */}
          {!isPreRegHidden && (
            <div
              role="tablist"
              aria-label="Escolher modalidade de inscrição"
              className="grid grid-cols-2 sm:inline-flex items-center p-1.5 bg-[#07070b] border border-zinc-800/90 rounded-2xl self-stretch lg:self-end shrink-0 gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'current'}
                onClick={() => {
                  setErrorMsg(null);
                  setMode('current');
                }}
                className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-bold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'current'
                    ? 'bg-zinc-100 text-zinc-950 shadow'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Atual (
                  {registrationMode === 'open'
                    ? 'Aberta'
                    : registrationMode === 'paused'
                      ? 'Pausada'
                      : 'Fim'}
                  )
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === 'new_year'}
                onClick={() => {
                  setErrorMsg(null);
                  setMode('new_year');
                }}
                className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-bold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'new_year'
                    ? 'bg-amber-400 text-zinc-950 shadow'
                    : isPreRegOpen
                      ? 'text-amber-300 hover:text-amber-200'
                      : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Ano Novo{' '}
                  {isPreRegOpen
                    ? '(Aberta)'
                    : preRegSlots.isFull
                      ? '(Lotado)'
                      : '(Breve)'}
                </span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Asymmetric 2-Column Registration Desk */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
        {/* Left Context & Capacity Desk */}
        <aside className="lg:col-span-5 space-y-5">
          {/* Live Capacity / Slot Limit Meter */}
          {mode === 'new_year' && !isPreRegHidden ? (
            <section className="studio-panel-accent p-5 sm:p-6 rounded-2xl space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono-tabular text-xs font-semibold text-amber-400">
                  Confirmados na Pré · Ano Novo
                </p>
                <span className="font-mono-tabular text-xs font-bold text-white">
                  {preRegSlots.limit > 0
                    ? `${preRegSlots.count}/${preRegSlots.limit} confirmados`
                    : `${preRegSlots.count} confirmados`}
                </span>
              </div>

              {preRegSlots.limit > 0 && (
                <div className="space-y-2">
                  <div className="h-2.5 w-full bg-zinc-900 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        preRegSlots.isFull ? 'bg-red-400' : 'bg-gradient-to-r from-amber-500 to-yellow-300'
                      }`}
                      style={{ width: `${preRegSlots.percentUsed}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    {preRegSlots.isFull
                      ? 'Todas as vagas confirmadas atingiram o limite — pré-inscrição encerrada automaticamente.'
                      : preRegSlots.open
                        ? `Restam ${preRegSlots.remaining} vagas. A barra avança conforme o organizador confirma cada pré-inscrição enviada.`
                        : preRegSlots.hasFutureSchedule
                          ? `Abertura programada automaticamente para ${formatDateTimeBR(preRegSlots.scheduledOpenIso)}.`
                          : 'Lista aguardando abertura pelo organizador.'}
                  </p>
                </div>
              )}

              {preRegSlots.limit === 0 && (
                <p className="text-xs text-zinc-400">
                  {preRegSlots.open
                    ? 'Pré-inscrição aberta sem limite fixo. A confirmação oficial é validada pelo organizador.'
                    : preRegSlots.hasFutureSchedule
                      ? `Abertura programada para ${formatDateTimeBR(preRegSlots.scheduledOpenIso)}.`
                      : 'A pré-inscrição será liberada quando o organizador abrir as vagas.'}
                </p>
              )}

              {preRegSlots.hasFutureSchedule && preRegSlots.scheduledOpenIso && (
                <div className="pt-2 border-t border-zinc-800/80">
                  <CountdownTimer
                    targetIso={preRegSlots.scheduledOpenIso}
                    label="Abertura Automática · Pré-Inscrição"
                    phase="until_start"
                    variant="inline"
                  />
                </div>
              )}
            </section>
          ) : (
            <section className="studio-panel p-5 sm:p-6 rounded-2xl space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono-tabular text-xs font-semibold text-amber-400">
                  Ocupação da Edição Atual
                </p>
                <span className="font-mono-tabular text-xs font-bold text-white">
                  {realParticipants.length}/{totalCapacity} confirmados
                </span>
              </div>
              <div className="h-2.5 w-full bg-zinc-900 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-all duration-300"
                  style={{ width: `${currentPercent}%` }}
                />
              </div>
              <p className="text-xs text-zinc-400">
                {registrationMode === 'open'
                  ? exampleSlotsLeft > 0
                    ? `${exampleSlotsLeft} espaços aguardando editores aprovados nos grupos A–H.`
                    : 'Lista aberta para novos envios e reservas.'
                  : registrationMode === 'paused'
                    ? 'Inscrições pausadas temporariamente pela organização.'
                    : 'Inscrições desta temporada finalizadas.'}
              </p>
            </section>
          )}

          {/* Future Reopening Countdown when scheduled */}
          {hasFutureReopen && config.registrationOpensAt && (
            <section className="border border-emerald-500/35 bg-[#0b0b0e] p-5 rounded-2xl space-y-4">
              <CountdownTimer
                targetIso={config.registrationOpensAt}
                label="Reabertura Automática · Nova Edição"
                phase="until_start"
                subtitle={`Agendado para ${formatDateTimeBR(config.registrationOpensAt)}. Ao zerar o relógio, o formulário abre automaticamente.`}
              />
            </section>
          )}

          {/* 3-Step Editorial Index */}
          <section className="studio-panel rounded-2xl divide-y divide-zinc-800/80 overflow-hidden">
            <div className="px-5 py-4 bg-white/[0.02]">
              <h2 className="font-display text-sm font-bold text-white">
                {mode === 'new_year'
                  ? 'Como funciona a Pré-Inscrição'
                  : 'Etapas até entrar nos grupos'}
              </h2>
            </div>
            {(mode === 'new_year'
              ? [
                  {
                    step: '01',
                    title: 'Banco Permanente de Canais',
                    desc: 'Cruzamos seu @ do YouTube com o banco histórico: quem nunca foi tem prioridade garantida.',
                  },
                  {
                    step: '02',
                    title: 'Vagas com Teto Configurável',
                    desc: 'Ao bater o limite de pré-inscritos, o formulário fecha automaticamente para evitar excesso.',
                  },
                  {
                    step: '03',
                    title: 'Convocação na Edição de Ano Novo',
                    desc: 'Quando o admin abrir a nova temporada, os editores priorizados são chamados primeiro.',
                  },
                ]
              : [
                  {
                    step: '01',
                    title: 'Envie seu canal do YouTube',
                    desc: 'Puxamos a foto real e o nome oficial pelo @arroba ou URL para acelerar a conferência.',
                  },
                  {
                    step: '02',
                    title: 'Aprovação & Registro no Banco',
                    desc: 'A organização valida o canal e registra sua participação para futuras edições.',
                  },
                  {
                    step: '03',
                    title: 'Anúncio & Sorteio A–H',
                    desc: 'Na data do anúncio, os aprovados entram nos grupos por sorteio ao vivo.',
                  },
                ]
            ).map((item) => (
              <div key={item.step} className="px-5 py-4 flex items-start gap-3.5">
                <span className="font-mono-tabular text-xs font-semibold text-amber-400 pt-0.5 shrink-0">
                  {item.step}
                </span>
                <div className="space-y-1">
                  <h3 className="text-xs font-semibold text-zinc-100">{item.title}</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </section>

          {/* Integrated Partner Creators + Organizer Highlight Block */}
          {partnerList.length > 0 && (
            <section
              aria-label="Organização e YouTubers parceiros"
              className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
                <div className="flex items-center gap-2">
                  <Youtube className="w-4 h-4 text-red-400 shrink-0" />
                  <h2 className="font-display text-xs font-semibold text-white">
                    Organização & Parceiros ({partnerList.length})
                  </h2>
                </div>
                <span className="font-mono-tabular text-[11px] text-amber-400 shrink-0">
                  Apoio Oficial
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
                {[...partnerList]
                  .sort((a, b) => Number(Boolean(b.isOrganizer)) - Number(Boolean(a.isOrganizer)))
                  .map((partner) => {
                    const safeUrl = isSafeHttpUrl(partner.channelUrl) ? partner.channelUrl : '';
                    const isOrg = Boolean(partner.isOrganizer);
                    const inner = (
                      <>
                        <div className="flex items-center gap-3 min-w-0">
                          <div className={isOrg ? 'ring-2 ring-amber-400/75 rounded-full shrink-0' : 'shrink-0'}>
                            <ParticipantAvatar
                              name={partner.name}
                              channelName={partner.name}
                              avatarUrl={partner.avatarUrl}
                              channelUrl={partner.channelUrl}
                              sizeClass={isOrg ? 'w-10 h-10' : 'w-8 h-8'}
                            />
                          </div>
                          <div className="min-w-0">
                            {isOrg && (
                              <p className="inline-flex items-center gap-1 text-[10px] font-mono-tabular uppercase text-amber-300 font-semibold">
                                <Crown className="w-3 h-3 shrink-0" />
                                <span>{partner.role || 'Organizador Oficial'}</span>
                              </p>
                            )}
                            <p className="text-xs font-semibold text-zinc-100 truncate">
                              {partner.name}
                            </p>
                            {!isOrg && (
                              <p className="text-[11px] text-zinc-500 truncate">
                                {partner.role || 'Parceiro Oficial'}
                              </p>
                            )}
                          </div>
                        </div>
                        {safeUrl && <ExternalLink className="w-3.5 h-3.5 text-zinc-500 shrink-0" />}
                      </>
                    );
                    const baseCls = isOrg
                      ? 'flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-sm border border-amber-400/45 bg-amber-500/[0.08] hover:border-amber-400 transition-colors'
                      : 'flex items-center justify-between gap-2 px-3 py-2 rounded-sm border border-zinc-800/80 bg-[#08080a] hover:border-amber-400/50 hover:bg-[#121216] transition-colors';

                    return safeUrl ? (
                      <a
                        key={partner.id}
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={baseCls}
                      >
                        {inner}
                      </a>
                    ) : (
                      <div key={partner.id} className={baseCls}>
                        {inner}
                      </div>
                    );
                  })}
              </div>
            </section>
          )}
        </aside>

        {/* Right Interactive Form / Status Desk */}
        <div className="lg:col-span-7 space-y-6">
          {autoClosedBanner && (
            <div className="border border-amber-500/50 bg-amber-400/10 p-4 rounded-sm text-xs text-amber-200">
              A sua pré-inscrição preencheu a última vaga disponível — a lista fechou
              automaticamente logo após o seu registro!
            </div>
          )}

          {mode === 'new_year' ? (
            preReceipt ? (
            <section className="studio-panel-accent p-6 sm:p-8 rounded-3xl space-y-5">
                <div className="flex items-start gap-4">
                  <ParticipantAvatar
                    name={preReceipt.name}
                    channelName={preReceipt.channelHandle}
                    avatarUrl={preReceipt.avatarUrl}
                    channelUrl={preReceipt.channelUrl}
                    sizeClass="w-14 h-14"
                  />
                  <div className="space-y-1.5">
                    <p className="font-mono-tabular text-[11px] font-semibold text-amber-400">
                      {preReceipt.firstTimePriority
                        ? 'Pré-Inscrição Confirmada · Prioridade Estreante'
                        : 'Pré-Inscrição Confirmada · Fila Geral'}
                    </p>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                      {preReceipt.name}, sua vaga antecipada está registrada!
                    </h2>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Canal salvo no banco ({preReceipt.channelHandle}). Fique de olho nos anúncios do
                      site e em @JPEdits00 para a abertura da Edição de Ano Novo.
                    </p>
                  </div>
                </div>

                <div className="border border-zinc-800 bg-[#050506] p-4 rounded-xl flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Youtube className="w-4 h-4 text-red-400 shrink-0" />
                    <span className="text-zinc-200 font-medium truncate">
                      {preReceipt.channelUrl}
                    </span>
                  </div>
                  <a
                    href={isSafeHttpUrl(preReceipt.channelUrl) ? preReceipt.channelUrl : undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white underline underline-offset-4 whitespace-nowrap shrink-0"
                  >
                    <span>Abrir canal</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
                  <button
                    type="button"
                    onClick={() => navigate('/grupos')}
                    className="min-h-[44px] px-5 py-2.5 text-xs font-bold bg-zinc-100 text-zinc-950 hover:bg-white rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    Ver campeonato atual
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearLocalPreRegistrationReceipt();
                      setPreReceipt(null);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Registrar outro editor</span>
                  </button>
                </div>
              </section>
            ) : !isPreRegOpen ? (
              <section className="studio-panel p-7 sm:p-10 rounded-3xl text-center space-y-5">
                <div className="w-14 h-14 mx-auto rounded-2xl border border-amber-400/35 bg-amber-400/10 flex items-center justify-center">
                  <CalendarClock className="w-7 h-7 text-amber-400" />
                </div>
                <div className="space-y-2 max-w-md mx-auto">
                  <h2 className="font-display text-2xl font-bold text-white">
                    {preRegSlots.isFull
                      ? 'Todas as vagas da Pré-Inscrição foram preenchidas'
                      : 'A Pré-Inscrição de Ano Novo ainda não foi aberta'}
                  </h2>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    {preRegSlots.isFull
                      ? `O limite de ${preRegSlots.limit} vagas desta abertura já foi atingido e a lista fechou automaticamente. Caso haja desistência ou erro, a organização pode reabrir novas vagas.`
                      : 'O organizador libera esta lista assim que anunciar a próxima temporada. Editores que não participaram desta edição terão prioridade garantida.'}
                  </p>
                </div>
                <div className="pt-2 flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => navigate('/grupos')}
                    className="min-h-[44px] px-5 py-2.5 text-xs font-bold bg-zinc-100 text-zinc-950 hover:bg-white rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    Acompanhar Grupos Atuais
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/regulamento')}
                    className="min-h-[44px] px-5 py-2.5 text-xs font-semibold border border-zinc-700 text-zinc-200 hover:border-zinc-500 rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    Ler Regulamento
                  </button>
                </div>
              </section>
            ) : (
              <section className="studio-panel-accent p-5 sm:p-8 rounded-3xl">
                <form onSubmit={(e) => void handleSubmitPreReg(e)} className="space-y-6">
                  <div className="border-b border-zinc-800/80 pb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-mono-tabular text-[11px] text-amber-400">
                        Lista Antecipada · Edição de Ano Novo
                      </p>
                      <h2 className="font-display text-xl font-bold text-white mt-0.5">
                        Garanta sua vaga com prioridade
                      </h2>
                    </div>
                    {preRegSlots.limit > 0 && (
                      <span className="font-mono-tabular text-xs font-semibold text-amber-300">
                        {preRegSlots.remaining} vagas restantes
                      </span>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="pre-name"
                      className="block text-xs font-medium text-zinc-300 mb-2"
                    >
                      Nome do editor (vulgo) *
                    </label>
                    <input
                      id="pre-name"
                      type="text"
                      required
                      maxLength={100}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ex: JP Edits"
                      className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-[#050506] border border-zinc-800 focus:border-amber-400/70 rounded-lg text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                    />
                  </div>

                  {renderChannelInputWithPreview('pre-channel')}

                  {hasCompetedHistory ? (
                    <div className="border border-zinc-700 bg-[#08080a] p-4 rounded-sm text-xs space-y-1">
                      <p className="text-zinc-200 font-medium">
                        Canal veterano identificado no banco
                        {alreadyParticipatedMatch ? ` (${alreadyParticipatedMatch.name})` : ''}
                      </p>
                      <p className="text-zinc-400">
                        Como este canal já competiu anteriormente, sua pré-inscrição fica salva na
                        fila geral logo após os editores estreantes.
                      </p>
                    </div>
                  ) : (
                    <label className="flex items-start gap-3 border border-amber-500/35 bg-amber-400/5 p-4 rounded-sm cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={firstTimePriority}
                        onChange={(e) => setFirstTimePriority(e.target.checked)}
                        className="accent-amber-400 w-4 h-4 mt-0.5 shrink-0"
                      />
                      <div className="space-y-1">
                        <span className="font-semibold text-amber-300 block">
                          Não participei da edição atual (solicitar prioridade no Ano Novo)
                        </span>
                        <span className="text-zinc-400 block leading-relaxed">
                          O sistema consulta automaticamente o banco permanente de canais e os
                          grupos atuais para validar quem é estreante.
                        </span>
                      </div>
                    </label>
                  )}

                  <div>
                    <label
                      htmlFor="pre-notes"
                      className="block text-xs font-medium text-zinc-300 mb-2"
                    >
                      Estilo de edição ou recado para o Ano Novo (opcional)
                    </label>
                    <textarea
                      id="pre-notes"
                      rows={3}
                      maxLength={400}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ex: After Effects · AMV / Velocity / 3D Motion..."
                      className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-[#050506] border border-zinc-800 focus:border-amber-400/70 rounded-lg text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                    />
                  </div>

                  {errorMsg && (
                    <div className="border border-red-900/60 bg-red-950/30 px-4 py-3 rounded-sm text-xs text-red-200 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-zinc-800/80">
                    <p className="text-[11px] text-zinc-500">
                      Pré-inscrição gratuita e isolada da chave atual.
                    </p>
                    <button
                      type="submit"
                      disabled={submitting || !channelPreview.ok}
                      className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>
                        {submitting ? 'Registrando vaga...' : 'Garantir Pré-Inscrição'}
                      </span>
                    </button>
                  </div>
                </form>
              </section>
            )
          ) : approvedMatch ? (
            <section className="studio-panel p-6 sm:p-8 rounded-3xl space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-4">
                  <ParticipantAvatar
                    name={approvedMatch.name}
                    channelName={approvedMatch.channelName}
                    avatarUrl={approvedMatch.avatarUrl}
                    channelUrl={approvedMatch.channelUrl}
                    youtubeUrl={approvedMatch.youtubeUrl}
                    sizeClass="w-16 h-16"
                  />
                  <div className="space-y-1">
                    <p className="font-mono-tabular text-[11px] font-semibold text-amber-400">
                      Inscrição Aprovada · Confirmado no Campeonato
                    </p>
                    <h2 className="font-display text-2xl font-bold text-white">
                      {approvedMatch.name} está no{' '}
                      {approvedGroup?.name || approvedMatch.groupId.toUpperCase()}!
                    </h2>
                    <p className="text-xs text-zinc-400">
                      Seu canal foi aprovado pela organização e já aparece oficialmente na chave.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => navigate(`/grupos/${approvedMatch.groupId}`)}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-xl transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Ver {approvedGroup?.name || 'meu Grupo'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-zinc-800/80 text-xs">
                <span className="text-zinc-400">
                  Posição #{approvedMatch.slotOrder} · {approvedMatch.channelName || approvedMatch.name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearLocalRegistrationReceipt();
                    setReceipt(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Inscrever outro canal</span>
                </button>
              </div>
            </section>
          ) : !isRegistrationOpen ? (
            <section className="studio-panel p-7 sm:p-10 rounded-3xl text-center space-y-5">
              <div className="w-14 h-14 mx-auto rounded-2xl border border-zinc-700 bg-zinc-900/70 flex items-center justify-center">
                <CheckCircle2 className="w-7 h-7 text-zinc-300" />
              </div>
              <div className="space-y-2 max-w-md mx-auto">
                <h2 className="font-display text-2xl font-bold text-white">
                  {registrationMode === 'paused'
                    ? 'As inscrições da edição atual estão pausadas'
                    : 'As inscrições desta edição foram finalizadas'}
                </h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  {registrationMode === 'paused'
                    ? 'A organização pausou temporariamente novos envios.'
                    : 'Todas as vagas desta edição foram encerradas.'}{' '}
                  {hasFutureReopen && config.registrationOpensAt
                    ? `A reabertura para a próxima edição está programada para ${formatDateTimeBR(config.registrationOpensAt)}.`
                    : 'Acompanhe os grupos abertos e o regulamento oficial.'}
                </p>
              </div>
              <div className="pt-2 flex flex-wrap justify-center gap-3">
                {isPreRegOpen && (
                  <button
                    type="button"
                    onClick={() => setMode('new_year')}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold bg-amber-400 text-zinc-950 hover:bg-amber-300 rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Ir para Pré-Inscrição Ano Novo</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/chaveamento')}
                  className="min-h-[44px] px-5 py-2.5 text-xs font-bold bg-zinc-100 text-zinc-950 hover:bg-white rounded-xl transition-colors whitespace-nowrap shrink-0"
                >
                  Ir para o Mata-Mata
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/regulamento')}
                  className="min-h-[44px] px-5 py-2.5 text-xs font-semibold border border-zinc-700 text-zinc-200 hover:border-zinc-500 rounded-xl transition-colors whitespace-nowrap shrink-0"
                >
                  Ler Regulamento
                </button>
              </div>
            </section>
          ) : receipt ? (
            <section className="border border-emerald-500/40 bg-[#0b0b0e] p-6 sm:p-8 rounded-3xl space-y-5">
              <div className="flex items-start gap-4">
                <ParticipantAvatar
                  name={receipt.name}
                  channelName={receipt.channelHandle}
                  avatarUrl={receipt.avatarUrl}
                  channelUrl={receipt.channelUrl}
                  sizeClass="w-12 h-12"
                />
                <div className="space-y-1.5">
                  <p className="font-mono-tabular text-[11px] font-semibold text-emerald-400">
                    Inscrição recebida · Aguardando aprovação e sorteio
                  </p>
                  <h2 className="font-display text-xl font-bold text-white">
                    {receipt.name}, seu canal foi enviado para análise!
                  </h2>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    A organização vai conferir seu canal ({receipt.channelHandle}) e salvar sua
                    participação no banco. Assim que for anunciado nos grupos, esta página exibe
                    sua chave.
                  </p>
                </div>
              </div>

              <div className="border border-zinc-800 bg-[#050506] p-4 rounded-xl flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Youtube className="w-4 h-4 text-red-400 shrink-0" />
                  <span className="text-zinc-200 font-medium truncate">{receipt.channelUrl}</span>
                </div>
                <a
                  href={isSafeHttpUrl(receipt.channelUrl) ? receipt.channelUrl : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white underline underline-offset-4 whitespace-nowrap shrink-0"
                >
                  <span>Abrir canal</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => navigate('/grupos')}
                  className="min-h-[44px] px-5 py-2.5 text-xs font-bold bg-zinc-100 text-zinc-950 hover:bg-white rounded-xl transition-colors whitespace-nowrap shrink-0"
                >
                  Ver grupos do campeonato
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearLocalRegistrationReceipt();
                    setReceipt(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Inscrever outro canal</span>
                </button>
              </div>
            </section>
          ) : (
            <section className="studio-panel-accent p-5 sm:p-8 rounded-3xl">
              <form onSubmit={(e) => void handleSubmitCurrent(e)} className="space-y-6">
                <div className="border-b border-zinc-800/80 pb-4">
                  <p className="font-mono-tabular text-[11px] font-semibold text-amber-400">
                    Formulário Oficial · {config.edition}
                  </p>
                  <h2 className="font-display text-xl font-bold text-white mt-0.5">
                    Dados do Editor e Canal do YouTube
                  </h2>
                </div>

                <div>
                  <label htmlFor="reg-name" className="block text-xs font-medium text-zinc-300 mb-2">
                    Nome do editor (vulgo) *
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: JP Edits"
                    className="w-full px-4 py-3 min-h-[48px] text-base sm:text-sm bg-[#060609] border border-zinc-800 focus:border-amber-400/70 rounded-xl text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                  />
                </div>

                {renderChannelInputWithPreview('reg-channel')}

                <div>
                  <label htmlFor="reg-notes" className="block text-xs font-medium text-zinc-300 mb-2">
                    Estilo de edição ou observação (opcional)
                  </label>
                  <textarea
                    id="reg-notes"
                    rows={3}
                    maxLength={400}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ex: After Effects · Velocity / AMV / Motion..."
                    className="w-full px-4 py-3 text-base sm:text-sm bg-[#060609] border border-zinc-800 focus:border-amber-400/70 rounded-xl text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                  />
                </div>

                {errorMsg && (
                  <div className="border border-red-900/60 bg-red-950/30 px-4 py-3 rounded-xl text-xs text-red-200 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-zinc-800/80">
                  <p className="text-[11px] text-zinc-500">
                    Envio gratuito com validação do canal pela organização.
                  </p>
                  <button
                    type="submit"
                    disabled={submitting || !channelPreview.ok}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[48px] text-sm font-extrabold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-xl transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                  >
                    <Send className="w-4 h-4" />
                    <span>{submitting ? 'Enviando inscrição...' : 'Enviar inscrição'}</span>
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>
      </div>

      {/* Confirmed Editors Roster */}
      <section className="space-y-5 pt-6 border-t border-zinc-800/80">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-mono-tabular text-amber-400">Confirmados na Edição</p>
            <h2 className="font-display text-2xl font-bold text-white mt-0.5">
              Editores Selecionados ({realParticipants.length}/{totalCapacity})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => navigate('/grupos')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white whitespace-nowrap shrink-0"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Ver todos os grupos</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {realParticipants.length === 0 ? (
          <div className="border border-dashed border-zinc-800 bg-[#0b0b0e] p-8 rounded-sm text-center text-xs text-zinc-500">
            Nenhum editor confirmado ainda — envie seu canal acima para participar desta edição!
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {realParticipants.map((p) => {
              const grp = groups.find((g) => g.id === p.groupId);
              const safeChannel = p.channelUrl && isSafeHttpUrl(p.channelUrl) ? p.channelUrl : '';
              return (
                <div
                  key={p.id}
                  className="border border-zinc-800/80 bg-[#0b0b0e] p-3.5 rounded-sm flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ParticipantAvatar
                      name={p.name}
                      channelName={p.channelName}
                      avatarUrl={p.avatarUrl}
                      channelUrl={p.channelUrl}
                      youtubeUrl={p.youtubeUrl}
                      sizeClass="w-10 h-10"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{p.name}</p>
                      <p className="text-[11px] text-zinc-500 truncate">
                        {grp?.name || p.groupId.toUpperCase()} · {p.channelName || 'Canal verificado'}
                      </p>
                    </div>
                  </div>
                  {safeChannel ? (
                    <a
                      href={safeChannel}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Abrir canal de ${p.name}`}
                      className="p-2 text-zinc-400 hover:text-white border border-zinc-800 hover:border-zinc-600 rounded-sm shrink-0"
                    >
                      <Youtube className="w-3.5 h-3.5 text-red-400" />
                    </a>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </motion.div>
  );
}
