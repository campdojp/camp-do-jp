import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Database,
  ExternalLink,
  Search,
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

function normalizeHandleForMatch(urlOrHandle: string | undefined): string {
  const raw = (urlOrHandle || '').trim().toLowerCase();
  if (!raw) return '';
  return raw
    .replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//, '')
    .replace(/\/+$/, '');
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
        if (active) setInviteStatus(res);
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

  const hasFutureReopen =
    scheduledOpenMs > nowMs && !isRegistrationOpen && Boolean(config.registrationOpensAt);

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
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterGroupFilter, setRosterGroupFilter] = useState<string>('all');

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
    }, 400);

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

  const is64Format = config.tournamentFormat === '64_8x8';
  const slotsPerGroup = Math.max(2, Number(config.slotsPerGroup || (is64Format ? 8 : 4)));
  const totalCapacity = Math.max(
    Number(config.totalParticipants || (is64Format ? 64 : 32)),
    realParticipants.length,
  );
  const currentPercent =
    totalCapacity > 0 ? Math.min(100, Math.round((realParticipants.length / totalCapacity) * 100)) : 0;

  const sortedGroups = useMemo(
    () => [...groups].sort((a, b) => a.order - b.order),
    [groups],
  );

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

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return realParticipants
      .filter((p) => {
        if (rosterGroupFilter !== 'all' && p.groupId !== rosterGroupFilter) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.channelName || '').toLowerCase().includes(q) ||
          (p.channelUrl || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.groupId.localeCompare(b.groupId) || a.slotOrder - b.slotOrder);
  }, [realParticipants, rosterGroupFilter, rosterSearch]);

  const partnerList = useMemo(
    () => (config.showPartnersCorner === false ? [] : config.partnerYoutubers || []),
    [config.partnerYoutubers, config.showPartnersCorner],
  );

  const copyReceiptCode = async (code: string) => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(code);
      window.setTimeout(() => setCopiedId((prev) => (prev === code ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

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

  const renderChannelField = (inputId: string) => (
    <div className="space-y-3">
      <div>
        <div className="flex items-center justify-between gap-2 mb-2">
          <label htmlFor={inputId} className="text-xs font-medium text-zinc-300">
            Canal do YouTube (@arroba ou link completo) *
          </label>
          <span className="text-[11px] text-zinc-500 hidden sm:inline">
            Não envie link de vídeo
          </span>
        </div>
        <div className="relative">
          <Youtube className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id={inputId}
            type="text"
            required
            maxLength={500}
            value={channelInput}
            onChange={(e) => setChannelInput(e.target.value)}
            placeholder="Ex: @SeuCanal ou youtube.com/@SeuCanal"
            className="w-full pl-10 pr-4 py-3 min-h-[46px] text-base sm:text-sm bg-[#07090d] border border-white/[0.1] focus:border-amber-400/70 rounded-xl text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
          />
        </div>
      </div>

      {channelInput.trim() && (
        <div className="rounded-xl border border-white/[0.08] bg-[#07090d] p-3.5 space-y-2.5">
          {channelPreview.ok ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ParticipantAvatar
                    name={name || previewMeta.channelName || channelPreview.handle}
                    channelName={previewMeta.channelName || channelPreview.handle}
                    avatarUrl={previewMeta.avatarUrl || ''}
                    channelUrl={previewMeta.channelUrl || channelPreview.url}
                    sizeClass="w-11 h-11"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {previewMeta.loading
                          ? 'Identificando canal no YouTube...'
                          : previewMeta.channelName
                            ? previewMeta.channelName
                            : channelPreview.handle}
                      </span>
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate font-mono-tabular">
                      {channelPreview.url}
                      {previewMeta.avatarUrl ? ' · Avatar verificado' : ''}
                    </p>
                  </div>
                </div>
                <a
                  href={isSafeHttpUrl(channelPreview.url) ? channelPreview.url : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.08] text-[11px] font-medium text-zinc-300 hover:text-white hover:border-white/20 whitespace-nowrap shrink-0 transition-colors"
                >
                  <span>Abrir</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="pt-2 border-t border-white/[0.06] flex items-center gap-2 text-[11px]">
                <Database className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                {registryState.loading ? (
                  <span className="text-zinc-400">
                    Consultando histórico no banco permanente de canais...
                  </span>
                ) : hasCompetedHistory ? (
                  <span className="text-zinc-300">
                    Canal veterano identificado no histórico
                    {registryState.record?.editions?.length
                      ? ` (${registryState.record.editions.join(', ')})`
                      : ''}
                    .
                  </span>
                ) : registryState.record ? (
                  <span className="text-zinc-300">
                    Canal registrado anteriormente ({registryState.record.registeredCount}x) ·
                    elegível à prioridade de estreia.
                  </span>
                ) : (
                  <span className="text-emerald-300/90">
                    Canal estreante — será salvo no banco permanente e ganhará prioridade no Ano Novo.
                  </span>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-amber-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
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
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-4xl mx-auto px-4 sm:px-6 pt-8 pb-20 space-y-6"
      >
        <header className="rounded-xl border border-amber-400/25 bg-[#0c0e13] p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular border-b border-white/[0.08] pb-3.5">
            <span className="text-amber-400 font-semibold">
              CONVITE OFICIAL · TEMPORADA EXPANDIDA 64 VAGAS (8×8)
            </span>
            {inviteStatus && (
              <span className="text-zinc-200 font-semibold">
                {slotCount}/{slotLimit} vagas ocupadas
              </span>
            )}
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
            {inviteStatus?.title || 'Inscrição Geral · Edição de Ano Novo (64 Vagas)'}
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed max-w-2xl">
            {inviteStatus?.description ||
              'Inscrição exclusiva por convite oficial para a edição especial de 64 vagas: 8 grupos com 8 competidores em cada, classificando 4 por grupo para os 16-avos de Final.'}
          </p>
        </header>

        {inviteLoading ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-10 text-center text-xs text-zinc-400">
            Validando convite oficial...
          </div>
        ) : secretReceipt ? (
          <section className="rounded-xl border border-amber-400/35 bg-[#0c0e13] p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-4">
              <ParticipantAvatar
                name={secretReceipt.name}
                channelName={secretReceipt.channelHandle}
                avatarUrl={secretReceipt.avatarUrl}
                channelUrl={secretReceipt.channelUrl}
                sizeClass="w-14 h-14"
              />
              <div className="space-y-1.5 min-w-0">
                <p className="font-mono-tabular text-[11px] font-semibold text-amber-400">
                  COMPROVANTE EXCLUSIVO · 64 VAGAS
                </p>
                <h2 className="font-display text-2xl font-bold text-white">
                  {secretReceipt.name}, sua vaga foi confirmada!
                </h2>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Canal {secretReceipt.channelHandle} vinculado à lista geral de 64 vagas para a Edição de Ano Novo.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#07090d] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <Youtube className="w-4 h-4 text-red-400 shrink-0" />
                <span className="text-zinc-200 font-medium truncate">{secretReceipt.channelUrl}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void copyReceiptCode(secretReceipt.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-white transition-colors"
                >
                  {copiedId === secretReceipt.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span className="font-mono-tabular">
                    {copiedId === secretReceipt.id ? 'Copiado' : secretReceipt.id.slice(0, 12)}
                  </span>
                </button>
                <a
                  href={isSafeHttpUrl(secretReceipt.channelUrl) ? secretReceipt.channelUrl : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-white transition-colors"
                >
                  <span>Canal</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => navigate('/grupos')}
                className="min-h-[44px] px-5 py-2.5 text-xs font-bold bg-zinc-100 text-zinc-950 hover:bg-white rounded-xl transition-colors whitespace-nowrap"
              >
                Acompanhar Temporada Atual
              </button>
              <button
                type="button"
                onClick={() => {
                  clearLocalSecretNewYearReceipt();
                  setSecretReceipt(null);
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3 text-xs text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Registrar outro editor</span>
              </button>
            </div>
          </section>
        ) : !inviteStatus?.valid || !inviteStatus.enabled || inviteStatus.full ? (
          <section className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-8 sm:p-10 text-center space-y-4">
            <AlertCircle className="w-9 h-9 text-amber-400 mx-auto" />
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="font-display text-xl font-bold text-white">
                {inviteStatus?.full
                  ? `Todas as ${slotLimit} vagas foram preenchidas`
                  : 'Link de convite indisponível'}
              </h2>
              <p className="text-sm text-zinc-400 leading-relaxed">
                {inviteStatus?.full
                  ? 'A Inscrição Geral de Ano Novo atingiu a capacidade máxima.'
                  : 'Este link de convite foi pausado, substituído ou expirou pela organização.'}
              </p>
            </div>
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => navigate('/grupos')}
                className="min-h-[44px] px-5 py-2.5 text-xs font-bold bg-zinc-100 text-zinc-950 hover:bg-white rounded-xl transition-colors"
              >
                Ver Grupos Atuais
              </button>
            </div>
          </section>
        ) : (
          <section className="rounded-xl border border-amber-400/30 bg-[#0c0e13] p-6 sm:p-8 space-y-6">
            <div className="space-y-2.5 border-b border-white/[0.08] pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
                <span className="text-amber-300 font-semibold">
                  8 Grupos × 8 Vagas · 32 classificados aos 16-avos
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
                  className="w-full px-4 py-3 min-h-[46px] text-base sm:text-sm bg-[#07090d] border border-white/[0.1] focus:border-amber-400/70 rounded-xl text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                />
              </div>

              {renderChannelField('secret-ny-channel')}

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
                  className="w-full px-4 py-3 text-base sm:text-sm bg-[#07090d] border border-white/[0.1] focus:border-amber-400/70 rounded-xl text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                />
              </div>

              {errorMsg && (
                <div className="border border-red-500/40 bg-red-950/30 px-4 py-3 rounded-xl text-xs text-red-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-white/[0.08]">
                <p className="text-[11px] text-zinc-500">
                  Inscrição isolada da edição atual · Zero impacto na votação em andamento.
                </p>
                <button
                  type="submit"
                  disabled={submitting || !channelPreview.ok}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] text-sm font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-xl transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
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
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-20 space-y-10"
    >
      {/* Top Studio Header */}
      <header className="border-b border-white/[0.08] pb-7 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono-tabular">
          <span className="text-amber-400 font-semibold">
            {config.edition} · {is64Format ? 'Formato 64 Vagas (8×8)' : `Formato ${totalCapacity} Vagas (8×${slotsPerGroup})`}
          </span>
          <span className="text-zinc-300">
            {mode === 'new_year' && !isPreRegHidden
              ? isPreRegOpen
                ? preRegSlots.limit > 0
                  ? `Pré Ano Novo · ${preRegSlots.count}/${preRegSlots.limit}`
                  : 'Pré Ano Novo Aberta'
                : preRegSlots.isFull
                  ? 'Pré-Lista Lotada'
                  : 'Pré-Lista Aguardando Abertura'
              : registrationMode === 'open'
                ? exampleSlotsLeft > 0
                  ? `Inscrições Abertas · ${exampleSlotsLeft} espaços livres`
                  : 'Inscrições Abertas'
                : registrationMode === 'paused'
                  ? 'Inscrições Pausadas'
                  : 'Inscrições Encerradas'}
          </span>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white [text-wrap:balance]">
              {mode === 'new_year' && !isPreRegHidden
                ? config.preRegistrationTitle || 'Pré-Inscrição · Edição de Ano Novo'
                : `Inscrições Oficiais · ${config.title}`}
            </h1>
            <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
              {mode === 'new_year' && !isPreRegHidden
                ? config.preRegistrationDescription ||
                  'Garanta sua vaga antecipada para a Edição de Ano Novo. Editores estreantes entram com prioridade automática pelo Banco de Canais.'
                : 'Envie seu nome artístico e canal do YouTube. Todos os envios ficam salvos no banco permanente do campeonato e entram no sorteio dos grupos A–H.'}
            </p>
          </div>

          {!isPreRegHidden && (
            <div
              role="tablist"
              aria-label="Modalidade de inscrição"
              className="flex items-center gap-6 border-b border-white/[0.08] lg:border-b-0 self-stretch lg:self-end shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'current'}
                onClick={() => {
                  setErrorMsg(null);
                  setMode('current');
                }}
                className={`relative pb-3 pt-2 min-h-[44px] inline-flex items-center gap-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                  mode === 'current'
                    ? 'text-white border-b-2 border-amber-400'
                    : 'text-zinc-400 hover:text-zinc-200 border-b-2 border-transparent'
                }`}
              >
                <Users className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Edição Atual (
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
                className={`relative pb-3 pt-2 min-h-[44px] inline-flex items-center gap-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                  mode === 'new_year'
                    ? 'text-amber-300 border-b-2 border-amber-400'
                    : 'text-zinc-400 hover:text-zinc-200 border-b-2 border-transparent'
                }`}
              >
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Ano Novo{' '}
                  {isPreRegOpen
                    ? '(Aberta)'
                    : preRegSlots.isFull
                      ? '(Lotado)'
                      : '(Em breve)'}
                </span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main 12-Col Desk: Primary Form/Receipt FIRST on mobile & left on desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        <div className="lg:col-span-7 space-y-6">
          {autoClosedBanner && (
            <div className="rounded-xl border border-amber-500/45 bg-amber-500/10 p-4 text-xs text-amber-200">
              A sua pré-inscrição preencheu a última vaga disponível — a lista fechou automaticamente logo após o seu registro.
            </div>
          )}

          {mode === 'new_year' && !isPreRegHidden ? (
            preReceipt ? (
              <section className="rounded-xl border border-amber-400/35 bg-[#0c0e13] p-6 sm:p-8 space-y-6">
                <div className="flex items-start gap-4">
                  <ParticipantAvatar
                    name={preReceipt.name}
                    channelName={preReceipt.channelHandle}
                    avatarUrl={preReceipt.avatarUrl}
                    channelUrl={preReceipt.channelUrl}
                    sizeClass="w-14 h-14"
                  />
                  <div className="space-y-1.5 min-w-0">
                    <p className="font-mono-tabular text-[11px] font-semibold text-amber-400">
                      {preReceipt.firstTimePriority
                        ? 'PRÉ-INSCRIÇÃO CONFIRMADA · PRIORIDADE ESTREANTE'
                        : 'PRÉ-INSCRIÇÃO CONFIRMADA · FILA GERAL'}
                    </p>
                    <h2 className="font-display text-2xl font-bold text-white">
                      {preReceipt.name}, sua vaga antecipada está salva!
                    </h2>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Canal ({preReceipt.channelHandle}) registrado para a Edição de Ano Novo. Acompanhe o site e os avisos oficiais para a convocação.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#07090d] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Youtube className="w-4 h-4 text-red-400 shrink-0" />
                    <span className="text-zinc-200 font-medium truncate">{preReceipt.channelUrl}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyReceiptCode(preReceipt.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-white transition-colors"
                    >
                      {copiedId === preReceipt.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span className="font-mono-tabular">
                        {copiedId === preReceipt.id ? 'Copiado' : preReceipt.id.slice(0, 12)}
                      </span>
                    </button>
                    <a
                      href={isSafeHttpUrl(preReceipt.channelUrl) ? preReceipt.channelUrl : undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-white transition-colors"
                    >
                      <span>Canal</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => navigate('/grupos')}
                    className="min-h-[44px] px-5 py-2.5 text-xs font-bold bg-zinc-100 text-zinc-950 hover:bg-white rounded-xl transition-colors whitespace-nowrap"
                  >
                    Acompanhar Campeonato Atual
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearLocalPreRegistrationReceipt();
                      setPreReceipt(null);
                    }}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3 text-xs text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Registrar outro editor</span>
                  </button>
                </div>
              </section>
            ) : !isPreRegOpen ? (
              <section className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-8 sm:p-10 text-center space-y-5">
                <div className="w-12 h-12 mx-auto rounded-xl border border-amber-400/30 bg-amber-400/10 flex items-center justify-center">
                  <CalendarClock className="w-6 h-6 text-amber-400" />
                </div>
                <div className="space-y-2 max-w-md mx-auto">
                  <h2 className="font-display text-2xl font-bold text-white">
                    {preRegSlots.isFull
                      ? 'Vagas da Pré-Inscrição preenchidas'
                      : 'Pré-Inscrição de Ano Novo aguardando abertura'}
                  </h2>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    {preRegSlots.isFull
                      ? `O teto de ${preRegSlots.limit} vagas confirmadas foi atingido e a fila encerrou automaticamente.`
                      : 'Assim que o organizador abrir a próxima janela, esta área libera o envio com prioridade para canais estreantes.'}
                  </p>
                </div>
                <div className="pt-2 flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => navigate('/grupos')}
                    className="min-h-[44px] px-5 py-2.5 text-xs font-bold bg-zinc-100 text-zinc-950 hover:bg-white rounded-xl transition-colors"
                  >
                    Ver Grupos Atuais
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/regulamento')}
                    className="min-h-[44px] px-5 py-2.5 text-xs font-semibold border border-white/[0.12] text-zinc-200 hover:border-white/30 rounded-xl transition-colors"
                  >
                    Ler Regulamento
                  </button>
                </div>
              </section>
            ) : (
              <section className="rounded-xl border border-amber-400/25 bg-[#0c0e13] p-6 sm:p-8">
                <form onSubmit={(e) => void handleSubmitPreReg(e)} className="space-y-5">
                  <div className="border-b border-white/[0.08] pb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-mono-tabular text-[11px] font-semibold text-amber-400">
                        LISTA ANTECIPADA · ANO NOVO
                      </p>
                      <h2 className="font-display text-xl font-bold text-white mt-0.5">
                        Reserve seu lugar para a próxima edição
                      </h2>
                    </div>
                    {preRegSlots.limit > 0 && (
                      <span className="font-mono-tabular text-xs font-semibold text-amber-300">
                        {preRegSlots.remaining} vagas restantes
                      </span>
                    )}
                  </div>

                  <div>
                    <label htmlFor="pre-name" className="block text-xs font-medium text-zinc-300 mb-2">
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
                      className="w-full px-4 py-3 min-h-[46px] text-base sm:text-sm bg-[#07090d] border border-white/[0.1] focus:border-amber-400/70 rounded-xl text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                    />
                  </div>

                  {renderChannelField('pre-channel')}

                  {hasCompetedHistory ? (
                    <div className="rounded-xl border border-white/[0.08] bg-[#07090d] p-4 text-xs space-y-1">
                      <p className="text-zinc-200 font-semibold">
                        Canal veterano detectado
                        {alreadyParticipatedMatch ? ` (${alreadyParticipatedMatch.name})` : ''}
                      </p>
                      <p className="text-zinc-400 leading-relaxed">
                        Como este canal já competiu anteriormente, a pré-inscrição fica salva na fila geral logo após os estreantes.
                      </p>
                    </div>
                  ) : (
                    <label className="flex items-start gap-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.04] p-4 cursor-pointer text-xs">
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
                          O sistema cruza automaticamente o histórico do Banco de Canais para confirmar sua prioridade.
                        </span>
                      </div>
                    </label>
                  )}

                  <div>
                    <label htmlFor="pre-notes" className="block text-xs font-medium text-zinc-300 mb-2">
                      Estilo de edição ou recado (opcional)
                    </label>
                    <textarea
                      id="pre-notes"
                      rows={3}
                      maxLength={400}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ex: After Effects · AMV / Velocity / 3D Motion..."
                      className="w-full px-4 py-3 text-base sm:text-sm bg-[#07090d] border border-white/[0.1] focus:border-amber-400/70 rounded-xl text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                    />
                  </div>

                  {errorMsg && (
                    <div className="border border-red-500/40 bg-red-950/30 px-4 py-3 rounded-xl text-xs text-red-200 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-white/[0.08]">
                    <p className="text-[11px] text-zinc-500">
                      Pré-inscrição gratuita e isolada da chave atual.
                    </p>
                    <button
                      type="submit"
                      disabled={submitting || !channelPreview.ok}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] text-sm font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-xl transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>{submitting ? 'Registrando vaga...' : 'Garantir Pré-Inscrição'}</span>
                    </button>
                  </div>
                </form>
              </section>
            )
          ) : approvedMatch ? (
            <section className="rounded-xl border border-amber-400/35 bg-[#0c0e13] p-6 sm:p-8 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <ParticipantAvatar
                    name={approvedMatch.name}
                    channelName={approvedMatch.channelName}
                    avatarUrl={approvedMatch.avatarUrl}
                    channelUrl={approvedMatch.channelUrl}
                    youtubeUrl={approvedMatch.youtubeUrl}
                    sizeClass="w-16 h-16"
                  />
                  <div className="space-y-1 min-w-0">
                    <p className="font-mono-tabular text-[11px] font-semibold text-amber-400">
                      INSCRIÇÃO APROVADA · CONFIRMADO NA CHAVE
                    </p>
                    <h2 className="font-display text-2xl font-bold text-white">
                      {approvedMatch.name} está no{' '}
                      {approvedGroup?.name || `Grupo ${approvedMatch.groupId.toUpperCase()}`}!
                    </h2>
                    <p className="text-xs text-zinc-400">
                      Seu canal foi confirmado pela organização e já compete oficialmente.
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

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.08] text-xs">
                <span className="text-zinc-400 font-mono-tabular">
                  Vaga #{approvedMatch.slotOrder} · {approvedMatch.channelName || approvedMatch.name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearLocalRegistrationReceipt();
                    setReceipt(null);
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Inscrever outro canal</span>
                </button>
              </div>
            </section>
          ) : !isRegistrationOpen ? (
            <section className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-8 sm:p-10 text-center space-y-5">
              <div className="w-12 h-12 mx-auto rounded-xl border border-white/[0.1] bg-[#07090d] flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6 text-zinc-300" />
              </div>
              <div className="space-y-2 max-w-md mx-auto">
                <h2 className="font-display text-2xl font-bold text-white">
                  {registrationMode === 'paused'
                    ? 'As inscrições estão temporariamente pausadas'
                    : 'As inscrições desta edição foram encerradas'}
                </h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  {registrationMode === 'paused'
                    ? 'A organização pausou novos envios momentaneamente.'
                    : 'Todas as vagas desta edição já foram preenchidas.'}{' '}
                  {hasFutureReopen && config.registrationOpensAt
                    ? `A próxima janela abre em ${formatDateTimeBR(config.registrationOpensAt)}.`
                    : 'Acompanhe as chaves ao vivo ou confira o regulamento.'}
                </p>
              </div>
              <div className="pt-2 flex flex-wrap justify-center gap-3">
                {!isPreRegHidden && isPreRegOpen && (
                  <button
                    type="button"
                    onClick={() => setMode('new_year')}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold bg-amber-400 text-zinc-950 hover:bg-amber-300 rounded-xl transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Pré-Inscrição Ano Novo</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/chaveamento')}
                  className="min-h-[44px] px-5 py-2.5 text-xs font-bold bg-zinc-100 text-zinc-950 hover:bg-white rounded-xl transition-colors"
                >
                  Ir para o Mata-Mata
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/regulamento')}
                  className="min-h-[44px] px-5 py-2.5 text-xs font-semibold border border-white/[0.12] text-zinc-200 hover:border-white/30 rounded-xl transition-colors"
                >
                  Ler Regulamento
                </button>
              </div>
            </section>
          ) : receipt ? (
            <section className="rounded-xl border border-emerald-500/35 bg-[#0c0e13] p-6 sm:p-8 space-y-6">
              <div className="flex items-start gap-4">
                <ParticipantAvatar
                  name={receipt.name}
                  channelName={receipt.channelHandle}
                  avatarUrl={receipt.avatarUrl}
                  channelUrl={receipt.channelUrl}
                  sizeClass="w-14 h-14"
                />
                <div className="space-y-1.5 min-w-0">
                  <p className="font-mono-tabular text-[11px] font-semibold text-emerald-400">
                    PROTOCOLO REGISTRADO · EM ANÁLISE
                  </p>
                  <h2 className="font-display text-2xl font-bold text-white">
                    {receipt.name}, sua inscrição foi enviada!
                  </h2>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    A organização vai validar seu canal ({receipt.channelHandle}). Assim que seu editor entrar nos grupos A–H, esta página mostrará sua chave diretamente.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#07090d] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Youtube className="w-4 h-4 text-red-400 shrink-0" />
                  <span className="text-zinc-200 font-medium truncate">{receipt.channelUrl}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void copyReceiptCode(receipt.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-white transition-colors"
                  >
                    {copiedId === receipt.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span className="font-mono-tabular">
                      {copiedId === receipt.id ? 'Copiado' : receipt.id.slice(0, 12)}
                    </span>
                  </button>
                  <a
                    href={isSafeHttpUrl(receipt.channelUrl) ? receipt.channelUrl : undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-white transition-colors"
                  >
                    <span>Canal</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => navigate('/grupos')}
                  className="min-h-[44px] px-5 py-2.5 text-xs font-bold bg-zinc-100 text-zinc-950 hover:bg-white rounded-xl transition-colors whitespace-nowrap"
                >
                  Ver grupos do campeonato
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearLocalRegistrationReceipt();
                    setReceipt(null);
                  }}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3 text-xs text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Inscrever outro canal</span>
                </button>
              </div>
            </section>
          ) : (
            <section className="rounded-xl border border-white/[0.1] bg-[#0c0e13] p-6 sm:p-8">
              <form onSubmit={(e) => void handleSubmitCurrent(e)} className="space-y-5">
                <div className="border-b border-white/[0.08] pb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono-tabular text-[11px] font-semibold text-amber-400">
                      FORMULÁRIO OFICIAL · {config.edition}
                    </p>
                    <h2 className="font-display text-xl font-bold text-white mt-0.5">
                      Identificação do Editor e Canal
                    </h2>
                  </div>
                  <span className="font-mono-tabular text-xs text-zinc-400">
                    {realParticipants.length}/{totalCapacity} vagas
                  </span>
                </div>

                <div>
                  <label htmlFor="reg-name" className="block text-xs font-medium text-zinc-300 mb-2">
                    Nome artístico (vulgo) *
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: JP Edits"
                    className="w-full px-4 py-3 min-h-[46px] text-base sm:text-sm bg-[#07090d] border border-white/[0.1] focus:border-amber-400/70 rounded-xl text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                  />
                </div>

                {renderChannelField('reg-channel')}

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
                    placeholder="Ex: After Effects · AMV / Velocity / Flow / 3D Motion..."
                    className="w-full px-4 py-3 text-base sm:text-sm bg-[#07090d] border border-white/[0.1] focus:border-amber-400/70 rounded-xl text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
                  />
                </div>

                {errorMsg && (
                  <div className="border border-red-500/40 bg-red-950/30 px-4 py-3 rounded-xl text-xs text-red-200 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-white/[0.08]">
                  <p className="text-[11px] text-zinc-500">
                    Envio gratuito com validação manual do canal pela organização.
                  </p>
                  <button
                    type="submit"
                    disabled={submitting || !channelPreview.ok}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] text-sm font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-xl transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                  >
                    <Send className="w-4 h-4" />
                    <span>{submitting ? 'Enviando inscrição...' : 'Enviar inscrição'}</span>
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>

        {/* Right Context Rail: Capacity + Live A-H Occupancy + Guide + Partners */}
        <aside className="lg:col-span-5 space-y-5">
          {mode === 'new_year' && !isPreRegHidden ? (
            <section className="rounded-xl border border-amber-400/25 bg-[#0c0e13] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono-tabular text-xs font-semibold text-amber-400">
                  VAGAS NA PRÉ-LISTA · ANO NOVO
                </p>
                <span className="font-mono-tabular text-xs font-bold text-white">
                  {preRegSlots.limit > 0
                    ? `${preRegSlots.count}/${preRegSlots.limit}`
                    : `${preRegSlots.count} confirmados`}
                </span>
              </div>

              {preRegSlots.limit > 0 ? (
                <div className="space-y-2">
                  <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        preRegSlots.isFull ? 'bg-red-400' : 'bg-amber-400'
                      }`}
                      style={{ width: `${preRegSlots.percentUsed}%` }}
                    />
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {preRegSlots.isFull
                      ? 'Limite atingido — pré-inscrição encerrada automaticamente.'
                      : preRegSlots.open
                        ? `Restam ${preRegSlots.remaining} vagas confirmadas antes do fechamento automático.`
                        : preRegSlots.hasFutureSchedule
                          ? `Abertura programada para ${formatDateTimeBR(preRegSlots.scheduledOpenIso)}.`
                          : 'Aguardando liberação pelo organizador.'}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {preRegSlots.open
                    ? 'Pré-inscrição aberta sem limite fixo. A confirmação oficial é validada pelo organizador.'
                    : preRegSlots.hasFutureSchedule
                      ? `Abertura programada para ${formatDateTimeBR(preRegSlots.scheduledOpenIso)}.`
                      : 'A lista será liberada quando o organizador abrir a próxima janela.'}
                </p>
              )}

              {preRegSlots.hasFutureSchedule && preRegSlots.scheduledOpenIso && (
                <div className="pt-3 border-t border-white/[0.08]">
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
            <section className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono-tabular text-xs font-semibold text-amber-400">
                  OCUPAÇÃO DAS CHAVES A–H
                </p>
                <span className="font-mono-tabular text-xs font-bold text-white">
                  {realParticipants.length}/{totalCapacity} ({currentPercent}%)
                </span>
              </div>

              <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-amber-400 transition-all duration-300"
                  style={{ width: `${currentPercent}%` }}
                />
              </div>

              {sortedGroups.length > 0 && (
                <div className="grid grid-cols-4 gap-2 pt-1">
                  {sortedGroups.map((grp) => {
                    const count = realParticipants.filter((p) => p.groupId === grp.id).length;
                    const isFull = count >= slotsPerGroup;
                    return (
                      <button
                        key={grp.id}
                        type="button"
                        onClick={() => navigate(`/grupos/${grp.id}`)}
                        className={`rounded-lg border px-2 py-2 text-center transition-colors ${
                          isFull
                            ? 'border-amber-400/30 bg-amber-400/[0.06] text-amber-200 hover:border-amber-400/60'
                            : 'border-white/[0.08] bg-[#07090d] text-zinc-300 hover:border-white/25'
                        }`}
                      >
                        <p className="text-[11px] font-bold">Grupo {grp.letter}</p>
                        <p className="font-mono-tabular text-[11px] text-zinc-400">
                          {count}/{slotsPerGroup}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}

              {config.prep64Staged && !is64Format && (
                <p className="text-[11px] text-amber-300/90 border-t border-white/[0.06] pt-3 leading-relaxed">
                  Próxima temporada sendo preparada para expansão de até 64 vagas (8 grupos × 8 editores) mantendo a edição atual intacta.
                </p>
              )}
            </section>
          )}

          {hasFutureReopen && config.registrationOpensAt && (
            <section className="rounded-xl border border-emerald-500/35 bg-[#0c0e13] p-5">
              <CountdownTimer
                targetIso={config.registrationOpensAt}
                label="Reabertura Automática · Nova Edição"
                phase="until_start"
                subtitle={`Agendado para ${formatDateTimeBR(config.registrationOpensAt)}.`}
              />
            </section>
          )}

          <section className="rounded-xl border border-white/[0.08] bg-[#0c0e13] divide-y divide-white/[0.06] overflow-hidden">
            <div className="px-5 py-3.5 bg-white/[0.02]">
              <h2 className="font-display text-sm font-bold text-white">
                {mode === 'new_year' && !isPreRegHidden
                  ? 'Como funciona a Pré-Inscrição'
                  : 'Etapas até entrar no sorteio'}
              </h2>
            </div>
            {(mode === 'new_year' && !isPreRegHidden
              ? [
                  {
                    step: '01',
                    title: 'Consulta automática no banco',
                    desc: 'Cruzamos seu @ com as edições anteriores para identificar estreantes automaticamente.',
                  },
                  {
                    step: '02',
                    title: 'Controle seguro de vagas',
                    desc: 'O painel fecha ao atingir o teto configurado, evitando fila dupla ou excesso.',
                  },
                  {
                    step: '03',
                    title: 'Chamada direta pelo organizador',
                    desc: 'Na virada da nova edição, os confirmados entram direto para o sorteio oficial.',
                  },
                ]
              : [
                  {
                    step: '01',
                    title: 'Envie o canal oficial',
                    desc: 'Buscamos a foto e o nome do YouTube automaticamente pelo seu @ ou URL.',
                  },
                  {
                    step: '02',
                    title: 'Validação e registro histórico',
                    desc: 'A organização verifica o canal e guarda sua participação no banco permanente.',
                  },
                  {
                    step: '03',
                    title: 'Sorteio nos Grupos A–H',
                    desc: `Os aprovados são sorteados para disputar vaga rumo ao mata-mata${is64Format ? ' (64 vagas · 16-avos)' : ''}.`,
                  },
                ]
            ).map((item) => (
              <div key={item.step} className="px-5 py-3.5 flex items-start gap-3.5">
                <span className="font-mono-tabular text-xs font-bold text-amber-400 pt-0.5 shrink-0">
                  {item.step}
                </span>
                <div className="space-y-0.5">
                  <h3 className="text-xs font-semibold text-zinc-100">{item.title}</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </section>

          {partnerList.length > 0 && (
            <section
              aria-label="Organização e YouTubers parceiros"
              className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
                <div className="flex items-center gap-2">
                  <Youtube className="w-4 h-4 text-red-400 shrink-0" />
                  <h2 className="font-display text-xs font-semibold text-white">
                    Organização & Parceiros ({partnerList.length})
                  </h2>
                </div>
                <span className="font-mono-tabular text-[11px] text-amber-400">Apoio Oficial</span>
              </div>

              <div className="space-y-2">
                {[...partnerList]
                  .sort((a, b) => Number(Boolean(b.isOrganizer)) - Number(Boolean(a.isOrganizer)))
                  .map((partner) => {
                    const safeUrl = isSafeHttpUrl(partner.channelUrl) ? partner.channelUrl : '';
                    const isOrg = Boolean(partner.isOrganizer);
                    const inner = (
                      <>
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={
                              isOrg ? 'ring-2 ring-amber-400/75 rounded-full shrink-0' : 'shrink-0'
                            }
                          >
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
                      ? 'flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-amber-400/35 bg-amber-400/[0.06] hover:border-amber-400/70 transition-colors'
                      : 'flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-white/[0.07] bg-[#07090d] hover:border-white/20 transition-colors';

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
      </div>

      {/* Filterable & Searchable Confirmed Roster (supports 32 or 64 slots) */}
      <section className="space-y-5 pt-8 border-t border-white/[0.08]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-mono-tabular font-semibold text-amber-400">
              LISTA OFICIAL DA EDIÇÃO
            </p>
            <h2 className="font-display text-2xl font-bold text-white mt-0.5">
              Editores Confirmados ({realParticipants.length}/{totalCapacity})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:flex-initial sm:w-64">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder="Buscar editor ou canal..."
                className="w-full pl-9 pr-3 py-2 min-h-[40px] text-base sm:text-xs bg-[#0c0e13] border border-white/[0.1] focus:border-amber-400/70 rounded-xl text-white placeholder:text-zinc-600 focus:outline-none transition-colors"
              />
            </div>

            <button
              type="button"
              onClick={() => navigate('/grupos')}
              className="min-h-[40px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200 border border-white/[0.1] hover:border-white/25 rounded-xl bg-[#0c0e13] transition-colors whitespace-nowrap shrink-0"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Abrir Grupos</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {sortedGroups.length > 0 && realParticipants.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRosterGroupFilter('all')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                rosterGroupFilter === 'all'
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'border border-white/[0.08] bg-[#0c0e13] text-zinc-400 hover:text-white'
              }`}
            >
              Todos ({realParticipants.length})
            </button>
            {sortedGroups.map((grp) => {
              const gCount = realParticipants.filter((p) => p.groupId === grp.id).length;
              return (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => setRosterGroupFilter(grp.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-mono-tabular font-semibold transition-colors whitespace-nowrap ${
                    rosterGroupFilter === grp.id
                      ? 'bg-amber-400 text-zinc-950'
                      : 'border border-white/[0.08] bg-[#0c0e13] text-zinc-400 hover:text-white'
                  }`}
                >
                  {grp.letter} · {gCount}
                </button>
              );
            })}
          </div>
        )}

        {filteredRoster.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0c0e13] p-8 text-center text-xs text-zinc-500">
            {realParticipants.length === 0
              ? 'Nenhum editor confirmado ainda — envie seu canal acima para participar desta edição.'
              : 'Nenhum editor encontrado com esse filtro.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredRoster.map((p) => {
              const grp = groups.find((g) => g.id === p.groupId);
              const safeChannel = p.channelUrl && isSafeHttpUrl(p.channelUrl) ? p.channelUrl : '';
              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-3.5 flex items-center justify-between gap-3"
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
                      <p className="text-sm font-semibold text-white truncate">{p.name}</p>
                      <p className="text-[11px] text-zinc-400 truncate font-mono-tabular">
                        {grp?.name || `Grupo ${p.groupId.toUpperCase()}`} · #{p.slotOrder}
                      </p>
                    </div>
                  </div>
                  {safeChannel && (
                    <a
                      href={safeChannel}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Abrir canal de ${p.name}`}
                      className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-zinc-400 hover:text-white border border-white/[0.08] hover:border-white/25 rounded-lg shrink-0 transition-colors"
                    >
                      <Youtube className="w-4 h-4 text-red-400" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </motion.div>
  );
}
