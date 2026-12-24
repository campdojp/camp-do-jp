import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';

export type CampDb = NodePgDatabase<typeof schema>;

let poolInstance: Pool | null = null;
let dbInstance: CampDb | null = null;
let schemaInitPromise: Promise<void> | null = null;
let lastDbError: string | null = null;

export function getDatabaseUrl(): string {
  const candidates = [
    process.env['DATABASE_URL'],
    process.env['POSTGRES_URL'],
    process.env['POSTGRES_PRISMA_URL'],
    process.env['NEON_DATABASE_URL'],
    process.env['POSTGRES_URL_NON_POOLING'],
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim().length > 0) {
      let clean = val.trim();
      if (
        (clean.startsWith('"') && clean.endsWith('"')) ||
        (clean.startsWith("'") && clean.endsWith("'"))
      ) {
        clean = clean.slice(1, -1).trim();
      }
      if (clean.length > 0) {
        return clean;
      }
    }
  }
  return '';
}

export function isDatabaseConfigured(): boolean {
  return getDatabaseUrl().length > 0;
}

export function getLastDatabaseError(): string | null {
  return lastDbError;
}

function shouldUseSsl(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return false;
  return true;
}

export function getPool(): Pool {
  const connectionString = getDatabaseUrl();
  if (!connectionString) {
    throw new Error('DATABASE_URL não configurada no ambiente.');
  }
  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString,
      max: 6,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      allowExitOnIdle: true,
      ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : undefined,
    });
    poolInstance.on('error', (err) => {
      lastDbError = err instanceof Error ? err.message : String(err);
      console.error('Erro inesperado no pool PostgreSQL:', err);
    });
  }
  return poolInstance;
}

export function getDb(): CampDb {
  if (!dbInstance) {
    dbInstance = drizzle(getPool(), { schema });
  }
  return dbInstance;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS championship_config (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 1,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  letter TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 1,
  voting_status TEXT NOT NULL DEFAULT 'open',
  voting_opens_at TEXT NOT NULL DEFAULT '',
  voting_closes_at TEXT NOT NULL DEFAULT '',
  voting_opens_at_ms BIGINT NOT NULL DEFAULT 0,
  voting_closes_at_ms BIGINT NOT NULL DEFAULT 0,
  allow_vote_change BOOLEAN NOT NULL DEFAULT FALSE,
  results_published BOOLEAN NOT NULL DEFAULT FALSE,
  qualified_count INTEGER NOT NULL DEFAULT 2,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matchups (
  id TEXT PRIMARY KEY,
  stage TEXT NOT NULL,
  match_order INTEGER NOT NULL DEFAULT 1,
  label TEXT NOT NULL,
  participant_a_id TEXT NOT NULL DEFAULT '',
  participant_b_id TEXT NOT NULL DEFAULT '',
  voting_status TEXT NOT NULL DEFAULT 'scheduled',
  voting_opens_at TEXT NOT NULL DEFAULT '',
  voting_closes_at TEXT NOT NULL DEFAULT '',
  voting_opens_at_ms BIGINT NOT NULL DEFAULT 0,
  voting_closes_at_ms BIGINT NOT NULL DEFAULT 0,
  allow_vote_change BOOLEAN NOT NULL DEFAULT FALSE,
  results_published BOOLEAN NOT NULL DEFAULT FALSE,
  winner_id TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  channel_name TEXT NOT NULL DEFAULT '',
  channel_url TEXT NOT NULL DEFAULT '',
  group_id TEXT NOT NULL,
  slot_order INTEGER NOT NULL DEFAULT 1,
  avatar_url TEXT NOT NULL DEFAULT '',
  banner_url TEXT NOT NULL DEFAULT '',
  youtube_url TEXT NOT NULL DEFAULT '',
  thumbnail_url TEXT NOT NULL DEFAULT '',
  edit_title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  qualified BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS votes (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  voter_id TEXT NOT NULL,
  voter_ip TEXT NOT NULL DEFAULT '',
  voter_ip_prefix TEXT NOT NULL DEFAULT '',
  voter_user_agent TEXT NOT NULL DEFAULT '',
  user_uuid TEXT NOT NULL DEFAULT '',
  challenge_proof TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS votes_group_voter_idx ON votes (group_id, voter_id);
CREATE INDEX IF NOT EXISTS votes_group_ip_idx ON votes (group_id, voter_ip);
CREATE INDEX IF NOT EXISTS votes_ip_prefix_idx ON votes (voter_ip_prefix);

CREATE TABLE IF NOT EXISTS voter_receipts (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  voter_id TEXT NOT NULL,
  voted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS voter_receipts_group_voter_idx ON voter_receipts (group_id, voter_id);

CREATE TABLE IF NOT EXISTS published_results (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  published BOOLEAN NOT NULL DEFAULT FALSE,
  total_votes INTEGER NOT NULL DEFAULT 0,
  standings JSONB NOT NULL DEFAULT '[]'::jsonb,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS registrations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  channel_url TEXT NOT NULL,
  channel_handle TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  contact_info TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  assigned_group_id TEXT NOT NULL DEFAULT '',
  assigned_participant_id TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pre_registrations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  channel_url TEXT NOT NULL,
  channel_handle TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  first_time_priority BOOLEAN NOT NULL DEFAULT TRUE,
  edition_tag TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'waiting',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS channel_registry (
  id TEXT PRIMARY KEY,
  channel_key TEXT NOT NULL,
  channel_url TEXT NOT NULL,
  channel_handle TEXT NOT NULL,
  editor_name TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  editions JSONB NOT NULL DEFAULT '[]'::jsonb,
  has_competed BOOLEAN NOT NULL DEFAULT FALSE,
  registered_count INTEGER NOT NULL DEFAULT 1,
  first_registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS live_announcements (
  id TEXT PRIMARY KEY,
  badge TEXT NOT NULL DEFAULT 'Ao vivo',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  cta_label TEXT NOT NULL DEFAULT '',
  cta_route TEXT NOT NULL DEFAULT '',
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  likes_count INTEGER NOT NULL DEFAULT 0,
  last_liker_id TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT 'JP Edits (@JPEdits00)',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS live_announcement_likes (
  id TEXT PRIMARY KEY,
  announcement_id TEXT NOT NULL,
  liker_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS live_ann_likes_unique_idx ON live_announcement_likes (announcement_id, liker_id);

CREATE TABLE IF NOT EXISTS chat_users (
  user_uuid TEXT PRIMARY KEY,
  current_name TEXT NOT NULL DEFAULT '',
  channel_url TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_name_history (
  id SERIAL PRIMARY KEY,
  user_uuid TEXT NOT NULL,
  previous_name TEXT NOT NULL,
  new_name TEXT NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS chat_name_history_uuid_idx ON chat_name_history (user_uuid, changed_at DESC);

CREATE TABLE IF NOT EXISTS chat_roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#fbbf24',
  display_tag TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 10,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_user_roles (
  id TEXT PRIMARY KEY,
  user_uuid TEXT NOT NULL,
  role_id TEXT NOT NULL,
  assigned_by TEXT NOT NULL DEFAULT '',
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_user_roles_unique_idx ON chat_user_roles (user_uuid, role_id);

CREATE TABLE IF NOT EXISTS chat_punishments (
  id TEXT PRIMARY KEY,
  user_uuid TEXT NOT NULL,
  type TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  issued_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS chat_punishments_uuid_idx ON chat_punishments (user_uuid, active);

CREATE TABLE IF NOT EXISTS live_chat_messages (
  id TEXT PRIMARY KEY,
  user_uuid TEXT NOT NULL DEFAULT '',
  channel_name TEXT NOT NULL,
  channel_url TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  sender_device_id TEXT NOT NULL DEFAULT '',
  is_admin_badge BOOLEAN NOT NULL DEFAULT FALSE,
  roles_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  deleted_at TIMESTAMPTZ,
  deleted_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS live_chat_messages_created_idx ON live_chat_messages (created_at DESC);

CREATE TABLE IF NOT EXISTS admins (
  email TEXT PRIMARY KEY,
  uid TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id SERIAL PRIMARY KEY,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS admin_audit_logs_created_idx ON admin_audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS beat_sync_scores (
  id TEXT PRIMARY KEY,
  player_name TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  max_combo INTEGER NOT NULL DEFAULT 0,
  accuracy_pct INTEGER NOT NULL DEFAULT 0,
  difficulty TEXT NOT NULL DEFAULT 'pro',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS beat_sync_scores_top_idx ON beat_sync_scores (score DESC, max_combo DESC);

CREATE TABLE IF NOT EXISTS sandbox_test_votes (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  voter_label TEXT NOT NULL DEFAULT 'Admin Simulador',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sandbox_test_votes_exp_idx ON sandbox_test_votes (contest_id, expires_at);

CREATE TABLE IF NOT EXISTS vote_reminders (
  id TEXT PRIMARY KEY,
  email_hash TEXT NOT NULL UNIQUE,
  email_encrypted TEXT NOT NULL,
  voter_id TEXT NOT NULL DEFAULT '',
  device_token TEXT NOT NULL DEFAULT '',
  phases JSONB NOT NULL DEFAULT '["round_of_16","quarterfinals","semifinals","final"]'::jsonb,
  follow_up_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  follow_up_hours INTEGER NOT NULL DEFAULT 3,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vote_reminders_device_idx ON vote_reminders (device_token);
CREATE INDEX IF NOT EXISTS vote_reminders_active_idx ON vote_reminders (active);

CREATE TABLE IF NOT EXISTS reminder_deliveries (
  id TEXT PRIMARY KEY,
  reminder_id TEXT NOT NULL,
  contest_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT '',
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS reminder_deliveries_unique_idx ON reminder_deliveries (reminder_id, contest_id, kind);
CREATE INDEX IF NOT EXISTS reminder_deliveries_reminder_idx ON reminder_deliveries (reminder_id, sent_at DESC);

CREATE TABLE IF NOT EXISTS site_feedback (
  id TEXT PRIMARY KEY,
  author_name TEXT NOT NULL DEFAULT 'Anônimo',
  category TEXT NOT NULL DEFAULT 'ideia',
  message TEXT NOT NULL,
  user_uuid TEXT NOT NULL DEFAULT '',
  page_path TEXT NOT NULL DEFAULT '/',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS site_feedback_created_idx ON site_feedback (created_at DESC);

CREATE TABLE IF NOT EXISTS chat_moderation_queue (
  id TEXT PRIMARY KEY,
  user_uuid TEXT NOT NULL DEFAULT '',
  channel_name TEXT NOT NULL,
  channel_url TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  ai_risk TEXT NOT NULL DEFAULT 'medium',
  ai_category TEXT NOT NULL DEFAULT 'outro',
  ai_reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by TEXT NOT NULL DEFAULT '',
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS chat_moderation_queue_status_idx ON chat_moderation_queue (status, created_at DESC);
`;

const REQUIRED_TABLES = [
  'championship_config',
  'groups',
  'matchups',
  'participants',
  'votes',
  'voter_receipts',
  'published_results',
  'registrations',
  'pre_registrations',
  'channel_registry',
  'live_announcements',
  'live_announcement_likes',
  'chat_users',
  'chat_name_history',
  'chat_roles',
  'chat_user_roles',
  'chat_punishments',
  'live_chat_messages',
  'admins',
  'admin_audit_logs',
  'beat_sync_scores',
  'sandbox_test_votes',
  'vote_reminders',
  'reminder_deliveries',
  'site_feedback',
  'chat_moderation_queue',
];

const SCHEMA_UPGRADE_SQL = `
ALTER TABLE votes ADD COLUMN IF NOT EXISTS voter_ip TEXT NOT NULL DEFAULT '';
ALTER TABLE votes ADD COLUMN IF NOT EXISTS voter_ip_prefix TEXT NOT NULL DEFAULT '';
ALTER TABLE votes ADD COLUMN IF NOT EXISTS voter_user_agent TEXT NOT NULL DEFAULT '';
ALTER TABLE votes ADD COLUMN IF NOT EXISTS user_uuid TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS votes_group_ip_idx ON votes (group_id, voter_ip);
CREATE INDEX IF NOT EXISTS votes_ip_prefix_idx ON votes (voter_ip_prefix);
`;

export async function ensureSchemaInitialized(): Promise<void> {
  if (!isDatabaseConfigured()) {
    throw new Error('DATABASE_URL não configurada no ambiente.');
  }
  if (!schemaInitPromise) {
    schemaInitPromise = (async () => {
      try {
        const pool = getPool();
        const check = await pool.query<{ existing_count: number }>(
          `SELECT COUNT(*)::int AS existing_count
           FROM unnest($1::text[]) AS t(name)
           WHERE to_regclass('public.' || t.name) IS NOT NULL`,
          [REQUIRED_TABLES],
        );
        const existingCount = check.rows[0]?.existing_count ?? 0;
        if (existingCount < REQUIRED_TABLES.length) {
          await pool.query(SCHEMA_SQL);
        }
        await pool.query(SCHEMA_UPGRADE_SQL);
        lastDbError = null;
      } catch (err) {
        schemaInitPromise = null;
        lastDbError = err instanceof Error ? err.message : String(err);
        throw err;
      }
    })();
  }
  return schemaInitPromise;
}
