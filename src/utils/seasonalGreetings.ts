import { DEFAULT_SEASONAL_GREETINGS } from '../config/constants.js';
import type {
  ChampionshipConfig,
  Group,
  Matchup,
  Participant,
  PreRegistrationRecord,
  RegistrationRecord,
  SeasonalGreetingSlot,
  SeasonalGreetingsConfig,
} from '../types/championship.js';

export type SeasonalGreetingKind = 'christmas' | 'newYear';
export type SeasonalScheduleState = 'disabled' | 'scheduled' | 'active' | 'expired';

export interface ActiveSeasonalGreeting {
  kind: SeasonalGreetingKind;
  slot: SeasonalGreetingSlot;
  signature: string;
  autoCelebrateFireworks: boolean;
}

export interface Slot64ReadinessReport {
  is64Active: boolean;
  isStaged: boolean;
  activeRealParticipants: number;
  activeTargetCapacity: number;
  activeGroupsCount: number;
  activeMatchupsLiveCount: number;
  secret64Limit: number;
  secret64Count: number;
  preRegConfirmedCount: number;
  preRegPriorityCount: number;
  preRegActiveTotal: number;
  pendingRegistrationsCount: number;
  approvedRegistrationsCount: number;
  projectedPoolFor64: number;
  remainingTo64: number;
  progressPct64: number;
  hasSecretToken: boolean;
  checklist: Array<{
    id: string;
    label: string;
    detail: string;
    done: boolean;
  }>;
}

const SECRET_NEW_YEAR_TAG = 'Ano Novo · 64 Vagas (Geral Secreta)';

export function mergeSeasonalGreetingsConfig(
  raw: Partial<SeasonalGreetingsConfig> | undefined | null,
): SeasonalGreetingsConfig {
  const input = raw && typeof raw === 'object' ? raw : {};
  const rawXmas: Partial<SeasonalGreetingSlot> =
    input.christmas && typeof input.christmas === 'object' ? input.christmas : {};
  const rawNy: Partial<SeasonalGreetingSlot> =
    input.newYear && typeof input.newYear === 'object' ? input.newYear : {};

  return {
    christmas: {
      ...DEFAULT_SEASONAL_GREETINGS.christmas,
      ...rawXmas,
      enabled: Boolean(rawXmas.enabled),
      dismissible: rawXmas.dismissible !== false,
      showSparkles: rawXmas.showSparkles !== false,
    },
    newYear: {
      ...DEFAULT_SEASONAL_GREETINGS.newYear,
      ...rawNy,
      enabled: Boolean(rawNy.enabled),
      dismissible: rawNy.dismissible !== false,
      showSparkles: rawNy.showSparkles !== false,
    },
    autoCelebrateFireworks: input.autoCelebrateFireworks !== false,
  };
}

export function evaluateSeasonalSlotSchedule(
  slot: SeasonalGreetingSlot,
  nowMs: number = Date.now(),
): SeasonalScheduleState {
  if (!slot.enabled) return 'disabled';
  const hasContent = Boolean(slot.title?.trim() || slot.message?.trim());
  if (!hasContent) return 'disabled';

  const startMs = slot.startsAtIso ? Date.parse(slot.startsAtIso) : NaN;
  const endMs = slot.endsAtIso ? Date.parse(slot.endsAtIso) : NaN;

  if (!Number.isNaN(startMs) && startMs > 0 && nowMs < startMs) {
    return 'scheduled';
  }
  if (!Number.isNaN(endMs) && endMs > 0 && nowMs > endMs) {
    return 'expired';
  }
  return 'active';
}

export function resolveActiveSeasonalGreeting(
  config: Pick<ChampionshipConfig, 'seasonalGreetings'> | SeasonalGreetingsConfig | undefined | null,
  nowMs: number = Date.now(),
): ActiveSeasonalGreeting | null {
  const rawGreetings =
    config && ('christmas' in config || 'newYear' in config)
      ? (config as SeasonalGreetingsConfig)
      : (config as Pick<ChampionshipConfig, 'seasonalGreetings'> | undefined | null)?.seasonalGreetings;
  const greetings = mergeSeasonalGreetingsConfig(rawGreetings);
  const nyState = evaluateSeasonalSlotSchedule(greetings.newYear, nowMs);
  if (nyState === 'active') {
    const slot = greetings.newYear;
    return {
      kind: 'newYear',
      slot,
      signature: `newYear|${slot.startsAtIso}|${slot.endsAtIso}|${slot.title}|${slot.message}`,
      autoCelebrateFireworks: greetings.autoCelebrateFireworks,
    };
  }

  const xmasState = evaluateSeasonalSlotSchedule(greetings.christmas, nowMs);
  if (xmasState === 'active') {
    const slot = greetings.christmas;
    return {
      kind: 'christmas',
      slot,
      signature: `christmas|${slot.startsAtIso}|${slot.endsAtIso}|${slot.title}|${slot.message}`,
      autoCelebrateFireworks: greetings.autoCelebrateFireworks,
    };
  }

  return null;
}

export function buildPresetGreetingWindow(
  preset: 'christmas' | 'newYear' | 'test_now',
  referenceNowMs: number = Date.now(),
): { startsAtIso: string; endsAtIso: string } {
  if (preset === 'test_now') {
    return {
      startsAtIso: new Date(referenceNowMs - 60_000).toISOString(),
      endsAtIso: new Date(referenceNowMs + 2 * 3_600_000).toISOString(),
    };
  }

  const ref = new Date(referenceNowMs);
  const year = ref.getFullYear();

  if (preset === 'christmas') {
    const endThisYear = new Date(year, 11, 26, 23, 59, 59, 999);
    const targetYear = referenceNowMs <= endThisYear.getTime() ? year : year + 1;
    return {
      startsAtIso: new Date(targetYear, 11, 24, 0, 0, 0, 0).toISOString(),
      endsAtIso: new Date(targetYear, 11, 26, 23, 59, 59, 999).toISOString(),
    };
  }

  // newYear: Dec 31 .. Jan 2
  const janEndThisYear = new Date(year, 0, 2, 23, 59, 59, 999);
  if (ref.getMonth() === 0 && referenceNowMs <= janEndThisYear.getTime()) {
    return {
      startsAtIso: new Date(year - 1, 11, 31, 0, 0, 0, 0).toISOString(),
      endsAtIso: janEndThisYear.toISOString(),
    };
  }
  return {
    startsAtIso: new Date(year, 11, 31, 0, 0, 0, 0).toISOString(),
    endsAtIso: new Date(year + 1, 0, 2, 23, 59, 59, 999).toISOString(),
  };
}

export function compute64SlotReadiness(params: {
  config: ChampionshipConfig;
  groups: Group[];
  participants: Participant[];
  matchups: Matchup[];
  registrations: RegistrationRecord[];
  preRegistrations: PreRegistrationRecord[];
}): Slot64ReadinessReport {
  const { config, groups, participants, matchups, registrations, preRegistrations } = params;
  const is64Active = config.tournamentFormat === '64_8x8';
  const isStaged = Boolean(config.prep64Staged) || is64Active;

  const realParticipants = participants.filter((p) => !p.isDemo);
  const activeGroupsCount = groups.length;
  const activeTargetCapacity = Math.max(
    realParticipants.length,
    Number(config.totalParticipants) || (is64Active ? 64 : 32),
  );
  const activeMatchupsLiveCount = matchups.filter(
    (m) => Boolean(m.participantAId || m.participantBId || m.winnerId || m.votingStatus === 'open'),
  ).length;

  const activePreRegs = preRegistrations.filter((p) => p.status !== 'archived');
  const secretEntries = activePreRegs.filter((p) => p.editionTag === SECRET_NEW_YEAR_TAG);
  const secret64Limit = Math.max(1, Number(config.secretNewYearRegLimit) || 64);
  const secret64Count = Math.max(
    secretEntries.length,
    Number(config.secretNewYearRegCount) || 0,
  );
  const preRegConfirmedCount = activePreRegs.filter((p) => p.status === 'confirmed').length;
  const preRegPriorityCount = activePreRegs.filter(
    (p) => p.firstTimePriority && p.status !== 'confirmed',
  ).length;

  const pendingRegistrationsCount = registrations.filter((r) => r.status === 'pending').length;
  const approvedRegistrationsCount = registrations.filter((r) => r.status === 'approved').length;

  const uniqueChannels = new Set<string>();
  const addChannelKey = (url?: string, fallbackName?: string) => {
    const clean = (url || fallbackName || '').trim().toLowerCase();
    if (clean) uniqueChannels.add(clean);
  };
  for (const pre of activePreRegs) {
    if (pre.status === 'confirmed' || pre.editionTag === SECRET_NEW_YEAR_TAG) {
      addChannelKey(pre.channelUrl, pre.name);
    }
  }
  for (const reg of registrations) {
    if (reg.status === 'approved' || reg.status === 'pending') {
      addChannelKey(reg.channelUrl, reg.name);
    }
  }

  const projectedPoolFor64 = is64Active
    ? realParticipants.length
    : Math.max(uniqueChannels.size, secret64Count + preRegConfirmedCount);
  const remainingTo64 = Math.max(0, 64 - projectedPoolFor64);
  const progressPct64 = Math.min(100, Math.round((projectedPoolFor64 / 64) * 100));
  const hasSecretToken = Boolean((config.secretNewYearRegToken || '').trim());

  const checklist = [
    {
      id: 'live_protected',
      label: 'Edição atual preservada',
      detail: `${realParticipants.length} editores reais e ${activeMatchupsLiveCount} duelos preservados intactos`,
      done: true,
    },
    {
      id: 'staged_mode',
      label: 'Infraestrutura 64 vagas pré-aquecida',
      detail: is64Active
        ? 'Formato 8×8 (16-avos → Final) ativo'
        : isStaged
          ? 'Modo seguro ativo (banco de canais e capacidade preparados)'
          : 'Clique em "Pré-Aquecer 64 Vagas" para preparar sem afetar o camp atual',
      done: isStaged,
    },
    {
      id: 'secret_invite',
      label: 'Convite privado 64 vagas (?convite=)',
      detail: hasSecretToken
        ? `${secret64Count}/${secret64Limit} inscritos pelo link exclusivo`
        : 'Link secreto ainda não gerado',
      done: hasSecretToken,
    },
    {
      id: 'pool_readiness',
      label: 'Pool de editores rumo a 64 vagas',
      detail: `${projectedPoolFor64}/64 canais prontos (${preRegConfirmedCount} confirmados na pré, ${secret64Count} no link secreto)`,
      done: projectedPoolFor64 >= 64,
    },
  ];

  return {
    is64Active,
    isStaged,
    activeRealParticipants: realParticipants.length,
    activeTargetCapacity,
    activeGroupsCount,
    activeMatchupsLiveCount,
    secret64Limit,
    secret64Count,
    preRegConfirmedCount,
    preRegPriorityCount,
    preRegActiveTotal: activePreRegs.length,
    pendingRegistrationsCount,
    approvedRegistrationsCount,
    projectedPoolFor64,
    remainingTo64,
    progressPct64,
    hasSecretToken,
    checklist,
  };
}
