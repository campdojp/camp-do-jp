import type {
  AuthSessionState,
  ChampionshipConfig,
  Group,
  Matchup,
  Participant,
  VoteRecord,
} from '../../types/championship';

export type AdminWorkspace =
  | 'overview'
  | 'ai'
  | 'kroma-hq'
  | 'themes'
  | 'broadcast'
  | 'voting'
  | 'bracket'
  | 'participants'
  | 'community'
  | 'settings';

export type AdminTab =
  | AdminWorkspace
  | 'videos'
  | 'chat'
  | 'roles'
  | 'moderation'
  | 'announcements'
  | 'audit';

export type AdminNavigateFn = (tab: AdminTab, subTab?: string) => void;

export type AdminSettingsSection =
  | 'identidade'
  | 'estrutura'
  | 'votacao'
  | 'inscricoes'
  | 'comunidade'
  | 'timeline'
  | 'regulamento'
  | 'parceiros'
  | 'sistema';

export interface ResolvedAdminRoute {
  workspace: AdminWorkspace;
  votingSub?: 'votes' | 'oitavas' | 'groups' | 'tools';
  bracketSub?: 'knockout' | 'groups' | 'draw';
  participantsSub?: 'roster' | 'videos' | 'registrations' | 'registry';
  videosStage?: 'groups' | 'round_of_32' | 'round_of_16' | 'quarterfinals' | 'semifinals' | 'final';
  communitySub?: 'chat' | 'announcements' | 'roles' | 'moderation' | 'feedback';
  settingsSub?: AdminSettingsSection;
}

export function normalizeSettingsSubSection(raw?: string): AdminSettingsSection | undefined {
  switch (raw) {
    case 'identidade':
    case 'identity':
      return 'identidade';
    case 'estrutura':
      return 'estrutura';
    case 'votacao':
      return 'votacao';
    case 'inscricoes':
      return 'inscricoes';
    case 'comunidade':
      return 'comunidade';
    case 'timeline':
      return 'timeline';
    case 'regulamento':
    case 'regulation':
      return 'regulamento';
    case 'parceiros':
    case 'partners':
      return 'parceiros';
    case 'sistema':
    case 'admins':
    case 'audit':
      return 'sistema';
    default:
      return undefined;
  }
}

export function resolveAdminNavigation(tab: AdminTab, subTab?: string): ResolvedAdminRoute {
  switch (tab) {
    case 'overview':
      return { workspace: 'overview' };
    case 'ai':
      return { workspace: 'ai' };
    case 'kroma-hq':
      return { workspace: 'kroma-hq' };
    case 'themes':
      return { workspace: 'themes' };
    case 'broadcast':
      return { workspace: 'broadcast' };
    case 'voting':
      return {
        workspace: 'voting',
        votingSub:
          subTab === 'votes' || subTab === 'groups' || subTab === 'tools' || subTab === 'oitavas'
            ? subTab
            : undefined,
      };
    case 'bracket':
      return {
        workspace: 'bracket',
        bracketSub:
          subTab === 'draw' || subTab === 'groups' || subTab === 'knockout'
            ? subTab
            : undefined,
      };
    case 'participants':
      return {
        workspace: 'participants',
        participantsSub:
          subTab === 'roster' ||
          subTab === 'videos' ||
          subTab === 'videos_oitavas' ||
          subTab === 'videos_final' ||
          subTab === 'registrations' ||
          subTab === 'registry'
            ? subTab === 'videos_oitavas' || subTab === 'videos_final'
              ? 'videos'
              : subTab
            : undefined,
        videosStage:
          subTab === 'videos_oitavas'
            ? 'round_of_16'
            : subTab === 'videos_final'
              ? 'final'
              : undefined,
      };
    case 'videos':
      return {
        workspace: 'participants',
        participantsSub: 'videos',
        videosStage:
          subTab === 'round_of_16' ||
          subTab === 'quarterfinals' ||
          subTab === 'semifinals' ||
          subTab === 'final' ||
          subTab === 'round_of_32' ||
          subTab === 'groups'
            ? subTab
            : 'round_of_16',
      };
    case 'community':
      return {
        workspace: 'community',
        communitySub:
          subTab === 'chat' ||
          subTab === 'announcements' ||
          subTab === 'roles' ||
          subTab === 'moderation' ||
          subTab === 'feedback'
            ? subTab
            : undefined,
      };
    case 'chat':
      return { workspace: 'community', communitySub: 'chat' };
    case 'announcements':
      return { workspace: 'community', communitySub: 'announcements' };
    case 'roles':
      return { workspace: 'community', communitySub: 'roles' };
    case 'moderation':
      return { workspace: 'community', communitySub: 'moderation' };
    case 'audit':
      return { workspace: 'settings', settingsSub: 'sistema' };
    case 'settings':
      return {
        workspace: 'settings',
        settingsSub: normalizeSettingsSubSection(subTab),
      };
  }
}

export type AdminActionRunner = (
  key: string,
  fn: () => Promise<void>,
  successMessage: string | (() => string),
) => Promise<boolean>;

export interface AdminStatsSummary {
  totalVotes: number;
  votesByGroup: Map<string, number>;
  votesByParticipant: Map<string, number>;
  topParticipant: { participant: Participant; votes: number } | null;
  topGroup: { group: Group; votes: number } | null;
  maxGroupVotes: number;
}

export interface SharedAdminTabProps {
  authSession: AuthSessionState;
  config: ChampionshipConfig;
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  groups: Group[];
  matchups: Matchup[];
  matchupsPersisted: boolean;
  participants: Participant[];
  votes: VoteRecord[];
  stats: AdminStatsSummary;
  isPreviewDemo: boolean;
  busyAction: string | null;
  nowMs: number;
  runAction: AdminActionRunner;
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return '—';
  if (typeof ts === 'string') {
    const ms = Date.parse(ts);
    return Number.isNaN(ms)
      ? ts
      : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
          new Date(ms),
        );
  }
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
      (ts as { toDate: () => Date }).toDate(),
    );
  }
  return '—';
}

export function toDatetimeLocalValue(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parseDatetimeLocalInput(value: string): { iso: string; ms: number } {
  if (!value) return { iso: '', ms: 0 };
  const d = new Date(value);
  const ms = d.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return { iso: '', ms: 0 };
  return { iso: d.toISOString(), ms: Math.floor(ms) };
}

export function formatAdminError(err: unknown): string {
  if (!(err instanceof Error)) return 'Falha ao executar operação administrativa.';
  const raw = err.message;
  try {
    const parsed = JSON.parse(raw) as {
      error?: string;
      code?: string;
      path?: string;
      authInfo?: { email?: string | null; emailVerified?: boolean | null; userId?: string | null };
    };
    if (parsed?.error) {
      const code = parsed.code || 'erro não identificado';
      const msg = parsed.error.toLowerCase();
      if (msg.includes('permission') || msg.includes('insufficient') || code.includes('permission-denied')) {
        const who = parsed.authInfo?.email
          ? `Conta conectada: ${parsed.authInfo.email} (${parsed.authInfo.emailVerified ? 'e-mail verificado' : 'e-mail não verificado'})`
          : 'Nenhuma conta Google conectada';
        return `O Firebase recusou a gravação em ${parsed.path || 'um documento'} (${code}). ${who}. Entre novamente na conta administradora e confira as regras de acesso do Firestore.`;
      }
      if (code.includes('unavailable') || msg.includes('offline')) {
        return 'O Firebase está indisponível ou sem conexão no momento. Suas alterações continuam no formulário; tente salvar novamente quando a conexão voltar.';
      }
      return `${parsed.error}${parsed.path ? ` · ${parsed.path}` : ''}${code ? ` · Código: ${code}` : ''}`;
    }
  } catch {
    // Plain error message
  }
  return raw;
}

export function looksLikeYouTubeInput(raw: string): boolean {
  const val = raw.trim();
  if (!val) return false;
  if (val.startsWith('@') && val.length >= 3) return true;
  return /(?:youtube\.com|youtu\.be)\//i.test(val);
}

export function secureShuffle<T>(items: T[]): T[] {
  const copy = [...items];
  const buf = new Uint32Array(1);
  for (let i = copy.length - 1; i > 0; i--) {
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
