import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const championshipConfigTable = pgTable('championship_config', {
  id: text('id').primaryKey(),
  version: integer('version').notNull().default(1),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text('updated_by').notNull().default(''),
});

export const groupsTable = pgTable('groups', {
  id: text('id').primaryKey(),
  letter: text('letter').notNull(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(1),
  votingStatus: text('voting_status').notNull().default('open'),
  votingOpensAt: text('voting_opens_at').notNull().default(''),
  votingClosesAt: text('voting_closes_at').notNull().default(''),
  votingOpensAtMs: bigint('voting_opens_at_ms', { mode: 'number' }).notNull().default(0),
  votingClosesAtMs: bigint('voting_closes_at_ms', { mode: 'number' }).notNull().default(0),
  allowVoteChange: boolean('allow_vote_change').notNull().default(false),
  resultsPublished: boolean('results_published').notNull().default(false),
  qualifiedCount: integer('qualified_count').notNull().default(2),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const matchupsTable = pgTable('matchups', {
  id: text('id').primaryKey(),
  stage: text('stage').notNull(),
  matchOrder: integer('match_order').notNull().default(1),
  label: text('label').notNull(),
  participantAId: text('participant_a_id').notNull().default(''),
  participantBId: text('participant_b_id').notNull().default(''),
  votingStatus: text('voting_status').notNull().default('scheduled'),
  votingOpensAt: text('voting_opens_at').notNull().default(''),
  votingClosesAt: text('voting_closes_at').notNull().default(''),
  votingOpensAtMs: bigint('voting_opens_at_ms', { mode: 'number' }).notNull().default(0),
  votingClosesAtMs: bigint('voting_closes_at_ms', { mode: 'number' }).notNull().default(0),
  allowVoteChange: boolean('allow_vote_change').notNull().default(false),
  resultsPublished: boolean('results_published').notNull().default(false),
  winnerId: text('winner_id').notNull().default(''),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const participantsTable = pgTable('participants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  channelName: text('channel_name').notNull().default(''),
  channelUrl: text('channel_url').notNull().default(''),
  groupId: text('group_id').notNull(),
  slotOrder: integer('slot_order').notNull().default(1),
  avatarUrl: text('avatar_url').notNull().default(''),
  bannerUrl: text('banner_url').notNull().default(''),
  youtubeUrl: text('youtube_url').notNull().default(''),
  thumbnailUrl: text('thumbnail_url').notNull().default(''),
  editTitle: text('edit_title').notNull().default(''),
  description: text('description').notNull().default(''),
  isDemo: boolean('is_demo').notNull().default(false),
  qualified: boolean('qualified').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const votesTable = pgTable(
  'votes',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id').notNull(),
    participantId: text('participant_id').notNull(),
    voterId: text('voter_id').notNull(),
    voterIp: text('voter_ip').notNull().default(''),
    voterIpPrefix: text('voter_ip_prefix').notNull().default(''),
    voterUserAgent: text('voter_user_agent').notNull().default(''),
    userUuid: text('user_uuid').notNull().default(''),
    challengeProof: text('challenge_proof').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('votes_group_voter_idx').on(table.groupId, table.voterId),
    index('votes_group_ip_idx').on(table.groupId, table.voterIp),
    index('votes_ip_prefix_idx').on(table.voterIpPrefix),
  ],
);

export const voterReceiptsTable = pgTable(
  'voter_receipts',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id').notNull(),
    participantId: text('participant_id').notNull(),
    voterId: text('voter_id').notNull(),
    votedAt: timestamp('voted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('voter_receipts_group_voter_idx').on(table.groupId, table.voterId)],
);

export const publishedResultsTable = pgTable('published_results', {
  id: text('id').primaryKey(),
  groupId: text('group_id').notNull(),
  published: boolean('published').notNull().default(false),
  totalVotes: integer('total_votes').notNull().default(0),
  standings: jsonb('standings').$type<Array<Record<string, unknown>>>().notNull().default([]),
  publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
});

export const registrationsTable = pgTable('registrations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  channelUrl: text('channel_url').notNull(),
  channelHandle: text('channel_handle').notNull(),
  avatarUrl: text('avatar_url').notNull().default(''),
  contactInfo: text('contact_info').notNull().default(''),
  notes: text('notes').notNull().default(''),
  status: text('status').notNull().default('pending'),
  assignedGroupId: text('assigned_group_id').notNull().default(''),
  assignedParticipantId: text('assigned_participant_id').notNull().default(''),
  reviewedBy: text('reviewed_by').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const preRegistrationsTable = pgTable('pre_registrations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  channelUrl: text('channel_url').notNull(),
  channelHandle: text('channel_handle').notNull(),
  avatarUrl: text('avatar_url').notNull().default(''),
  notes: text('notes').notNull().default(''),
  firstTimePriority: boolean('first_time_priority').notNull().default(true),
  editionTag: text('edition_tag').notNull().default(''),
  status: text('status').notNull().default('waiting'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const channelRegistryTable = pgTable('channel_registry', {
  id: text('id').primaryKey(),
  channelKey: text('channel_key').notNull(),
  channelUrl: text('channel_url').notNull(),
  channelHandle: text('channel_handle').notNull(),
  editorName: text('editor_name').notNull(),
  avatarUrl: text('avatar_url').notNull().default(''),
  editions: jsonb('editions').$type<string[]>().notNull().default([]),
  hasCompeted: boolean('has_competed').notNull().default(false),
  registeredCount: integer('registered_count').notNull().default(1),
  firstRegisteredAt: timestamp('first_registered_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const liveAnnouncementsTable = pgTable('live_announcements', {
  id: text('id').primaryKey(),
  badge: text('badge').notNull().default('Ao vivo'),
  title: text('title').notNull(),
  message: text('message').notNull(),
  ctaLabel: text('cta_label').notNull().default(''),
  ctaRoute: text('cta_route').notNull().default(''),
  pinned: boolean('pinned').notNull().default(false),
  status: text('status').notNull().default('active'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  likesCount: integer('likes_count').notNull().default(0),
  lastLikerId: text('last_liker_id').notNull().default(''),
  authorName: text('author_name').notNull().default('JP Edits (@JPEdits00)'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const liveAnnouncementLikesTable = pgTable(
  'live_announcement_likes',
  {
    id: text('id').primaryKey(),
    announcementId: text('announcement_id').notNull(),
    likerId: text('liker_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('live_ann_likes_unique_idx').on(table.announcementId, table.likerId),
  ],
);

export const chatUsersTable = pgTable('chat_users', {
  userUuid: text('user_uuid').primaryKey(),
  currentName: text('current_name').notNull().default(''),
  channelUrl: text('channel_url').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
});

export const chatNameHistoryTable = pgTable('chat_name_history', {
  id: serial('id').primaryKey(),
  userUuid: text('user_uuid').notNull(),
  previousName: text('previous_name').notNull(),
  newName: text('new_name').notNull(),
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
});

export const chatRolesTable = pgTable('chat_roles', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull().default('#fbbf24'),
  displayTag: text('display_tag').notNull(),
  priority: integer('priority').notNull().default(10),
  permissions: jsonb('permissions').$type<Record<string, boolean>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const chatUserRolesTable = pgTable(
  'chat_user_roles',
  {
    id: text('id').primaryKey(),
    userUuid: text('user_uuid').notNull(),
    roleId: text('role_id').notNull(),
    assignedBy: text('assigned_by').notNull().default(''),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('chat_user_roles_unique_idx').on(table.userUuid, table.roleId)],
);

export const chatPunishmentsTable = pgTable('chat_punishments', {
  id: text('id').primaryKey(),
  userUuid: text('user_uuid').notNull(),
  type: text('type').notNull(),
  reason: text('reason').notNull().default(''),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  active: boolean('active').notNull().default(true),
  issuedBy: text('issued_by').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revokedBy: text('revoked_by').notNull().default(''),
});

export const liveChatMessagesTable = pgTable('live_chat_messages', {
  id: text('id').primaryKey(),
  userUuid: text('user_uuid').notNull().default(''),
  channelName: text('channel_name').notNull(),
  channelUrl: text('channel_url').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  message: text('message').notNull(),
  senderDeviceId: text('sender_device_id').notNull().default(''),
  isAdminBadge: boolean('is_admin_badge').notNull().default(false),
  rolesSnapshot: jsonb('roles_snapshot').$type<Array<Record<string, unknown>>>().notNull().default([]),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: text('deleted_by').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const adminsTable = pgTable('admins', {
  email: text('email').primaryKey(),
  uid: text('uid').notNull().default(''),
  role: text('role').notNull().default('admin'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const adminAuditLogsTable = pgTable('admin_audit_logs', {
  id: serial('id').primaryKey(),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull().default(''),
  summary: text('summary').notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const beatSyncScoresTable = pgTable('beat_sync_scores', {
  id: text('id').primaryKey(),
  playerName: text('player_name').notNull(),
  score: integer('score').notNull().default(0),
  maxCombo: integer('max_combo').notNull().default(0),
  accuracyPct: integer('accuracy_pct').notNull().default(0),
  difficulty: text('difficulty').notNull().default('pro'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sandboxTestVotesTable = pgTable('sandbox_test_votes', {
  id: text('id').primaryKey(),
  contestId: text('contest_id').notNull(),
  participantId: text('participant_id').notNull(),
  voterLabel: text('voter_label').notNull().default('Admin Simulador'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const voteRemindersTable = pgTable('vote_reminders', {
  id: text('id').primaryKey(),
  emailHash: text('email_hash').notNull(),
  emailEncrypted: text('email_encrypted').notNull(),
  voterId: text('voter_id').notNull().default(''),
  deviceToken: text('device_token').notNull().default(''),
  phases: jsonb('phases').$type<string[]>().notNull().default([
    'round_of_16',
    'quarterfinals',
    'semifinals',
    'final',
  ]),
  followUpEnabled: boolean('follow_up_enabled').notNull().default(true),
  followUpHours: integer('follow_up_hours').notNull().default(3),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const reminderDeliveriesTable = pgTable(
  'reminder_deliveries',
  {
    id: text('id').primaryKey(),
    reminderId: text('reminder_id').notNull(),
    contestId: text('contest_id').notNull(),
    kind: text('kind').notNull(),
    provider: text('provider').notNull().default(''),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reminder_deliveries_unique_idx').on(
      table.reminderId,
      table.contestId,
      table.kind,
    ),
  ],
);

export const siteFeedbackTable = pgTable('site_feedback', {
  id: text('id').primaryKey(),
  authorName: text('author_name').notNull().default('Anônimo'),
  category: text('category').notNull().default('ideia'),
  message: text('message').notNull(),
  userUuid: text('user_uuid').notNull().default(''),
  pagePath: text('page_path').notNull().default('/'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const chatModerationQueueTable = pgTable('chat_moderation_queue', {
  id: text('id').primaryKey(),
  userUuid: text('user_uuid').notNull().default(''),
  channelName: text('channel_name').notNull(),
  channelUrl: text('channel_url').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  message: text('message').notNull(),
  aiRisk: text('ai_risk').notNull().default('medium'),
  aiCategory: text('ai_category').notNull().default('outro'),
  aiReason: text('ai_reason').notNull().default(''),
  status: text('status').notNull().default('pending'),
  reviewedBy: text('reviewed_by').notNull().default(''),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
