import type {
  AuthSessionState,
  ChampionshipConfig,
  Group,
  Matchup,
  Participant,
  VoteRecord,
} from '../../types/championship';

export type AdminTab =
  | 'overview'
  | 'participants'
  | 'videos'
  | 'voting'
  | 'bracket'
  | 'chat'
  | 'roles'
  | 'moderation'
  | 'announcements'
  | 'settings'
  | 'audit';

export type AdminNavigateFn = (tab: AdminTab, subTab?: string) => void;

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
