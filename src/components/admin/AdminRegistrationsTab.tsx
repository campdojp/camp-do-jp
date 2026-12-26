import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Dices,
  Download,
  Edit2,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Layers,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Youtube,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { isSafeHttpUrl } from '../../config/constants';
import { useRouter } from '../../context/RouterContext';
import {
  ensureChampionshipInitialized,
  generateSecretNewYearToken,
  saveChampionshipConfig,
  updateVotingFocusConfig,
} from '../../services/championshipService';
import {
  approveRegistrationOnly,
  approveRegistrationToGroup,
  archiveClosedRegistrationsToRegistry,
  batchPreRegistrationAction,
  batchReviewRegistrations,
  deletePreRegistration,
  deleteRegistration,
  pickRandomAvailableGroupId,
  rejectRegistration,
  reopenRegistrationAsPending,
  setPreRegistrationConfirmationAndSyncCount,
  syncChannelRegistryFromCurrentData,
  toChannelRegistryKey,
  updateRegistrationDetails,
} from '../../services/registrationService';
import { lookupYouTubeMetadata } from '../../services/youtubeLookupService';
import type {
  AuthSessionState,
  ChampionshipConfig,
  ChannelRegistryRecord,
  Group,
  Matchup,
  Participant,
  PreRegistrationRecord,
  PreRegistrationStatus,
  RegistrationMode,
  RegistrationRecord,
  RegistrationStatus,
  YouTubeLookupResult,
} from '../../types/championship';
import {
  formatDateTimeBR,
  resolvePreRegistrationSlots,
  resolveRegistrationMode,
} from '../../utils/votingRules';
import { ParticipantAvatar } from '../ParticipantAvatar';
import { Admin64SlotPrepCard } from './Admin64SlotPrepCard';
import {
  type AdminActionRunner,
  formatTimestamp,
  parseDatetimeLocalInput,
  toDatetimeLocalValue,
} from './adminUtils';

function sanitizeCsvCell(raw: unknown): string {
  const str = String(raw ?? '').replace(/\r?\n/g, ' ').trim();
  const guarded = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${guarded.replace(/"/g, '""')}"`;
}

function downloadCsvRows(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

interface AdminRegistrationsTabProps {
  authSession: AuthSessionState;
  config: ChampionshipConfig;
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  groups: Group[];
  matchups?: Matchup[];
  participants: Participant[];
  registrations: RegistrationRecord[];
  preRegistrations: PreRegistrationRecord[];
  channelRegistry: ChannelRegistryRecord[];
  isPreviewDemo: boolean;
  busyAction: string | null;
  nowMs: number;
  runAction: AdminActionRunner;
  onNotify: (feedback: { type: 'success' | 'error'; text: string }) => void;
  onOpenDramaticDrawStage: (sourceOverride?: 'participants' | 'approved_waiting') => void;
  onOpenParticipantEditor: (p: Participant) => void;
  regVerifyMap: Record<string, YouTubeLookupResult>;
  setRegVerifyMap: React.Dispatch<React.SetStateAction<Record<string, YouTubeLookupResult>>>;
  regCustomAvatarMap: Record<string, string>;
  setRegCustomAvatarMap: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}

export function AdminRegistrationsTab({
  authSession,
  config,
  configDraft,
  setConfigDraft,
  groups,
  matchups = [],
  participants,
  registrations,
  preRegistrations,
  channelRegistry,
  isPreviewDemo,
  busyAction,
  nowMs,
  runAction,
  onNotify,
  onOpenDramaticDrawStage,
  onOpenParticipantEditor,
  regVerifyMap,
  setRegVerifyMap,
  regCustomAvatarMap,
  setRegCustomAvatarMap,
}: AdminRegistrationsTabProps) {
  const { navigate } = useRouter();
  const [regSubView, setRegSubView] = useState<'current' | 'new_year' | 'prep64' | 'registry'>(
    'current',
  );
  const [regFilter, setRegFilter] = useState<RegistrationStatus | 'approved_waiting' | 'all'>(
    'pending',
  );
  const [preRegPriorityFilter, setPreRegPriorityFilter] = useState<
    'all' | 'priority_only' | 'confirmed_only' | 'ny64_only'
  >('all');
  const [copiedSecretLink, setCopiedSecretLink] = useState(false);
  const [regSearchTerm, setRegSearchTerm] = useState('');
  const [regBulkVerifying, setRegBulkVerifying] = useState(false);
  const [regVerifyBusy, setRegVerifyBusy] = useState<Record<string, boolean>>({});
  const [regVerifyErr, setRegVerifyErr] = useState<Record<string, string>>({});
  const [regTargetGroupMap, setRegTargetGroupMap] = useState<Record<string, string>>({});
  const [editingRegId, setEditingRegId] = useState<string | null>(null);
  const [editingRegName, setEditingRegName] = useState('');
  const [editingRegChannel, setEditingRegChannel] = useState('');
  const [editingRegNotes, setEditingRegNotes] = useState('');
  const [confirmArchiveOldRegs, setConfirmArchiveOldRegs] = useState(false);
  const [selectedRegIds, setSelectedRegIds] = useState<string[]>([]);
  const [confirmBatchRegDelete, setConfirmBatchRegDelete] = useState(false);
  const [selectedPreIds, setSelectedPreIds] = useState<string[]>([]);
  const [confirmBatchPreDelete, setConfirmBatchPreDelete] = useState(false);

  const regKeyCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of registrations) {
      const k = toChannelRegistryKey(r.channelUrl || r.channelHandle);
      if (!k) continue;
      map.set(k, (map.get(k) || 0) + 1);
    }
    return map;
  }, [registrations]);

  const realParticipantByKey = useMemo(() => {
    const map = new Map<string, Participant>();
    for (const p of participants) {
      if (p.isDemo) continue;
      const k = toChannelRegistryKey(p.channelUrl || p.channelName || p.name);
      if (k) map.set(k, p);
    }
    return map;
  }, [participants]);

  const toggleSelectReg = (id: string) => {
    setConfirmBatchRegDelete(false);
    setSelectedRegIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleSelectPre = (id: string) => {
    setConfirmBatchPreDelete(false);
    setSelectedPreIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const SECRET_NEW_YEAR_EDITION_TAG = 'Ano Novo · 64 Vagas (Geral Secreta)';
  const approvedWaitingCount = registrations.filter(
    (r) => r.status === 'approved' && !r.assignedGroupId,
  ).length;
  const pendingCount = registrations.filter((r) => r.status === 'pending').length;
  const effectiveRegMode = resolveRegistrationMode(configDraft, nowMs);
  const preRegSlots = resolvePreRegistrationSlots(configDraft, nowMs);
  const confirmedPreCount = preRegistrations.filter((p) => p.status === 'confirmed').length;
  const secretEntries = preRegistrations.filter(
    (p) => p.editionTag === SECRET_NEW_YEAR_EDITION_TAG,
  );
  const secretCount = Math.max(
    secretEntries.length,
    Number(configDraft.secretNewYearRegCount) || 0,
  );
  const secretLimit = Math.max(1, Number(configDraft.secretNewYearRegLimit) || 64);
  const secretPercent = Math.min(100, Math.round((secretCount / secretLimit) * 100));
  const secretToken = (configDraft.secretNewYearRegToken || '').trim();
  const secretInviteUrl =
    secretToken && typeof window !== 'undefined'
      ? `${window.location.origin}/inscricao?convite=${encodeURIComponent(secretToken)}`
      : '';

  const existingKeys = new Set<string>();
  const existingHandles = new Set<string>();
  const existingNames = new Set<string>();

  channelRegistry.forEach((rec) => {
    if (rec.hasCompeted) {
      existingKeys.add(rec.channelKey);
      if (rec.channelHandle) existingHandles.add(rec.channelHandle.trim().toLowerCase());
      if (rec.channelUrl) existingHandles.add(rec.channelUrl.trim().toLowerCase());
    }
  });

  participants
    .filter((p) => !p.isDemo)
    .forEach((p) => {
      if (p.name) existingNames.add(p.name.trim().toLowerCase());
      if (p.channelName) existingNames.add(p.channelName.trim().toLowerCase());
      if (p.channelUrl) {
        existingHandles.add(p.channelUrl.trim().toLowerCase());
        existingKeys.add(toChannelRegistryKey(p.channelUrl));
      }
    });
  registrations
    .filter((r) => r.status === 'approved')
    .forEach((r) => {
      if (r.name) existingNames.add(r.name.trim().toLowerCase());
      if (r.channelHandle) existingHandles.add(r.channelHandle.trim().toLowerCase());
      if (r.channelUrl) {
        existingHandles.add(r.channelUrl.trim().toLowerCase());
        existingKeys.add(toChannelRegistryKey(r.channelUrl));
      }
    });

  const checkAlreadyParticipated = (pre: PreRegistrationRecord): boolean => {
    const nm = pre.name.trim().toLowerCase();
    const hd = pre.channelHandle.trim().toLowerCase();
    const ur = pre.channelUrl.trim().toLowerCase();
    const key = toChannelRegistryKey(pre.channelUrl || pre.channelHandle);
    return (
      existingKeys.has(key) ||
      existingNames.has(nm) ||
      existingHandles.has(hd) ||
      existingHandles.has(ur)
    );
  };

  const setPresetReopenNewYear = () => {
    const now = new Date();
    const year =
      now.getMonth() === 11 && now.getDate() > 28 ? now.getFullYear() + 1 : now.getFullYear();
    const target = new Date(year, 11, 28, 19, 0, 0);
    const targetIso =
      target.getTime() > Date.now()
        ? target.toISOString()
        : new Date(Date.now() + 7 * 86400000).toISOString();
    setConfigDraft({
      ...configDraft,
      registrationOpensAt: targetIso,
      registrationOpensAtMs: Date.parse(targetIso) || 0,
    });
  };

  const setPresetPreOpenTomorrowOrNewYear = () => {
    const now = new Date();
    const year =
      now.getMonth() === 11 && now.getDate() > 28 ? now.getFullYear() + 1 : now.getFullYear();
    const target = new Date(year, 11, 26, 19, 0, 0);
    const targetIso =
      target.getTime() > Date.now()
        ? target.toISOString()
        : new Date(Date.now() + 3 * 86400000).toISOString();
    setConfigDraft({
      ...configDraft,
      preRegistrationOpensAt: targetIso,
      preRegistrationOpensAtMs: Date.parse(targetIso) || 0,
    });
  };

  return (
    <div className="space-y-5">
      {/* Clean Sub-Navigation Bar */}
      <div className="rounded-xl border border-white/[0.07] bg-[#0c0e13] px-4 sm:px-5 pt-4 sm:pt-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-white">Central de Inscrições</h2>
            <p className="text-xs text-zinc-400">
              Fila da edição atual com ações em lote, pré-inscrição de Ano Novo, preparo seguro para 64 vagas e histórico permanente de canais.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                const nextHidden = !(
                  configDraft.votingFocusMode ?? configDraft.preRegistrationHidden
                );
                const nextConfig: ChampionshipConfig = {
                  ...configDraft,
                  votingFocusMode: nextHidden,
                  preRegistrationHidden: nextHidden,
                };
                setConfigDraft(nextConfig);
                void runAction(
                  'toggle-focus-voting-header',
                  async () => {
                    if (isPreviewDemo) {
                      await ensureChampionshipInitialized(false, nextConfig);
                    } else {
                      await saveChampionshipConfig(nextConfig);
                    }
                  },
                  nextHidden
                    ? 'Foco na Votação ATIVADO! Pré-Inscrição ocultada do site público (dados continuam salvos).'
                    : 'Pré-Inscrição visível novamente no site público.',
                );
              }}
              className={`min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                configDraft.votingFocusMode ?? configDraft.preRegistrationHidden
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200 hover:bg-emerald-500/25'
                  : 'bg-[#08090c] border-white/[0.1] text-zinc-200 hover:border-amber-400/50'
              }`}
            >
              {(configDraft.votingFocusMode ?? configDraft.preRegistrationHidden) ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              <span>
                {(configDraft.votingFocusMode ?? configDraft.preRegistrationHidden)
                  ? 'Foco na Votação: ATIVO (Pré Oculta)'
                  : 'Ocultar Pré e Focar na Votação'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/inscricao')}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 text-xs text-zinc-300 border border-white/[0.09] hover:border-white/[0.22] rounded-lg whitespace-nowrap transition-colors"
            >
              <span>Ver /inscricao</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 4-Tab Clean Underline Switcher */}
        <div className="flex items-center gap-2 overflow-x-auto border-t border-white/[0.06] text-xs">
          <button
            type="button"
            onClick={() => setRegSubView('current')}
            className={`min-h-[44px] px-3 py-2.5 border-b-2 font-semibold transition-colors whitespace-nowrap shrink-0 ${
              regSubView === 'current'
                ? 'border-white text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Edição Atual ({registrations.length})
          </button>

          <button
            type="button"
            onClick={() => setRegSubView('new_year')}
            className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2.5 border-b-2 font-semibold transition-colors whitespace-nowrap shrink-0 ${
              regSubView === 'new_year'
                ? 'border-amber-400 text-amber-300'
                : 'border-transparent text-zinc-400 hover:text-amber-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              Pré-Inscrição · Ano Novo (
              {preRegSlots.limit > 0
                ? `${confirmedPreCount}/${preRegSlots.limit}`
                : preRegistrations.length}
              )
            </span>
          </button>

          <button
            type="button"
            onClick={() => setRegSubView('prep64')}
            className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2.5 border-b-2 font-semibold transition-colors whitespace-nowrap shrink-0 ${
              regSubView === 'prep64'
                ? 'border-amber-400 text-amber-300'
                : 'border-transparent text-zinc-400 hover:text-amber-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>
              Preparo 64 Vagas
              {configDraft.tournamentFormat === '64_8x8'
                ? ' · Ao vivo'
                : configDraft.prep64Staged
                  ? ' · Pronto'
                  : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setRegSubView('registry')}
            className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2.5 border-b-2 font-semibold transition-colors whitespace-nowrap shrink-0 ${
              regSubView === 'registry'
                ? 'border-emerald-400 text-emerald-300'
                : 'border-transparent text-zinc-400 hover:text-emerald-200'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Banco de Canais ({channelRegistry.length})</span>
          </button>
        </div>
      </div>

      {regSubView === 'prep64' ? (
        <Admin64SlotPrepCard
          configDraft={configDraft}
          setConfigDraft={setConfigDraft}
          groups={groups}
          participants={participants}
          matchups={matchups}
          registrations={registrations}
          preRegistrations={preRegistrations}
          isPreviewDemo={isPreviewDemo}
          busyAction={busyAction}
          runAction={runAction}
          onJumpToSecretInvite={() => setRegSubView('new_year')}
        />
      ) : regSubView === 'current' ? (
        <>
          {/* Current Edition Quick Status + Scheduled Reopen */}
          <div className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div
                role="group"
                aria-label="Status das inscrições atuais"
                className="inline-flex flex-wrap items-center p-1 border border-white/[0.08] bg-[#07090d] rounded-xl self-start gap-1"
              >
                {(
                  [
                    { id: 'open', label: 'Abertas' },
                    { id: 'paused', label: 'Pausadas' },
                    { id: 'finished', label: 'Finalizadas' },
                  ] as Array<{ id: RegistrationMode; label: string }>
                ).map((opt) => {
                  const active = effectiveRegMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => {
                        const shouldClearPastSchedule =
                          opt.id !== 'open' &&
                          Boolean(configDraft.registrationOpensAt) &&
                          Date.parse(configDraft.registrationOpensAt || '') <= Date.now();
                        const nextOpensAt =
                          opt.id === 'open' || shouldClearPastSchedule
                            ? ''
                            : configDraft.registrationOpensAt || '';
                        const nextConfig: ChampionshipConfig = {
                          ...configDraft,
                          registrationStatus: opt.id,
                          registrationOpen: opt.id === 'open',
                          registrationOpensAt: nextOpensAt,
                          registrationOpensAtMs: nextOpensAt ? Date.parse(nextOpensAt) || 0 : 0,
                        };
                        setConfigDraft(nextConfig);
                        void runAction(
                          `set-reg-mode-${opt.id}`,
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(false);
                            await saveChampionshipConfig(nextConfig);
                          },
                          opt.id === 'open'
                            ? 'Inscrições da edição atual ABERTAS no site.'
                            : opt.id === 'paused'
                              ? 'Inscrições da edição atual PAUSADAS temporariamente.'
                              : 'Inscrições da edição atual FINALIZADAS com sucesso!',
                        );
                      }}
                      className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap ${
                        active
                          ? opt.id === 'open'
                            ? 'bg-emerald-400 text-zinc-950'
                            : opt.id === 'paused'
                              ? 'bg-amber-400 text-zinc-950'
                              : 'bg-zinc-200 text-zinc-950'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {approvedWaitingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenDramaticDrawStage('approved_waiting')}
                    className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap"
                  >
                    <Dices className="w-3.5 h-3.5" />
                    <span>
                      Sortear {approvedWaitingCount} Aprovado
                      {approvedWaitingCount > 1 ? 's' : ''} no Palco →
                    </span>
                  </button>
                )}

                {registrations.length > 0 &&
                  (confirmArchiveOldRegs ? (
                    <div className="inline-flex items-center gap-1.5 border border-amber-500/60 bg-amber-950/20 px-2.5 py-1 rounded-sm text-xs">
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => {
                          setConfirmArchiveOldRegs(false);
                          void runAction(
                            'archive-old-regs',
                            async () => {
                              await archiveClosedRegistrationsToRegistry({
                                registrations,
                                edition: config.edition,
                              });
                            },
                            'Fila da edição antiga limpa! Todos os canais ficaram salvos no Banco de Canais.',
                          );
                        }}
                        className="px-2.5 py-1.5 font-semibold bg-amber-400 text-zinc-950 rounded-sm"
                      >
                        Confirmar Limpeza ({registrations.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmArchiveOldRegs(false)}
                        className="px-2 py-1.5 text-zinc-400 hover:text-white"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => setConfirmArchiveOldRegs(true)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs text-zinc-300 border border-zinc-800 hover:border-amber-400/50 rounded-sm whitespace-nowrap"
                    >
                      <Database className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Arquivar & Limpar Fila Passada</span>
                    </button>
                  ))}
              </div>
            </div>

            <div className="border-t border-zinc-800/80 pt-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-zinc-300">
                <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  Agendar reabertura da Edição Atual
                  {configDraft.registrationOpensAt
                    ? ` · Programada: ${formatDateTimeBR(configDraft.registrationOpensAt)}`
                    : ''}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="datetime-local"
                  aria-label="Data de reabertura automática das inscrições atuais"
                  value={toDatetimeLocalValue(configDraft.registrationOpensAt || '')}
                  onChange={(e) => {
                    const parsed = parseDatetimeLocalInput(e.target.value);
                    setConfigDraft({
                      ...configDraft,
                      registrationOpensAt: parsed.iso,
                      registrationOpensAtMs: parsed.ms,
                    });
                  }}
                  className="px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white text-xs"
                />
                <button
                  type="button"
                  onClick={setPresetReopenNewYear}
                  className="px-2.5 py-1.5 border border-zinc-800 hover:border-zinc-600 text-zinc-300 rounded-sm"
                >
                  Sugerir Fim de Ano
                </button>
                {configDraft.registrationOpensAt && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfigDraft({
                        ...configDraft,
                        registrationOpensAt: '',
                        registrationOpensAtMs: 0,
                      })
                    }
                    className="px-2.5 py-1.5 text-zinc-400 hover:text-white border border-zinc-800 rounded-sm"
                  >
                    Limpar
                  </button>
                )}
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runAction(
                      'save-reg-schedule',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(false);
                        await saveChampionshipConfig(configDraft);
                      },
                      configDraft.registrationOpensAt
                        ? `Reabertura programada para ${formatDateTimeBR(configDraft.registrationOpensAt)}!`
                        : 'Agendamento de reabertura limpo e salvo.',
                    )
                  }
                  className="px-3 py-1.5 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                >
                  Salvar Horário
                </button>
              </div>
            </div>
          </div>

          {/* Filter Strip + Search + CSV Export + Bulk Verify */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 border border-white/[0.08] bg-[#0c0e13] rounded-xl text-xs">
              {(
                [
                  ['pending', `Pendentes (${pendingCount})`],
                  ['approved_waiting', `Aprovados s/ Grupo (${approvedWaitingCount})`],
                  [
                    'approved',
                    `Aprovados (${registrations.filter((r) => r.status === 'approved').length})`,
                  ],
                  [
                    'rejected',
                    `Recusados (${registrations.filter((r) => r.status === 'rejected').length})`,
                  ],
                  ['all', `Todos (${registrations.length})`],
                ] as const
              ).map(([st, lbl]) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setRegFilter(st);
                    setSelectedRegIds([]);
                    setConfirmBatchRegDelete(false);
                  }}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap ${
                    regFilter === st
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="search"
                value={regSearchTerm}
                onChange={(e) => setRegSearchTerm(e.target.value)}
                placeholder="Buscar inscrito por nome, @ ou estilo..."
                className="w-full sm:w-64 min-h-[40px] px-3.5 py-2 bg-[#0c0e13] border border-white/[0.09] rounded-xl text-white focus:border-amber-400/50 focus:outline-none"
              />

              {registrations.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const q = regSearchTerm.trim().toLowerCase();
                    const list = registrations.filter((r) => {
                      if (regFilter === 'approved_waiting') {
                        if (!(r.status === 'approved' && !r.assignedGroupId)) return false;
                      } else if (regFilter !== 'all' && r.status !== regFilter) {
                        return false;
                      }
                      if (!q) return true;
                      return (
                        r.name.toLowerCase().includes(q) ||
                        r.channelUrl.toLowerCase().includes(q) ||
                        r.channelHandle.toLowerCase().includes(q) ||
                        (r.notes || '').toLowerCase().includes(q)
                      );
                    });
                    downloadCsvRows(
                      `campjp-inscricoes-${regFilter}.csv`,
                      ['ID', 'Nome', 'Canal', 'URL', 'Status', 'Grupo', 'Notas', 'Enviado Em'],
                      list.map((r) => [
                        r.id,
                        r.name,
                        r.channelHandle,
                        r.channelUrl,
                        r.status,
                        r.assignedGroupId || '',
                        r.notes || '',
                        r.createdAt,
                      ]),
                    );
                    onNotify({
                      type: 'success',
                      text: `CSV exportado com ${list.length} inscrição(ões)!`,
                    });
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.1] hover:border-amber-400/50 bg-[#0c0e13] text-zinc-200 rounded-xl whitespace-nowrap transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Exportar CSV</span>
                </button>
              )}

              {registrations.some((r) => r.status === 'pending') && (
                <button
                  type="button"
                  disabled={regBulkVerifying}
                  onClick={() => {
                    const pendingList = registrations.filter(
                      (r) => r.status === 'pending' && !regVerifyMap[r.id],
                    );
                    if (pendingList.length === 0) {
                      onNotify({
                        type: 'success',
                        text: 'Todos os canais pendentes já foram verificados nesta sessão.',
                      });
                      return;
                    }
                    void (async () => {
                      setRegBulkVerifying(true);
                      let okCount = 0;
                      for (const r of pendingList) {
                        setRegVerifyBusy((prev) => ({ ...prev, [r.id]: true }));
                        try {
                          const meta = await lookupYouTubeMetadata({
                            channelUrl: r.channelUrl,
                          });
                          setRegVerifyMap((prev) => ({ ...prev, [r.id]: meta }));
                          const verifiedAvatar = meta.avatarUrl;
                          if (verifiedAvatar) {
                            setRegCustomAvatarMap((prev) =>
                              prev[r.id] ? prev : { ...prev, [r.id]: verifiedAvatar },
                            );
                          }
                          okCount += 1;
                        } catch (err) {
                          setRegVerifyErr((prev) => ({
                            ...prev,
                            [r.id]:
                              err instanceof Error
                                ? err.message
                                : 'Não foi possível validar este canal.',
                          }));
                        } finally {
                          setRegVerifyBusy((prev) => ({ ...prev, [r.id]: false }));
                        }
                      }
                      setRegBulkVerifying(false);
                      onNotify({
                        type: 'success',
                        text: `Verificação em lote concluída: ${okCount}/${pendingList.length} canais reconhecidos no YouTube.`,
                      });
                    })();
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-white/[0.1] hover:border-amber-400/50 bg-[#0c0e13] text-zinc-100 rounded-xl disabled:opacity-45 whitespace-nowrap transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${regBulkVerifying ? 'animate-spin' : ''}`} />
                  <span>
                    {regBulkVerifying ? 'Verificando pendentes...' : 'Verificar Todos Pendentes'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Current Registrations List */}
          {(() => {
            const q = regSearchTerm.trim().toLowerCase();
            const visibleRegs = registrations.filter((r) => {
              if (regFilter === 'approved_waiting') {
                if (!(r.status === 'approved' && !r.assignedGroupId)) return false;
              } else if (regFilter !== 'all' && r.status !== regFilter) {
                return false;
              }
              if (!q) return true;
              return (
                r.name.toLowerCase().includes(q) ||
                r.channelUrl.toLowerCase().includes(q) ||
                r.channelHandle.toLowerCase().includes(q) ||
                (r.notes || '').toLowerCase().includes(q)
              );
            });

            if (visibleRegs.length === 0) {
              return (
                <div className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-10 text-center text-xs text-zinc-500">
                  Nenhum inscrito encontrado com esse filtro.
                </div>
              );
            }

            const fewestGroup =
              [...groups].sort((a, b) => {
                const countA = participants.filter((p) => p.groupId === a.id && !p.isDemo).length;
                const countB = participants.filter((p) => p.groupId === b.id && !p.isDemo).length;
                return countA - countB || a.order - b.order;
              })[0]?.id || 'a';

            const allVisibleSelected =
              visibleRegs.length > 0 && visibleRegs.every((r) => selectedRegIds.includes(r.id));

            const runBatchReg = (
              decision: 'approved_waiting' | 'approved_auto_group' | 'rejected' | 'pending' | 'delete',
              label: string,
            ) => {
              const targetIds = selectedRegIds.filter((id) =>
                registrations.some((r) => r.id === id),
              );
              if (targetIds.length === 0) return;
              void runAction(
                `batch-reg-${decision}`,
                async () => {
                  if (isPreviewDemo) await ensureChampionshipInitialized(false);
                  const res = await batchReviewRegistrations({
                    registrationIds: targetIds,
                    decision,
                  });
                  setSelectedRegIds([]);
                  setConfirmBatchRegDelete(false);
                  if (res.affectedCount === 0) {
                    throw new Error('Nenhuma inscrição elegível foi alterada.');
                  }
                },
                `${label}: ${targetIds.length} inscrição(ões) atualizada(s) em lote!`,
              );
            };

            return (
              <div className="space-y-4">
                {/* Selection & Sticky Batch Action Toolbar */}
                <div className="rounded-xl border border-white/[0.08] bg-[#0c0e13] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-zinc-200 font-medium select-none">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={() => {
                          setConfirmBatchRegDelete(false);
                          if (allVisibleSelected) {
                            setSelectedRegIds([]);
                          } else {
                            setSelectedRegIds(visibleRegs.map((r) => r.id));
                          }
                        }}
                        className="accent-amber-400 w-4 h-4 rounded"
                      />
                      <span>
                        {allVisibleSelected
                          ? `Todos os ${visibleRegs.length} visíveis selecionados`
                          : `Selecionar visíveis (${visibleRegs.length})`}
                      </span>
                    </label>
                    {selectedRegIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRegIds([]);
                          setConfirmBatchRegDelete(false);
                        }}
                        className="text-zinc-400 hover:text-white underline underline-offset-4"
                      >
                        Limpar seleção ({selectedRegIds.length})
                      </button>
                    )}
                  </div>

                  {selectedRegIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() =>
                          runBatchReg('approved_waiting', 'Aprovados para aguardar sorteio')
                        }
                        className="min-h-[34px] px-3 py-1.5 rounded-lg font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 disabled:opacity-45"
                      >
                        Aprovar p/ Sorteio ({selectedRegIds.length})
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() =>
                          runBatchReg(
                            'approved_auto_group',
                            'Aprovados e distribuídos automaticamente (A–H)',
                          )
                        }
                        className="min-h-[34px] px-3 py-1.5 rounded-lg font-semibold bg-zinc-100 hover:bg-white text-zinc-950 disabled:opacity-45"
                      >
                        Aprovar + Alocar Auto (A–H)
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => runBatchReg('rejected', 'Marcados como recusados')}
                        className="min-h-[34px] px-3 py-1.5 rounded-lg font-medium border border-rose-500/35 text-rose-300 hover:bg-rose-500/10 disabled:opacity-45"
                      >
                        Recusar
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => runBatchReg('pending', 'Movidos para pendentes')}
                        className="min-h-[34px] px-3 py-1.5 rounded-lg font-medium border border-white/[0.1] text-zinc-200 hover:border-white/25 disabled:opacity-45"
                      >
                        Pendentes
                      </button>
                      {confirmBatchRegDelete ? (
                        <div className="inline-flex items-center gap-1.5 border border-rose-500/60 bg-rose-950/30 px-2 py-1 rounded-lg">
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() => runBatchReg('delete', 'Excluídos da fila')}
                            className="px-2.5 py-1 rounded font-semibold bg-rose-600 hover:bg-rose-500 text-white"
                          >
                            Confirmar Exclusão ({selectedRegIds.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmBatchRegDelete(false)}
                            className="px-2 py-1 text-zinc-300 hover:text-white"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => setConfirmBatchRegDelete(true)}
                          className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-rose-300 hover:border-rose-500/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Excluir</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {visibleRegs.map((reg) => {
                  const verified = regVerifyMap[reg.id];
                  const verifyErr = regVerifyErr[reg.id];
                  const verifying = Boolean(regVerifyBusy[reg.id]);
                  const selectedGroupId = regTargetGroupMap[reg.id] || '__random__';
                  const assignedGroup = groups.find((g) => g.id === reg.assignedGroupId);
                  const linkedParticipant = reg.assignedParticipantId
                    ? participants.find((p) => p.id === reg.assignedParticipantId)
                    : undefined;
                  const customAvatar = regCustomAvatarMap[reg.id];
                  const effectiveAvatar =
                    (customAvatar !== undefined ? customAvatar : verified?.avatarUrl) ||
                    linkedParticipant?.avatarUrl ||
                    reg.avatarUrl ||
                    '';
                  const isEditingThis = editingRegId === reg.id;
                  const isWaitingGroupAnnouncement =
                    reg.status === 'approved' && !reg.assignedGroupId;

                  const handleVerifyRegChannel = async () => {
                    setRegVerifyBusy((prev) => ({ ...prev, [reg.id]: true }));
                    setRegVerifyErr((prev) => {
                      const next = { ...prev };
                      delete next[reg.id];
                      return next;
                    });
                    try {
                      const meta = await lookupYouTubeMetadata({
                        channelUrl: reg.channelUrl,
                      });
                      setRegVerifyMap((prev) => ({ ...prev, [reg.id]: meta }));
                      const verifiedAvatar = meta.avatarUrl;
                      if (verifiedAvatar && !regCustomAvatarMap[reg.id]) {
                        setRegCustomAvatarMap((prev) => ({
                          ...prev,
                          [reg.id]: verifiedAvatar,
                        }));
                      }
                    } catch (err) {
                      setRegVerifyErr((prev) => ({
                        ...prev,
                        [reg.id]:
                          err instanceof Error
                            ? err.message
                            : 'Não foi possível validar este canal no YouTube.',
                      }));
                    } finally {
                      setRegVerifyBusy((prev) => ({ ...prev, [reg.id]: false }));
                    }
                  };

                  const startEditReg = () => {
                    setEditingRegId(reg.id);
                    setEditingRegName(reg.name);
                    setEditingRegChannel(reg.channelUrl);
                    setEditingRegNotes(reg.notes || '');
                  };

                  const regKey = toChannelRegistryKey(reg.channelUrl || reg.channelHandle);
                  const duplicateCount = regKey ? regKeyCounts.get(regKey) || 0 : 0;
                  const existingParticipantConflict = regKey
                    ? realParticipantByKey.get(regKey)
                    : undefined;
                  const isAlreadyParticipantDifferentId = Boolean(
                    existingParticipantConflict &&
                      existingParticipantConflict.id !== reg.assignedParticipantId,
                  );
                  const isSelected = selectedRegIds.includes(reg.id);

                  return (
                    <div
                      key={reg.id}
                      className={`rounded-xl border p-5 space-y-4 transition-colors ${
                        isSelected
                          ? 'border-amber-400/70 bg-[#10131a]'
                          : isWaitingGroupAnnouncement
                            ? 'border-amber-400/45 bg-[#0c0e13]'
                            : 'border-white/[0.08] bg-[#0c0e13]'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-white/[0.07] pb-4">
                        <div className="flex items-start gap-3.5 min-w-0">
                          <label className="pt-1 cursor-pointer shrink-0">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectReg(reg.id)}
                              aria-label={`Selecionar inscrição de ${reg.name}`}
                              className="accent-amber-400 w-4 h-4 rounded"
                            />
                          </label>
                          <ParticipantAvatar
                            name={reg.name}
                            channelName={verified?.channelName || reg.channelHandle}
                            avatarUrl={effectiveAvatar}
                            channelUrl={reg.channelUrl}
                            sizeClass="w-12 h-12"
                          />
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-display text-base font-bold text-white">
                                {reg.name}
                              </h3>
                              <span
                                className={`text-[11px] font-mono-tabular ${
                                  isWaitingGroupAnnouncement
                                    ? 'text-amber-300'
                                    : reg.status === 'approved'
                                      ? 'text-emerald-400'
                                      : reg.status === 'rejected'
                                        ? 'text-red-400'
                                        : 'text-amber-400'
                                }`}
                              >
                                {isWaitingGroupAnnouncement
                                  ? 'Aprovado · Aguardando Anúncio / Sorteio'
                                  : reg.status === 'approved'
                                    ? `Aprovado (${assignedGroup?.name || reg.assignedGroupId.toUpperCase()})`
                                    : reg.status === 'rejected'
                                      ? 'Recusado'
                                      : 'Aguardando verificação'}
                              </span>
                              {duplicateCount > 1 && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono-tabular font-semibold bg-amber-400/15 border border-amber-400/35 text-amber-200 rounded-md">
                                  <AlertTriangle className="w-3 h-3" />
                                  <span>Canal repetido ({duplicateCount}x)</span>
                                </span>
                              )}
                              {isAlreadyParticipantDifferentId && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono-tabular font-semibold bg-rose-500/15 border border-rose-500/35 text-rose-200 rounded-md">
                                  <span>Já no Grupo {existingParticipantConflict?.groupId.toUpperCase()}</span>
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                              <a
                                href={isSafeHttpUrl(reg.channelUrl) ? reg.channelUrl : undefined}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-zinc-200 hover:text-amber-400 underline underline-offset-4"
                              >
                                <Youtube className="w-3.5 h-3.5 text-red-400 shrink-0" />
                                <span className="truncate max-w-xs">{reg.channelUrl}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                              <span className="font-mono-tabular text-[11px] text-zinc-500">
                                {formatTimestamp(reg.createdAt)}
                              </span>
                            </div>

                            {reg.notes && (
                              <p className="text-xs text-zinc-400 pt-1 leading-relaxed">
                                &ldquo;{reg.notes}&rdquo;
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={verifying}
                            onClick={() => void handleVerifyRegChannel()}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-zinc-700 hover:border-zinc-500 bg-[#121216] text-zinc-100 rounded-sm disabled:opacity-45"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>
                              {verifying ? 'Verificando...' : 'Verificar Canal (YouTube)'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => (isEditingThis ? setEditingRegId(null) : startEditReg())}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-zinc-800 hover:border-zinc-600 text-zinc-200 rounded-sm"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            <span>{isEditingThis ? 'Fechar' : 'Editar'}</span>
                          </button>

                          {reg.status !== 'pending' && (
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() =>
                                void runAction(
                                  `del-reg-${reg.id}`,
                                  () => deleteRegistration(reg.id),
                                  `Registro de inscrição de "${reg.name}" apagado.`,
                                )
                              }
                              aria-label={`Apagar inscrição de ${reg.name}`}
                              className="min-h-[38px] px-2.5 py-2 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Inline Registration Edit Form */}
                      {isEditingThis && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void runAction(
                              `edit-reg-${reg.id}`,
                              async () => {
                                await updateRegistrationDetails({
                                  regId: reg.id,
                                  name: editingRegName,
                                  channelInput: editingRegChannel,
                                  notes: editingRegNotes,
                                  avatarUrl: effectiveAvatar,
                                  linkedParticipant,
                                });
                                setEditingRegId(null);
                              },
                              `Dados da inscrição de "${editingRegName}" atualizados.`,
                            );
                          }}
                          className="border border-zinc-800 bg-[#121216] p-4 rounded-sm space-y-3 text-xs"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-zinc-400 mb-1">
                                Nome / Vulgo do Editor *
                              </label>
                              <input
                                type="text"
                                required
                                maxLength={80}
                                value={editingRegName}
                                onChange={(e) => setEditingRegName(e.target.value)}
                                className="w-full px-3 py-2 bg-[#08080a] border border-zinc-800 rounded-sm text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-zinc-400 mb-1">Canal do YouTube *</label>
                              <input
                                type="text"
                                required
                                value={editingRegChannel}
                                onChange={(e) => setEditingRegChannel(e.target.value)}
                                className="w-full px-3 py-2 bg-[#08080a] border border-zinc-800 rounded-sm text-white"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-zinc-400 mb-1">Observação / Estilo</label>
                            <input
                              type="text"
                              maxLength={300}
                              value={editingRegNotes}
                              onChange={(e) => setEditingRegNotes(e.target.value)}
                              className="w-full px-3 py-2 bg-[#08080a] border border-zinc-800 rounded-sm text-white"
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingRegId(null)}
                              className="px-3 py-1.5 text-zinc-400 hover:text-white border border-zinc-800 rounded-sm"
                            >
                              Cancelar
                            </button>
                            <button
                              type="submit"
                              disabled={Boolean(busyAction)}
                              className="px-4 py-1.5 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm"
                            >
                              Salvar Alterações
                            </button>
                          </div>
                        </form>
                      )}

                      {verified && (
                        <div className="border border-emerald-900/50 bg-emerald-950/15 px-3.5 py-2.5 rounded-sm text-xs flex flex-wrap items-center justify-between gap-3">
                          <span className="text-emerald-300">
                            Canal real encontrado:{' '}
                            <strong className="text-white">
                              {verified.channelName || reg.channelHandle}
                            </strong>
                            {verified.avatarUrl ? ' · Foto oficial carregada ✓' : ''}
                          </span>
                          {verified.channelUrl && isSafeHttpUrl(verified.channelUrl) && (
                            <a
                              href={verified.channelUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-emerald-200 underline underline-offset-4 hover:text-white"
                            >
                              Conferir canal no YouTube
                            </a>
                          )}
                        </div>
                      )}

                      {verifyErr && (
                        <p className="text-xs text-red-300 border border-red-900/50 bg-red-950/20 px-3 py-2 rounded-sm">
                          {verifyErr}
                        </p>
                      )}

                      {reg.status === 'pending' && (
                        <div className="space-y-3 pt-1 text-xs">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-zinc-400 mb-1" htmlFor={`grp-${reg.id}`}>
                                Grupo (caso queira já alocar agora):
                              </label>
                              <select
                                id={`grp-${reg.id}`}
                                value={selectedGroupId}
                                onChange={(e) =>
                                  setRegTargetGroupMap((prev) => ({
                                    ...prev,
                                    [reg.id]: e.target.value,
                                  }))
                                }
                                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                              >
                                <option value="__random__">
                                  Aleatório (sortear grupo disponível) · Sugerido:{' '}
                                  {groups.find((g) => g.id === fewestGroup)?.name ||
                                    fewestGroup.toUpperCase()}
                                </option>
                                {groups.map((g) => {
                                  const exampleCount = participants.filter(
                                    (p) => p.groupId === g.id && p.isDemo,
                                  ).length;
                                  const realCount = participants.filter(
                                    (p) => p.groupId === g.id && !p.isDemo,
                                  ).length;
                                  return (
                                    <option key={g.id} value={g.id}>
                                      {g.name} (
                                      {exampleCount > 0
                                        ? `${exampleCount} exemplo${exampleCount > 1 ? 's' : ''}`
                                        : `${realCount} reais`}
                                      )
                                    </option>
                                  );
                                })}
                              </select>
                            </div>

                            <div>
                              <label
                                className="block text-zinc-400 mb-1"
                                htmlFor={`avatar-${reg.id}`}
                              >
                                URL da Foto / Rosto (puxa do YouTube ou cole outra URL):
                              </label>
                              <input
                                id={`avatar-${reg.id}`}
                                type="url"
                                value={effectiveAvatar}
                                onChange={(e) =>
                                  setRegCustomAvatarMap((prev) => ({
                                    ...prev,
                                    [reg.id]: e.target.value,
                                  }))
                                }
                                placeholder="https://... (opcional)"
                                className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() =>
                                void runAction(
                                  `reject-${reg.id}`,
                                  () =>
                                    rejectRegistration(
                                      reg.id,
                                      authSession.user?.email || 'admin',
                                    ),
                                  `Inscrição de "${reg.name}" recusada.`,
                                )
                              }
                              className="min-h-[38px] px-3.5 py-2 text-xs font-medium text-red-300 border border-red-900/50 hover:border-red-700 rounded-sm disabled:opacity-40"
                            >
                              Recusar
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() =>
                                void runAction(
                                  `approve-wait-${reg.id}`,
                                  async () => {
                                    if (isPreviewDemo) {
                                      await ensureChampionshipInitialized(false);
                                    }
                                    let lookup = regVerifyMap[reg.id];
                                    if (!lookup) {
                                      lookup = await lookupYouTubeMetadata({
                                        channelUrl: reg.channelUrl,
                                      }).catch(() => undefined as unknown as YouTubeLookupResult);
                                    }
                                    const chosenAvatar =
                                      (regCustomAvatarMap[reg.id] || '').trim() ||
                                      lookup?.avatarUrl ||
                                      reg.avatarUrl;
                                    await approveRegistrationOnly({
                                      reg,
                                      adminEmail: authSession.user?.email || 'admin',
                                      verifiedChannelName: lookup?.channelName,
                                      verifiedAvatarUrl: chosenAvatar,
                                      verifiedChannelUrl: lookup?.channelUrl,
                                    });
                                  },
                                  `"${reg.name}" aprovado! Ficou na lista de Aprovados s/ Grupo para você anunciar e sortear no dia.`,
                                )
                              }
                              className="min-h-[38px] px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-40"
                            >
                              Aprovar (Aguardar Sorteio/Anúncio)
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => {
                                const resolvedGroupId =
                                  selectedGroupId === '__random__'
                                    ? pickRandomAvailableGroupId(groups, participants)
                                    : selectedGroupId;
                                const resolvedGroupName =
                                  groups.find((g) => g.id === resolvedGroupId)?.name ||
                                  resolvedGroupId;
                                void runAction(
                                  `approve-${reg.id}`,
                                  async () => {
                                    if (isPreviewDemo) {
                                      await ensureChampionshipInitialized(false);
                                    }
                                    let lookup = regVerifyMap[reg.id];
                                    if (!lookup) {
                                      lookup = await lookupYouTubeMetadata({
                                        channelUrl: reg.channelUrl,
                                      }).catch(() => undefined as unknown as YouTubeLookupResult);
                                    }
                                    const chosenAvatar =
                                      (regCustomAvatarMap[reg.id] || '').trim() ||
                                      lookup?.avatarUrl ||
                                      reg.avatarUrl;
                                    await approveRegistrationToGroup({
                                      reg,
                                      groupId: resolvedGroupId,
                                      participants,
                                      adminEmail: authSession.user?.email || 'admin',
                                      verifiedChannelName: lookup?.channelName,
                                      verifiedAvatarUrl: chosenAvatar,
                                      verifiedChannelUrl: lookup?.channelUrl,
                                    });
                                  },
                                  `"${reg.name}" aprovado e colocado imediatamente no ${resolvedGroupName}!`,
                                );
                              }}
                              className="min-h-[38px] px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40"
                            >
                              Aprovar + Colocar no Grupo
                            </button>
                          </div>
                        </div>
                      )}

                      {reg.status === 'approved' && isWaitingGroupAnnouncement && (
                        <div className="border-t border-zinc-800/80 pt-3 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                          <div className="flex flex-wrap items-center gap-2 flex-1">
                            <select
                              value={selectedGroupId}
                              onChange={(e) =>
                                setRegTargetGroupMap((prev) => ({
                                  ...prev,
                                  [reg.id]: e.target.value,
                                }))
                              }
                              className="px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                            >
                              <option value="__random__">
                                Aleatório (Sugerido:{' '}
                                {groups.find((g) => g.id === fewestGroup)?.name ||
                                  fewestGroup.toUpperCase()}
                                )
                              </option>
                              {groups.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => {
                                const resolvedGroupId =
                                  selectedGroupId === '__random__'
                                    ? pickRandomAvailableGroupId(groups, participants)
                                    : selectedGroupId;
                                const resolvedGroupName =
                                  groups.find((g) => g.id === resolvedGroupId)?.name ||
                                  resolvedGroupId;
                                void runAction(
                                  `assign-wait-${reg.id}`,
                                  async () => {
                                    if (isPreviewDemo) {
                                      await ensureChampionshipInitialized(false);
                                    }
                                    await approveRegistrationToGroup({
                                      reg,
                                      groupId: resolvedGroupId,
                                      participants,
                                      adminEmail: authSession.user?.email || 'admin',
                                      verifiedChannelName: verified?.channelName,
                                      verifiedAvatarUrl: effectiveAvatar,
                                      verifiedChannelUrl: verified?.channelUrl,
                                    });
                                  },
                                  `"${reg.name}" colocado oficialmente no ${resolvedGroupName}!`,
                                );
                              }}
                              className="min-h-[38px] px-3.5 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                            >
                              Colocar no Grupo Agora
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => onOpenDramaticDrawStage('approved_waiting')}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-amber-300 border border-amber-400/50 bg-amber-400/10 hover:bg-amber-400/20 rounded-sm whitespace-nowrap"
                          >
                            <Dices className="w-3.5 h-3.5" />
                            <span>Sortear no Palco ao Vivo →</span>
                          </button>
                        </div>
                      )}

                      {reg.status === 'approved' && !isWaitingGroupAnnouncement && (
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                          <span className="text-zinc-400">
                            {linkedParticipant
                              ? linkedParticipant.youtubeUrl
                                ? `Edit anexada: ${linkedParticipant.editTitle || 'Vídeo configurado ✓'}`
                                : 'Sem vídeo da edit anexado ainda.'
                              : 'Participante alocado no grupo.'}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {linkedParticipant && (
                              <button
                                type="button"
                                onClick={() => onOpenParticipantEditor(linkedParticipant)}
                                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                                <span>Editar Participante / Vídeo & Foto</span>
                              </button>
                            )}
                            {reg.assignedGroupId && (
                              <button
                                type="button"
                                onClick={() => navigate(`/grupos/${reg.assignedGroupId}`)}
                                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
                              >
                                <span>Ver no {assignedGroup?.name || 'Grupo'}</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {reg.status === 'rejected' && (
                        <div className="flex justify-end pt-1 text-xs">
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void runAction(
                                `reopen-reg-${reg.id}`,
                                () => reopenRegistrationAsPending(reg.id),
                                `"${reg.name}" movido de volta para Pendentes.`,
                              )
                            }
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Mover p/ Pendentes</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </>
      ) : regSubView === 'new_year' ? (
        /* NEW YEAR PRE-REGISTRATION & SECRET 64-SLOT INVITE VIEW */
        <div className="space-y-5">
          {/* Quick Public Hide/Show Toggle (Database Preserved) */}
          <div
            className={`rounded-sm border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
              configDraft.preRegistrationHidden
                ? 'border-emerald-500/40 bg-emerald-500/[0.06]'
                : 'border-amber-500/45 bg-amber-500/[0.08]'
            }`}
          >
            <div className="space-y-0.5 min-w-0">
              <p className="font-semibold text-white flex items-center gap-2">
                {configDraft.preRegistrationHidden ? (
                  <EyeOff className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <Eye className="w-4 h-4 text-amber-400 shrink-0" />
                )}
                <span>
                  {configDraft.preRegistrationHidden
                    ? 'Pré-inscrição oculta do site público'
                    : 'Pré-inscrição visível no site público'}
                </span>
              </p>
              <p className="text-zinc-300">
                Os <strong className="font-mono-tabular text-white">{preRegistrations.length}</strong> pré-inscritos continuam intactos no banco abaixo.
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                const nextHidden = !configDraft.preRegistrationHidden;
                void runAction(
                  'toggle-pre-reg-hidden-tab',
                  async () => {
                    if (isPreviewDemo) await ensureChampionshipInitialized(false);
                    const saved = await saveChampionshipConfig({
                      ...configDraft,
                      preRegistrationHidden: nextHidden,
                    });
                    setConfigDraft(saved);
                  },
                  nextHidden
                    ? 'Pré-inscrição de Ano Novo ocultada do público. Todos os dados permanecem salvos.'
                    : 'Pré-inscrição de Ano Novo reexibida no site público.',
                );
              }}
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-sm font-bold whitespace-nowrap disabled:opacity-45 ${
                configDraft.preRegistrationHidden
                  ? 'border border-zinc-700 bg-[#121216] hover:border-amber-400/60 text-zinc-100'
                  : 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
              }`}
            >
              {configDraft.preRegistrationHidden ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" />
              )}
              <span>
                {configDraft.preRegistrationHidden
                  ? 'Reexibir no Site Público'
                  : 'Ocultar do Site Público'}
              </span>
            </button>
          </div>

          {/* 0. Secret General 64-Slot Registration Invite Card */}
          <div className="studio-panel-accent p-5 rounded-sm space-y-4 text-xs">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-amber-300 font-semibold">
                  <KeyRound className="w-4 h-4 shrink-0" />
                  <span>Inscrição Geral Secreta · Edição de Ano Novo (64 Vagas · 8×8 · 16-avos)</span>
                </div>
                <p className="text-zinc-300 max-w-2xl leading-relaxed">
                  Link oculto do site público: visitantes comuns em <code className="text-amber-200">/inscricao</code>{' '}
                  não veem esta opção. Apenas quem abrir o link exclusivo com token consegue garantir vaga na edição de 64 vagas.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runAction(
                      'gen-secret-64-token',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(false);
                        const saved = await generateSecretNewYearToken(true, secretLimit);
                        setConfigDraft(saved);
                      },
                      secretToken
                        ? 'Novo token secreto gerado! O link antigo foi invalidado.'
                        : 'Link secreto de 64 vagas criado e ativado!',
                    )
                  }
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-45"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{secretToken ? 'Gerar Novo Token' : 'Gerar & Ativar Link Secreto (64)'}</span>
                </button>

                {secretToken && (
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => {
                      const nextEnabled = !configDraft.secretNewYearRegEnabled;
                      const nextConfig = {
                        ...configDraft,
                        secretNewYearRegEnabled: nextEnabled,
                      };
                      setConfigDraft(nextConfig);
                      void runAction(
                        'toggle-secret-64',
                        async () => {
                          if (isPreviewDemo) await ensureChampionshipInitialized(false);
                          await saveChampionshipConfig(nextConfig);
                        },
                        nextEnabled
                          ? 'Inscrição secreta de 64 vagas REABERTA.'
                          : 'Inscrição secreta de 64 vagas PAUSADA temporariamente.',
                      );
                    }}
                    className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold rounded-sm border ${
                      configDraft.secretNewYearRegEnabled
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                        : 'border-zinc-700 bg-[#121216] text-zinc-300'
                    }`}
                  >
                    <span>
                      {configDraft.secretNewYearRegEnabled ? 'Link Ativo (Pausar)' : 'Link Pausado (Ativar)'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {secretToken ? (
              <div className="space-y-3 bg-[#08080a] border border-zinc-800/80 p-4 rounded-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-white font-mono-tabular">
                    Vagas preenchidas: {secretCount}/{secretLimit} ({secretPercent}%)
                  </span>
                  <span
                    className={`font-mono-tabular text-[11px] font-semibold ${
                      secretCount >= secretLimit
                        ? 'text-red-400'
                        : configDraft.secretNewYearRegEnabled
                          ? 'text-emerald-400'
                          : 'text-amber-300'
                    }`}
                  >
                    {secretCount >= secretLimit
                      ? 'Lotado (64 vagas preenchidas)'
                      : configDraft.secretNewYearRegEnabled
                        ? 'Link aceitando inscrições'
                        : 'Link pausado'}
                  </span>
                </div>

                <div className="h-2 w-full bg-zinc-900 rounded-sm overflow-hidden">
                  <div
                    style={{ width: `${secretPercent}%` }}
                    className={`h-full transition-all duration-300 ${
                      secretCount >= secretLimit ? 'bg-red-400' : 'bg-amber-400'
                    }`}
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    readOnly
                    value={secretInviteUrl}
                    aria-label="Link secreto de inscrição para 64 vagas"
                    className="flex-1 px-3 py-2 bg-[#121216] border border-zinc-700 rounded-sm text-amber-200 font-mono-tabular text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!secretInviteUrl) return;
                      void navigator.clipboard?.writeText(secretInviteUrl).then(() => {
                        setCopiedSecretLink(true);
                        window.setTimeout(() => setCopiedSecretLink(false), 2000);
                      });
                    }}
                    className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap"
                  >
                    {copiedSecretLink ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedSecretLink ? 'Link Copiado ✓' : 'Copiar Link Secreto'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/inscricao?convite=${encodeURIComponent(secretToken)}`)
                    }
                    className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-zinc-200 border border-zinc-700 hover:border-amber-400/60 rounded-sm whitespace-nowrap"
                  >
                    <span>Testar Página</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1 items-end">
                  <div className="md:col-span-3">
                    <label className="block text-zinc-400 mb-1">Limite secreto (padrão 64)</label>
                    <input
                      type="number"
                      min={1}
                      max={256}
                      value={configDraft.secretNewYearRegLimit ?? 64}
                      onChange={(e) =>
                        setConfigDraft({
                          ...configDraft,
                          secretNewYearRegLimit: Math.max(1, Number(e.target.value) || 64),
                        })
                      }
                      className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-zinc-400 mb-1">Título exibido no link</label>
                    <input
                      type="text"
                      value={configDraft.secretNewYearRegTitle || ''}
                      onChange={(e) =>
                        setConfigDraft({
                          ...configDraft,
                          secretNewYearRegTitle: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-zinc-400 mb-1">Descrição curta</label>
                    <input
                      type="text"
                      value={configDraft.secretNewYearRegDescription || ''}
                      onChange={(e) =>
                        setConfigDraft({
                          ...configDraft,
                          secretNewYearRegDescription: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          'save-secret-copy',
                          async () => {
                            if (isPreviewDemo) await ensureChampionshipInitialized(false);
                            await saveChampionshipConfig(configDraft);
                          },
                          'Configurações do link secreto salvas!',
                        )
                      }
                      className="w-full min-h-[36px] px-3 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                    >
                      Salvar Texto
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-zinc-400">
                Clique em <strong className="text-amber-300">Gerar &amp; Ativar Link Secreto (64)</strong>{' '}
                acima para criar seu convite exclusivo de Ano Novo.
              </p>
            )}
          </div>

          {/* 1. Visibility / Focus on Voting Card */}
          <div className="studio-panel p-5 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
            <div className="space-y-1">
              <h3 className="font-display text-sm font-semibold text-white">
                Visibilidade da Pré-Inscrição & Foco na Votação
              </h3>
              <p className="text-zinc-400 leading-relaxed max-w-2xl">
                Ative para esconder o botão e a aba da pré-inscrição no site público e dar 100% de
                foco à votação atual. Todas as entradas e confirmados ficam salvos para quando você
                reexibir depois.
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                const nextHidden = !(
                  configDraft.votingFocusEnabled ??
                  configDraft.votingFocusMode ??
                  configDraft.preRegistrationHidden
                );
                void runAction(
                  'toggle-prereg-hidden-panel',
                  async () => {
                    if (isPreviewDemo) {
                      await ensureChampionshipInitialized(false);
                    }
                    const saved = await updateVotingFocusConfig({
                      votingFocusEnabled: nextHidden,
                      votingFocusMode: nextHidden,
                    });
                    setConfigDraft(saved);
                  },
                  nextHidden
                    ? 'Pré-Inscrição OCULTADA e Foco na Votação ativado! Dados continuam salvos com segurança.'
                    : 'Pré-Inscrição EXIBIDA novamente no site público!',
                );
              }}
              className={`min-h-[44px] inline-flex items-center gap-2 px-4 py-2 font-semibold rounded-sm border transition-colors shrink-0 ${
                configDraft.votingFocusEnabled ??
                configDraft.votingFocusMode ??
                configDraft.preRegistrationHidden
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 hover:bg-emerald-500/30'
                  : 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:border-amber-400/60'
              }`}
            >
              {(configDraft.votingFocusEnabled ??
              configDraft.votingFocusMode ??
              configDraft.preRegistrationHidden) ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
              <span>
                {(configDraft.votingFocusEnabled ??
                configDraft.votingFocusMode ??
                configDraft.preRegistrationHidden)
                  ? 'Oculta no Site (Foco na Votação ✓)'
                  : 'Visível no Site · Ocultar Agora'}
              </span>
            </button>
          </div>

          {/* 2. Scheduled Auto-Open + Manual Open/Close */}
          <div className="studio-panel p-5 rounded-sm space-y-4 text-xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-amber-400 font-medium">
                  <Clock className="w-4 h-4" />
                  <span>Abertura Manual ou Automática por Data/Hora</span>
                </div>
                <p className="text-zinc-400">
                  Agende um dia e horário para a pré-inscrição abrir sozinha no site, ou abra/feche
                  manualmente quando quiser.
                </p>
              </div>

              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  const nextPreOpen = !configDraft.preRegistrationOpen;
                  const nextLimit =
                    nextPreOpen && preRegSlots.isFull && preRegSlots.limit > 0
                      ? preRegSlots.count + 5
                      : Number(configDraft.preRegistrationLimit) || 0;
                  const nextConfig: ChampionshipConfig = {
                    ...configDraft,
                    preRegistrationOpen: nextPreOpen,
                    preRegistrationLimit: nextLimit,
                  };
                  setConfigDraft(nextConfig);
                  void runAction(
                    'toggle-prereg-open',
                    async () => {
                      if (isPreviewDemo) await ensureChampionshipInitialized(false);
                      await saveChampionshipConfig(nextConfig);
                    },
                    nextPreOpen
                      ? preRegSlots.isFull && preRegSlots.limit > 0
                        ? `Pré-Inscrição REABERTA com +5 vagas (novo limite: ${nextLimit}).`
                        : 'Pré-Inscrição de Ano Novo ABERTA para o público!'
                      : 'Pré-Inscrição de Ano Novo pausada/fechada.',
                  );
                }}
                className={`min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-sm border transition-colors whitespace-nowrap shrink-0 ${
                  preRegSlots.open
                    ? 'bg-amber-400 text-zinc-950 border-amber-400'
                    : preRegSlots.isFull
                      ? 'bg-red-950/30 border-red-800 text-red-300 hover:border-amber-400'
                      : 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:border-amber-400/50'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {preRegSlots.open
                    ? 'Lista Aberta (Clique p/ Fechar)'
                    : preRegSlots.isFull
                      ? 'Lotada · Reabrir (+5 vagas)'
                      : 'Abrir Lista Agora'}
                </span>
              </button>
            </div>

            <div className="border border-zinc-800 bg-[#08080a] p-3.5 rounded-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <span className="font-medium text-zinc-200">
                  Agendar abertura automática da Pré-Inscrição:
                </span>
                {configDraft.preRegistrationOpensAt ? (
                  <p className="font-mono-tabular text-[11px] text-amber-300">
                    Programada para {formatDateTimeBR(configDraft.preRegistrationOpensAt)}
                  </p>
                ) : (
                  <p className="text-[11px] text-zinc-500">
                    Nenhum agendamento definido — abertura 100% manual no botão acima.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="datetime-local"
                  aria-label="Data e horário de abertura automática da pré-inscrição"
                  value={toDatetimeLocalValue(configDraft.preRegistrationOpensAt || '')}
                  onChange={(e) => {
                    const parsed = parseDatetimeLocalInput(e.target.value);
                    setConfigDraft({
                      ...configDraft,
                      preRegistrationOpensAt: parsed.iso,
                      preRegistrationOpensAtMs: parsed.ms,
                    });
                  }}
                  className="px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white text-xs"
                />

                <button
                  type="button"
                  onClick={setPresetPreOpenTomorrowOrNewYear}
                  className="px-2.5 py-2 border border-zinc-800 hover:border-zinc-600 text-zinc-300 rounded-sm"
                >
                  Sugerir Fim de Ano
                </button>

                {configDraft.preRegistrationOpensAt && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfigDraft({
                        ...configDraft,
                        preRegistrationOpensAt: '',
                        preRegistrationOpensAtMs: 0,
                      })
                    }
                    className="px-2.5 py-2 text-zinc-400 hover:text-white border border-zinc-800 rounded-sm"
                  >
                    Limpar
                  </button>
                )}

                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runAction(
                      'save-prereg-schedule',
                      async () => {
                        if (isPreviewDemo) await ensureChampionshipInitialized(false);
                        await saveChampionshipConfig(configDraft);
                      },
                      configDraft.preRegistrationOpensAt
                        ? `Abertura automática da Pré-Inscrição agendada para ${formatDateTimeBR(configDraft.preRegistrationOpensAt)}!`
                        : 'Agendamento da Pré-Inscrição limpo e salvo.',
                    )
                  }
                  className="px-3.5 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                >
                  Salvar Agendamento
                </button>
              </div>
            </div>
          </div>

          {/* 3. Confirmed Slot Capacity & Copy Card */}
          <div className="studio-panel p-5 rounded-sm space-y-4 text-xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="font-display text-base font-semibold text-white">
                  Vagas Confirmadas & Limite (Ano Novo)
                </h3>
                <p className="text-zinc-400">
                  A barra pública começa em <span className="text-zinc-200 font-semibold">0</span>{' '}
                  e só avança quando você clicar em{' '}
                  <span className="text-emerald-300 font-semibold">Confirmar na Pré</span> em cada
                  editor. Ao bater o limite, fecha automaticamente.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() =>
                  void runAction(
                    'save-prereg-copy',
                    async () => {
                      if (isPreviewDemo) await ensureChampionshipInitialized(false);
                      await saveChampionshipConfig(configDraft);
                    },
                    'Configurações e limite de vagas da Pré-Inscrição salvos!',
                  )
                }
                className="min-h-[42px] px-4 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm shrink-0"
              >
                Salvar Configurações
              </button>
            </div>

            <div className="border border-zinc-800 bg-[#08080a] p-4 rounded-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-zinc-200">
                  Confirmados na Pré: {preRegSlots.count}
                  {preRegSlots.limit > 0 ? ` de ${preRegSlots.limit}` : ' · Ilimitado'} (
                  {preRegistrations.length} enviado{preRegistrations.length === 1 ? '' : 's'} na
                  lista)
                </span>
                <span
                  className={`font-mono-tabular text-[11px] font-semibold ${
                    preRegSlots.isFull
                      ? 'text-red-400'
                      : preRegSlots.open
                        ? 'text-emerald-400'
                        : 'text-zinc-400'
                  }`}
                >
                  {preRegSlots.isFull
                    ? 'Vagas confirmadas esgotadas (Fechada)'
                    : preRegSlots.open
                      ? preRegSlots.remaining !== null
                        ? `${preRegSlots.remaining} vagas restantes`
                        : 'Recebendo pré-inscrições'
                      : preRegSlots.hasFutureSchedule
                        ? `Abre automaticamente em ${formatDateTimeBR(preRegSlots.scheduledOpenIso)}`
                        : 'Fechada pelo organizador'}
                </span>
              </div>

              {preRegSlots.limit > 0 && (
                <div className="h-2 w-full bg-zinc-900 rounded-sm overflow-hidden">
                  <div
                    style={{ width: `${preRegSlots.percentUsed}%` }}
                    className={`h-full transition-all duration-300 ${
                      preRegSlots.isFull ? 'bg-red-400' : 'bg-amber-400'
                    }`}
                  />
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-3">
                  <label className="block text-zinc-400 mb-1">Limite de Vagas (0 = ilimitado)</label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={configDraft.preRegistrationLimit ?? 32}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        preRegistrationLimit: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block text-zinc-400 mb-1">Confirmados na Barra (0 = zero)</label>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={configDraft.preRegistrationCount ?? 0}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        preRegistrationCount: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                  />
                </div>

                <div className="md:col-span-6 flex flex-wrap items-center gap-2">
                  {[16, 24, 32, 0].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setConfigDraft({ ...configDraft, preRegistrationLimit: preset })
                      }
                      className={`px-2.5 py-2 border rounded-sm ${
                        configDraft.preRegistrationLimit === preset
                          ? 'border-amber-400 bg-amber-400/15 text-amber-300 font-semibold'
                          : 'border-zinc-800 hover:border-zinc-600 text-zinc-300'
                      }`}
                    >
                      {preset === 0 ? 'Ilimitado' : `${preset} vagas`}
                    </button>
                  ))}

                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => {
                      const nextConfig: ChampionshipConfig = {
                        ...configDraft,
                        preRegistrationCount: confirmedPreCount,
                      };
                      setConfigDraft(nextConfig);
                      void runAction(
                        'sync-prereg-confirmed-count',
                        async () => {
                          if (isPreviewDemo) await ensureChampionshipInitialized(false);
                          await saveChampionshipConfig(nextConfig);
                        },
                        `Barra sincronizada: ${confirmedPreCount} confirmado(s) na pré-inscrição.`,
                      );
                    }}
                    className="px-2.5 py-2 border border-zinc-700 hover:border-zinc-500 text-zinc-200 rounded-sm"
                  >
                    Sincronizar Confirmados ({confirmedPreCount})
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-zinc-400 mb-1">Título da Pré-Inscrição</label>
                <input
                  type="text"
                  value={configDraft.preRegistrationTitle || ''}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      preRegistrationTitle: e.target.value,
                    })
                  }
                  placeholder="Pré-Inscrição · Edição de Ano Novo"
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Descrição / Aviso de Prioridade</label>
                <input
                  type="text"
                  value={configDraft.preRegistrationDescription || ''}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      preRegistrationDescription: e.target.value,
                    })
                  }
                  placeholder="Prioridade garantida para quem não participou desta edição!"
                  className="w-full px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>
            </div>
          </div>

          {/* Filter Bar + CSV Export */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 text-xs">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 border border-white/[0.08] bg-[#0c0e13] rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setPreRegPriorityFilter('all');
                  setSelectedPreIds([]);
                }}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  preRegPriorityFilter === 'all'
                    ? 'bg-zinc-100 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Todos ({preRegistrations.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreRegPriorityFilter('confirmed_only');
                  setSelectedPreIds([]);
                }}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  preRegPriorityFilter === 'confirmed_only'
                    ? 'bg-emerald-400 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Confirmados ({confirmedPreCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreRegPriorityFilter('priority_only');
                  setSelectedPreIds([]);
                }}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  preRegPriorityFilter === 'priority_only'
                    ? 'bg-amber-400 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Somente Prioridade
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreRegPriorityFilter('ny64_only');
                  setSelectedPreIds([]);
                }}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  preRegPriorityFilter === 'ny64_only'
                    ? 'bg-amber-400 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Link Secreto 64 ({secretEntries.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={regSearchTerm}
                onChange={(e) => setRegSearchTerm(e.target.value)}
                placeholder="Buscar pré-inscrito..."
                className="w-full sm:w-64 min-h-[38px] px-3.5 py-2 bg-[#0c0e13] border border-white/[0.09] rounded-xl text-white focus:border-amber-400/50 focus:outline-none"
              />
              {preRegistrations.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    downloadCsvRows(
                      `campjp-pre-inscricoes-${preRegPriorityFilter}.csv`,
                      ['ID', 'Nome', 'Canal', 'URL', 'Status', 'Edicao', 'Prioridade', 'Notas', 'Data'],
                      preRegistrations.map((p) => [
                        p.id,
                        p.name,
                        p.channelHandle,
                        p.channelUrl,
                        p.status,
                        p.editionTag || '',
                        p.firstTimePriority ? 'Sim' : 'Geral',
                        p.notes || '',
                        p.createdAt,
                      ]),
                    );
                    onNotify({
                      type: 'success',
                      text: `CSV exportado com ${preRegistrations.length} pré-inscrição(ões)!`,
                    });
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-white/[0.1] hover:border-amber-400/50 bg-[#0c0e13] text-zinc-200 rounded-xl whitespace-nowrap transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Exportar CSV</span>
                </button>
              )}
            </div>
          </div>

          {(() => {
            const q = regSearchTerm.trim().toLowerCase();
            const enriched = preRegistrations
              .map((pre) => {
                const alreadyParticipated = checkAlreadyParticipated(pre);
                const effectivePriority = pre.firstTimePriority && !alreadyParticipated;
                return { pre, alreadyParticipated, effectivePriority };
              })
              .filter(({ pre, effectivePriority }) => {
                if (preRegPriorityFilter === 'priority_only' && !effectivePriority) return false;
                if (preRegPriorityFilter === 'confirmed_only' && pre.status !== 'confirmed') {
                  return false;
                }
                if (
                  preRegPriorityFilter === 'ny64_only' &&
                  pre.editionTag !== SECRET_NEW_YEAR_EDITION_TAG
                ) {
                  return false;
                }
                if (!q) return true;
                return (
                  pre.name.toLowerCase().includes(q) ||
                  pre.channelHandle.toLowerCase().includes(q) ||
                  pre.channelUrl.toLowerCase().includes(q)
                );
              })
              .sort(
                (a, b) =>
                  Number(b.pre.status === 'confirmed') - Number(a.pre.status === 'confirmed') ||
                  Number(b.effectivePriority) - Number(a.effectivePriority),
              );

            if (enriched.length === 0) {
              return (
                <div className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-10 text-center text-xs text-zinc-500">
                  Nenhuma pré-inscrição encontrada com este filtro.
                </div>
              );
            }

            const allVisiblePreSelected =
              enriched.length > 0 && enriched.every(({ pre }) => selectedPreIds.includes(pre.id));

            const runBatchPre = (
              action:
                | 'confirm'
                | 'prioritize'
                | 'invite'
                | 'wait'
                | 'archive'
                | 'promote_to_registration'
                | 'delete',
              label: string,
            ) => {
              const targetIds = selectedPreIds.filter((id) =>
                preRegistrations.some((p) => p.id === id),
              );
              if (targetIds.length === 0) return;
              void runAction(
                `batch-pre-${action}`,
                async () => {
                  if (isPreviewDemo) await ensureChampionshipInitialized(false);
                  const res = await batchPreRegistrationAction({
                    preRegistrationIds: targetIds,
                    action,
                  });
                  setSelectedPreIds([]);
                  setConfirmBatchPreDelete(false);
                  if (action === 'promote_to_registration') {
                    onNotify({
                      type: 'success',
                      text: `Promovido(s) para Fila Oficial: ${res.promotedCount} novo(s) pendente(s) (${res.skippedDuplicates} já estavam na fila).`,
                    });
                  }
                },
                `${label}: ${targetIds.length} registro(s) processado(s)!`,
              );
            };

            return (
              <div className="space-y-3">
                {/* Pre-registration Selection & Batch Toolbar */}
                <div className="rounded-xl border border-white/[0.08] bg-[#0c0e13] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-zinc-200 font-medium select-none">
                      <input
                        type="checkbox"
                        checked={allVisiblePreSelected}
                        onChange={() => {
                          setConfirmBatchPreDelete(false);
                          if (allVisiblePreSelected) {
                            setSelectedPreIds([]);
                          } else {
                            setSelectedPreIds(enriched.map(({ pre }) => pre.id));
                          }
                        }}
                        className="accent-amber-400 w-4 h-4 rounded"
                      />
                      <span>
                        {allVisiblePreSelected
                          ? `Todos os ${enriched.length} visíveis selecionados`
                          : `Selecionar visíveis (${enriched.length})`}
                      </span>
                    </label>
                    {selectedPreIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPreIds([]);
                          setConfirmBatchPreDelete(false);
                        }}
                        className="text-zinc-400 hover:text-white underline underline-offset-4"
                      >
                        Limpar seleção ({selectedPreIds.length})
                      </button>
                    )}
                  </div>

                  {selectedPreIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => runBatchPre('confirm', 'Confirmados na pré-lista')}
                        className="min-h-[34px] px-3 py-1.5 rounded-lg font-semibold bg-emerald-400 hover:bg-emerald-300 text-zinc-950 disabled:opacity-45"
                      >
                        Confirmar ({selectedPreIds.length})
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => runBatchPre('prioritize', 'Marcados com prioridade')}
                        className="min-h-[34px] px-3 py-1.5 rounded-lg font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 disabled:opacity-45"
                      >
                        Priorizar
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => runBatchPre('invite', 'Marcados como convidados')}
                        className="min-h-[34px] px-3 py-1.5 rounded-lg font-medium border border-white/[0.12] text-zinc-100 hover:border-amber-400/50 disabled:opacity-45"
                      >
                        Convidado
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() =>
                          runBatchPre(
                            'promote_to_registration',
                            'Promovidos para a Fila Oficial (Pendentes)',
                          )
                        }
                        className="min-h-[34px] px-3 py-1.5 rounded-lg font-semibold bg-zinc-100 hover:bg-white text-zinc-950 disabled:opacity-45"
                      >
                        Promover p/ Fila Oficial
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => runBatchPre('archive', 'Arquivados em lote')}
                        className="min-h-[34px] px-3 py-1.5 rounded-lg font-medium border border-white/[0.1] text-zinc-300 hover:border-white/25 disabled:opacity-45"
                      >
                        Arquivar
                      </button>
                      {confirmBatchPreDelete ? (
                        <div className="inline-flex items-center gap-1.5 border border-rose-500/60 bg-rose-950/30 px-2 py-1 rounded-lg">
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() => runBatchPre('delete', 'Excluídos da pré-lista')}
                            className="px-2.5 py-1 rounded font-semibold bg-rose-600 hover:bg-rose-500 text-white"
                          >
                            Confirmar Exclusão ({selectedPreIds.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmBatchPreDelete(false)}
                            className="px-2 py-1 text-zinc-300 hover:text-white"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => setConfirmBatchPreDelete(true)}
                          className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-rose-300 hover:border-rose-500/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Excluir</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {enriched.map(({ pre, alreadyParticipated, effectivePriority }) => {
                  const isConfirmed = pre.status === 'confirmed';
                  const isPreSelected = selectedPreIds.includes(pre.id);
                  return (
                    <div
                      key={pre.id}
                      className={`border rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                        isPreSelected
                          ? 'border-amber-400/75 bg-[#10131a]'
                          : isConfirmed
                            ? 'border-emerald-400/60 bg-[#0d1310]'
                            : effectivePriority
                              ? 'border-amber-400/40 bg-[#0c0e13]'
                              : 'border-white/[0.08] bg-[#0c0e13]'
                      }`}
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <label className="pt-1 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={isPreSelected}
                            onChange={() => toggleSelectPre(pre.id)}
                            aria-label={`Selecionar pré-inscrição de ${pre.name}`}
                            className="accent-amber-400 w-4 h-4 rounded"
                          />
                        </label>
                        <ParticipantAvatar
                          name={pre.name}
                          channelName={pre.channelHandle}
                          avatarUrl={pre.avatarUrl}
                          channelUrl={pre.channelUrl}
                          sizeClass="w-11 h-11"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-display text-sm font-bold text-white">
                              {pre.name}
                            </h4>
                            {isConfirmed && (
                              <span className="px-2 py-0.5 text-[10px] font-mono-tabular font-semibold bg-emerald-400 text-zinc-950 rounded-sm">
                                CONFIRMADO NA PRÉ ✓
                              </span>
                            )}
                            {pre.editionTag === SECRET_NEW_YEAR_EDITION_TAG && (
                              <span className="px-2 py-0.5 text-[10px] font-mono-tabular font-semibold bg-amber-400/20 text-amber-200 border border-amber-400/40 rounded-sm">
                                CONVITE 64 VAGAS
                              </span>
                            )}
                            {effectivePriority ? (
                              <span className="px-2 py-0.5 text-[10px] font-mono-tabular font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 rounded-sm">
                                PRIORIDADE · Não participou
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 text-[10px] font-mono-tabular text-zinc-400 border border-zinc-800 rounded-sm">
                                {alreadyParticipated ? 'Já participou antes' : 'Lista geral'}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                            <a
                              href={isSafeHttpUrl(pre.channelUrl) ? pre.channelUrl : undefined}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-zinc-200 hover:text-amber-400 underline underline-offset-4"
                            >
                              <Youtube className="w-3.5 h-3.5 text-red-400" />
                              <span>{pre.channelHandle}</span>
                            </a>
                            <span className="font-mono-tabular text-[11px] text-zinc-500">
                              {formatTimestamp(pre.createdAt)}
                            </span>
                          </div>
                          {pre.notes && (
                            <p className="text-xs text-zinc-400">&ldquo;{pre.notes}&rdquo;</p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs shrink-0">
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => {
                            const nextStatus: PreRegistrationStatus = isConfirmed
                              ? 'waiting'
                              : 'confirmed';
                            void runAction(
                              `confirm-prereg-${pre.id}`,
                              async () => {
                                if (isPreviewDemo) {
                                  await ensureChampionshipInitialized(false);
                                }
                                await setPreRegistrationConfirmationAndSyncCount({
                                  preRegId: pre.id,
                                  status: nextStatus,
                                  allPreRegistrations: preRegistrations,
                                  config: configDraft,
                                });
                              },
                              nextStatus === 'confirmed'
                                ? `"${pre.name}" confirmado na Pré-Inscrição! Contador atualizado.`
                                : `"${pre.name}" desconfirmado e vaga liberada no contador.`,
                            );
                          }}
                          className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm font-semibold transition-colors ${
                            isConfirmed
                              ? 'bg-emerald-400 text-zinc-950 hover:bg-emerald-300'
                              : 'bg-amber-400 text-zinc-950 hover:bg-amber-300'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{isConfirmed ? 'Confirmado ✓ (Desfazer)' : 'Confirmar na Pré'}</span>
                        </button>

                        {(
                          [
                            ['waiting', 'Aguardando'],
                            ['prioritized', 'Priorizado'],
                            ['invited', 'Convidado'],
                            ['archived', 'Arquivar'],
                          ] as [PreRegistrationStatus, string][]
                        ).map(([st, lbl]) => (
                          <button
                            key={st}
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void runAction(
                                `prereg-st-${pre.id}-${st}`,
                                () =>
                                  setPreRegistrationConfirmationAndSyncCount({
                                    preRegId: pre.id,
                                    status: st,
                                    allPreRegistrations: preRegistrations,
                                    config: configDraft,
                                  }).then(() => undefined),
                                `Status de "${pre.name}" atualizado para ${lbl}.`,
                              )
                            }
                            className={`min-h-[38px] px-2.5 py-1.5 rounded-sm border transition-colors ${
                              pre.status === st
                                ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                                : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runAction(
                              `del-prereg-${pre.id}`,
                              () =>
                                deletePreRegistration(pre.id, {
                                  allPreRegistrations: preRegistrations,
                                  config: configDraft,
                                }),
                              `Pré-inscrição de "${pre.name}" removida.`,
                            )
                          }
                          aria-label={`Excluir pré-inscrição de ${pre.name}`}
                          className="min-h-[38px] px-2.5 py-1.5 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      ) : (
        /* PERSISTENT CHANNEL REGISTRY SUB-VIEW */
        <div className="space-y-5">
          <div className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-emerald-400 font-medium">
                <Database className="w-4 h-4" />
                <span>Banco Permanente de Canais ({channelRegistry.length})</span>
              </div>
              <p className="text-zinc-400 leading-relaxed max-w-2xl">
                Guarda todos os canais que já se inscreveram ou participaram do CAMP JP, mantendo a
                detecção de prioridade intacta mesmo quando você arquiva edições antigas.
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() =>
                void runAction(
                  'sync-channel-registry',
                  async () => {
                    if (isPreviewDemo) await ensureChampionshipInitialized(false);
                    await syncChannelRegistryFromCurrentData({
                      participants,
                      registrations,
                      preRegistrations,
                      edition: config.edition,
                    });
                  },
                  'Todos os participantes, inscritos e pré-inscritos atuais foram gravados no Banco Permanente de Canais!',
                )
              }
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 font-semibold bg-emerald-400/15 hover:bg-emerald-400/25 text-emerald-200 border border-emerald-500/40 rounded-xl shrink-0"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Sincronizar Canais Agora</span>
            </button>
          </div>

          <div className="flex justify-end">
            <input
              type="search"
              value={regSearchTerm}
              onChange={(e) => setRegSearchTerm(e.target.value)}
              placeholder="Filtrar canal salvo..."
              className="w-full sm:w-72 px-3.5 py-2 bg-[#0c0e13] border border-white/[0.09] rounded-xl text-white text-xs"
            />
          </div>

          {(() => {
            const q = regSearchTerm.trim().toLowerCase();
            const visibleRegistry = channelRegistry.filter((rec) => {
              if (!q) return true;
              return (
                rec.editorName.toLowerCase().includes(q) ||
                rec.channelHandle.toLowerCase().includes(q) ||
                rec.channelUrl.toLowerCase().includes(q)
              );
            });

            if (visibleRegistry.length === 0) {
              return (
                <div className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-10 text-center text-xs text-zinc-500">
                  Nenhum canal encontrado no banco permanente. Clique em &quot;Sincronizar Canais
                  Agora&quot; acima para importar todos os canais atuais.
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {visibleRegistry.map((rec) => (
                  <div
                    key={rec.id}
                    className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-4 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ParticipantAvatar
                        name={rec.editorName}
                        channelName={rec.channelHandle}
                        avatarUrl={rec.avatarUrl}
                        channelUrl={rec.channelUrl}
                        sizeClass="w-10 h-10"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-display font-semibold text-white truncate">
                          {rec.editorName}
                        </p>
                        <a
                          href={isSafeHttpUrl(rec.channelUrl) ? rec.channelUrl : undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-zinc-400 hover:text-amber-300 truncate block"
                        >
                          {rec.channelHandle}
                        </a>
                        <p className="text-[10px] text-zinc-500 truncate">
                          Edições: {rec.editions?.join(', ') || '—'}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-1 text-[10px] font-mono-tabular rounded-sm shrink-0 ${
                        rec.hasCompeted
                          ? 'bg-zinc-800 text-zinc-200'
                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      {rec.hasCompeted ? 'Já competiu' : 'Só inscrito'}
                    </span>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
