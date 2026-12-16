import {
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  Clock,
  Database,
  Download,
  ExternalLink,
  Layers,
  Lock,
  RefreshCw,
  UploadCloud,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { useRouter } from '../../context/RouterContext';
import type {
  AdminDbCounts,
  AdminSystemStatus,
} from '../../services/adminApiClient';
import {
  type FirestoreSnapshotSummary,
  downloadJsonBackup,
  exportFirestoreSnapshot,
  exportPostgresBackup,
  runFirestoreMigrationToPostgres,
} from '../../services/firestoreMigrationService';
import type { Group, MigrationReport, Participant, VoteRecord } from '../../types/championship';
import {
  type AdminNavigateFn,
  type AdminStatsSummary,
  formatTimestamp,
} from './adminUtils';

interface AdminOverviewTabProps {
  dbConfigured: boolean;
  dbCounts?: AdminDbCounts;
  systemStatus?: AdminSystemStatus;
  groups: Group[];
  participants: Participant[];
  votes: VoteRecord[];
  stats: AdminStatsSummary;
  registrationsCount: number;
  pendingRegistrationsCount: number;
  preRegistrationsCount: number;
  onNavigateTab: AdminNavigateFn;
  onDataMigrated: () => Promise<void>;
}

export function AdminOverviewTab({
  dbConfigured,
  dbCounts,
  systemStatus,
  groups,
  participants,
  votes,
  stats,
  registrationsCount,
  pendingRegistrationsCount,
  preRegistrationsCount,
  onNavigateTab,
  onDataMigrated,
}: AdminOverviewTabProps) {
  const { navigate } = useRouter();
  const realCount = participants.filter((p) => !p.isDemo).length;
  const openGroupsCount = groups.filter((g) => g.votingStatus === 'open').length;
  const publishedGroupsCount = groups.filter((g) => g.resultsPublished).length;

  const [scanningFirestore, setScanningFirestore] = useState(false);
  const [migratingPg, setMigratingPg] = useState(false);
  const [exportingPg, setExportingPg] = useState(false);
  const [snapshotSummary, setSnapshotSummary] = useState<FirestoreSnapshotSummary | null>(null);
  const [migrationReport, setMigrationReport] = useState<MigrationReport | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  const handleScanFirestore = async () => {
    setScanningFirestore(true);
    setMigrationError(null);
    try {
      const snap = await exportFirestoreSnapshot();
      setSnapshotSummary(snap);
    } catch (err) {
      setMigrationError(
        err instanceof Error
          ? err.message
          : 'Não foi possível ler as coleções do Firestore atual.',
      );
    } finally {
      setScanningFirestore(false);
    }
  };

  const handleRunMigration = async () => {
    if (!snapshotSummary) return;
    if (snapshotSummary.collectionErrors.length > 0) {
      setMigrationError(
        `Migração bloqueada: ${snapshotSummary.collectionErrors.length} coleção(ões) falharam na leitura do Firestore. Resolva as permissões e clique em "1. Ler Dados do Firestore" novamente.`,
      );
      return;
    }
    setMigratingPg(true);
    setMigrationError(null);
    try {
      const report = await runFirestoreMigrationToPostgres(snapshotSummary.snapshot);
      setMigrationReport(report);
      await onDataMigrated();
    } catch (err) {
      setMigrationError(
        err instanceof Error
          ? err.message
          : 'Erro ao gravar os dados migrados no PostgreSQL.',
      );
    } finally {
      setMigratingPg(false);
    }
  };

  const handleExportPostgresBackup = async () => {
    setExportingPg(true);
    setMigrationError(null);
    try {
      const backup = await exportPostgresBackup();
      downloadJsonBackup('campjp-postgres-backup', backup);
    } catch (err) {
      setMigrationError(
        err instanceof Error ? err.message : 'Erro ao exportar backup do PostgreSQL.',
      );
    } finally {
      setExportingPg(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="studio-panel p-5 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
            <BarChart2 className="w-4 h-4" />
            <span>Panorama em Tempo Real · Somente Administradores</span>
          </div>
          <h2 className="font-display text-xl font-bold text-white">Visão Geral & Relatório</h2>
          <p className="text-xs text-zinc-400">
            Acompanhe votos reais apurados no PostgreSQL, status de publicação e o assistente de
            migração segura do Firestore.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/')}
          className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-200 border border-zinc-800 hover:border-zinc-600 rounded-sm whitespace-nowrap shrink-0"
        >
          <span>Abrir Site Público</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Database Connection Status Banner */}
      {!dbConfigured ? (
        <div className="border border-amber-500/60 bg-[#15120a] p-5 rounded-sm space-y-2.5 text-xs">
          <div className="flex items-center gap-2 text-amber-300 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>PostgreSQL Externo Pendente (Configure DATABASE_URL)</span>
          </div>
          <p className="text-zinc-200 leading-relaxed">
            Para salvar todas as configurações, votações, anúncios e chat fora do Firebase, crie um
            banco gratuito no <strong>Neon</strong> ou <strong>Supabase</strong> e adicione a
            variável <code className="px-1.5 py-0.5 bg-zinc-900 rounded-sm text-amber-300">DATABASE_URL</code> nas
            variáveis de ambiente da <strong>Vercel</strong> (e no <code className="px-1.5 py-0.5 bg-zinc-900 rounded-sm">.env</code> local).
          </p>
          <p className="text-zinc-400">
            Enquanto a <code className="text-zinc-200">DATABASE_URL</code> não estiver configurada,
            as alterações administrativas retornam aviso de banco pendente sem sobrescrever nada.
          </p>
        </div>
      ) : (
        <div className="border border-emerald-700/50 bg-emerald-950/15 px-4 py-3 rounded-sm flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-emerald-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              <strong>PostgreSQL Conectado:</strong> persistência independente e salvamento
              automático 100% operacionais (Firebase usado apenas para seu login).
            </span>
          </div>
          <button
            type="button"
            disabled={exportingPg}
            onClick={() => void handleExportPostgresBackup()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-emerald-700/60 hover:border-emerald-500 text-emerald-200 rounded-sm shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exportingPg ? 'Gerando...' : 'Backup PostgreSQL (.json)'}</span>
          </button>
        </div>
      )}

      {/* Launch Readiness & Exact Neon Inventory */}
      {(systemStatus || dbCounts) && (
        <div className="studio-panel p-5 rounded-sm space-y-4 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
            <div>
              <h3 className="font-display text-sm font-bold text-white">
                Checklist de Lançamento & Inventário Salvo no Neon
              </h3>
              <p className="text-[11px] text-zinc-400">
                Conferência em tempo real do ambiente Vercel, autenticação Firebase e registros reais salvos no PostgreSQL.
              </p>
            </div>
            {systemStatus && (
              <span className="font-mono-tabular text-[11px] text-zinc-400">
                Ambiente: <strong className="text-zinc-200">{systemStatus.environment}</strong>
                {systemStatus.vercelRegion && systemStatus.vercelRegion !== 'local'
                  ? ` · ${systemStatus.vercelRegion}`
                  : ''}
              </span>
            )}
          </div>

          {systemStatus && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {[
                {
                  label: 'Neon PostgreSQL',
                  ok: systemStatus.dbConfigured,
                  detail: systemStatus.dbConfigured ? 'Conectado via DATABASE_URL' : 'DATABASE_URL ausente',
                },
                {
                  label: 'Firebase Admin / Auth',
                  ok: systemStatus.firebaseServiceAccountConfigured,
                  detail: systemStatus.firebaseServiceAccountConfigured
                    ? `Projeto ${systemStatus.firebaseProjectId}`
                    : 'FIREBASE_SERVICE_ACCOUNT_JSON ausente',
                },
                {
                  label: 'Votação HMAC (VOTING_HMAC_SECRET)',
                  ok: systemStatus.hmacSecretConfigured,
                  detail: systemStatus.hmacSecretConfigured
                    ? 'Chave estável configurada'
                    : 'Usando chave efêmera (defina na Vercel)',
                },
                {
                  label: 'Domínio & YouTube API',
                  ok: systemStatus.appUrlConfigured,
                  detail: `${systemStatus.appUrlConfigured ? 'APP_URL OK' : 'APP_URL pendente'} · ${
                    systemStatus.youtubeApiConfigured ? 'YouTube API OK' : 'Fallback público ativo'
                  }`,
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`px-3 py-2.5 rounded-sm border ${
                    item.ok
                      ? 'border-emerald-800/50 bg-emerald-950/10'
                      : 'border-amber-700/60 bg-amber-950/15'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-200">{item.label}</span>
                    <span
                      className={`font-mono-tabular text-[10px] font-semibold ${
                        item.ok ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {item.ok ? 'PRONTO' : 'ATENÇÃO'}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-1 truncate" title={item.detail}>
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          )}

          {dbCounts && (
            <div className="space-y-2">
              <p className="text-[11px] text-zinc-400 font-medium">
                Registros reais preservados no Neon PostgreSQL:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px] font-mono-tabular">
                {[
                  { label: 'Votos', value: dbCounts.votes },
                  { label: 'Comprovantes', value: dbCounts.voterReceipts },
                  { label: 'Participantes', value: dbCounts.participants },
                  { label: 'Grupos', value: dbCounts.groups },
                  { label: 'Confrontos', value: dbCounts.matchups },
                  { label: 'Resultados Pub.', value: dbCounts.publishedResults },
                  { label: 'Inscrições', value: dbCounts.registrations },
                  { label: 'Pré-Inscrições', value: dbCounts.preRegistrations },
                  { label: 'Banco Canais', value: dbCounts.channelRegistry },
                  { label: 'Anúncios', value: dbCounts.announcements },
                  { label: 'Msgs Chat', value: dbCounts.chatMessages },
                  { label: 'Contas Chat', value: dbCounts.chatUsers },
                  { label: 'Cargos Chat', value: dbCounts.chatRoles },
                  { label: 'Punições Chat', value: dbCounts.chatPunishments },
                  { label: 'Hist. Nomes', value: dbCounts.chatNameHistory },
                  { label: 'Curtidas Aviso', value: dbCounts.announcementLikes },
                  { label: 'Admins', value: dbCounts.admins },
                  { label: 'Audit Logs', value: dbCounts.auditLogs },
                ].map((entry) => (
                  <div
                    key={entry.label}
                    className="px-2.5 py-1.5 rounded-sm border border-zinc-800/80 bg-[#0b0b0e] flex items-center justify-between gap-2"
                  >
                    <span className="text-zinc-400 truncate">{entry.label}</span>
                    <span className="text-amber-300 font-semibold">{entry.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Verified Migration Wizard (Firestore -> PostgreSQL) */}
      <div className="studio-panel p-5 rounded-sm space-y-4 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-medium text-amber-400">
              <Database className="w-4 h-4" />
              <span>Assistente de Migração Verificada (Firestore → PostgreSQL)</span>
            </div>
            <h3 className="font-display text-base font-bold text-white">
              Preservar Todos os Dados, Participantes, Vídeos e Votos Existentes
            </h3>
            <p className="text-zinc-400 max-w-2xl">
              Leia as coleções antigas do Firestore com segurança, baixe um backup JSON completo e
              importe para o PostgreSQL sem apagar ou duplicar votos já contabilizados.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={scanningFirestore}
              onClick={() => void handleScanFirestore()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-45"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanningFirestore ? 'animate-spin' : ''}`} />
              <span>{scanningFirestore ? 'Lendo Firestore...' : '1. Ler Dados do Firestore'}</span>
            </button>

            {snapshotSummary && (
              <>
                <button
                  type="button"
                  onClick={() => downloadJsonBackup('campjp-firestore-backup', snapshotSummary)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 border border-zinc-700 hover:border-zinc-500 text-zinc-200 rounded-sm"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>2. Baixar Backup JSON</span>
                </button>

                <button
                  type="button"
                  disabled={!dbConfigured || migratingPg || snapshotSummary.collectionErrors.length > 0}
                  title={
                    snapshotSummary.collectionErrors.length > 0
                      ? 'Corrija os erros de leitura antes de migrar.'
                      : undefined
                  }
                  onClick={() => void handleRunMigration()}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-45"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>
                    {migratingPg
                      ? 'Migrando...'
                      : snapshotSummary.collectionErrors.length > 0
                        ? '3. Leitura Incompleta (Bloqueada)'
                        : '3. Migrar p/ PostgreSQL'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>

        {migrationError && (
          <div className="border border-red-900/60 bg-red-950/25 px-3.5 py-2.5 rounded-sm text-red-200">
            {migrationError}
          </div>
        )}

        {snapshotSummary && (
          <div className="space-y-4 bg-[#08080a] border border-zinc-800/80 p-4 rounded-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-white">
                Leitura do Firestore ({formatTimestamp(snapshotSummary.exportedAt)}):
              </p>
              <span className="font-mono-tabular text-amber-300">
                {snapshotSummary.counts.participants} participantes ·{' '}
                {snapshotSummary.counts.votes} votos ·{' '}
                {snapshotSummary.counts.registrations} inscrições ·{' '}
                {snapshotSummary.counts.liveAnnouncements} anúncios ·{' '}
                {snapshotSummary.counts.liveChatMessages} msgs chat
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2 text-[11px] font-mono-tabular">
              {[
                { label: 'championshipConfig', value: snapshotSummary.counts.hasConfig ? 1 : 0 },
                { label: 'groups', value: snapshotSummary.counts.groups },
                { label: 'matchups', value: snapshotSummary.counts.matchups },
                { label: 'participants', value: snapshotSummary.counts.participants },
                { label: 'votes', value: snapshotSummary.counts.votes },
                { label: 'voterReceipts', value: snapshotSummary.counts.voterReceipts },
                { label: 'publishedResults', value: snapshotSummary.counts.publishedResults },
                { label: 'registrations', value: snapshotSummary.counts.registrations },
                { label: 'preRegistrations', value: snapshotSummary.counts.preRegistrations },
                { label: 'channelRegistry', value: snapshotSummary.counts.channelRegistry },
                { label: 'liveAnnouncements', value: snapshotSummary.counts.liveAnnouncements },
                { label: 'liveAnnouncementLikes', value: snapshotSummary.counts.liveAnnouncementLikes },
                { label: 'liveChatMessages', value: snapshotSummary.counts.liveChatMessages },
                { label: 'chatRoles', value: snapshotSummary.counts.chatRoles },
                { label: 'chatUsers', value: snapshotSummary.counts.chatUsers },
                { label: 'chatPunishments', value: snapshotSummary.counts.chatPunishments },
                { label: 'chatBans', value: snapshotSummary.counts.chatBans },
                { label: 'chatMutes', value: snapshotSummary.counts.chatMutes },
                { label: 'chatNameHistory', value: snapshotSummary.counts.chatNameHistory },
                { label: 'chatUserRoles', value: snapshotSummary.counts.chatUserRoles },
                { label: 'admins', value: snapshotSummary.counts.admins },
              ].map((entry) => {
                const failed = snapshotSummary.collectionErrors.some(
                  (e) => e.collection === entry.label,
                );
                return (
                  <div
                    key={entry.label}
                    className={`px-2.5 py-1.5 rounded-sm border flex items-center justify-between gap-2 ${
                      failed
                        ? 'border-red-800/70 bg-red-950/25 text-red-200'
                        : 'border-zinc-800/80 bg-[#111115] text-zinc-300'
                    }`}
                  >
                    <span className="truncate">{entry.label}</span>
                    <span className={failed ? 'text-red-300 font-semibold' : 'text-amber-300 font-semibold'}>
                      {failed ? 'erro' : entry.value}
                    </span>
                  </div>
                );
              })}
            </div>

            {snapshotSummary.collectionErrors.length > 0 && (
              <div className="border border-red-900/60 bg-red-950/20 px-3 py-2 rounded-sm text-red-200 space-y-1">
                <p className="font-semibold">
                  Migração bloqueada: {snapshotSummary.collectionErrors.length} coleção(ões)
                  retornaram erro de leitura (verifique sua conta administrativa e refaça a leitura):
                </p>
                {snapshotSummary.collectionErrors.map((ce) => (
                  <p key={ce.collection} className="text-[11px] font-mono-tabular">
                    {ce.collection}: {ce.message}
                  </p>
                ))}
              </div>
            )}

            {snapshotSummary.groupVoteTotals.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {snapshotSummary.groupVoteTotals.map((g) => (
                  <span
                    key={g.groupId}
                    className="px-2.5 py-1 border border-zinc-800 bg-[#111115] rounded-sm font-mono-tabular text-zinc-200"
                  >
                    {g.groupId.toUpperCase()}: {g.votes} votos
                  </span>
                ))}
              </div>
            )}

            {snapshotSummary.participantsPreview.length > 0 && (
              <div className="space-y-2 border-t border-zinc-800/70 pt-3">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-zinc-200">
                    Canais, Vídeos e Votos encontrados no Firestore (
                    {snapshotSummary.participantsPreview.filter((p) => !p.isDemo).length} reais /{' '}
                    {snapshotSummary.participantsPreview.length} total)
                  </p>
                  <span className="text-[11px] text-zinc-500">
                    Dados ao vivo lidos diretamente do Firestore
                  </span>
                </div>
                <div className="max-h-72 overflow-y-auto border border-zinc-800/80 rounded-sm">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[#111115] text-zinc-400 border-b border-zinc-800 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 font-medium">Grupo</th>
                        <th className="px-3 py-2 font-medium">Canal / Editor</th>
                        <th className="px-3 py-2 font-medium">Edit / Vídeo</th>
                        <th className="px-3 py-2 font-medium text-right">Votos</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {snapshotSummary.participantsPreview.map((p) => (
                        <tr key={p.id} className="hover:bg-[#111116]">
                          <td className="px-3 py-2 font-mono-tabular text-zinc-300 uppercase whitespace-nowrap">
                            {p.groupId} #{p.slotOrder || '-'}
                          </td>
                          <td className="px-3 py-2 text-zinc-200">
                            <div className="font-medium flex items-center gap-1.5">
                              <span>{p.channelName || p.name}</span>
                              {p.isDemo && (
                                <span className="text-[10px] px-1 py-0.5 bg-zinc-800 text-zinc-400 rounded-sm">
                                  demo
                                </span>
                              )}
                            </div>
                            {p.channelUrl && (
                              <a
                                href={p.channelUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] text-amber-400 hover:underline break-all"
                              >
                                {p.channelUrl}
                              </a>
                            )}
                          </td>
                          <td className="px-3 py-2 text-zinc-300">
                            <div className="truncate max-w-[260px]" title={p.editTitle}>
                              {p.editTitle || 'Sem título'}
                            </div>
                            {p.youtubeUrl ? (
                              <a
                                href={p.youtubeUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] text-emerald-400 hover:underline break-all"
                              >
                                {p.youtubeUrl}
                              </a>
                            ) : (
                              <span className="text-[10px] text-zinc-500">Sem vídeo</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-tabular font-semibold text-amber-300 whitespace-nowrap">
                            {p.votes}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {snapshotSummary.registrationsPreview.length > 0 && (
              <div className="space-y-2 border-t border-zinc-800/70 pt-3">
                <p className="font-semibold text-zinc-200">
                  Inscrições lidas do Firestore ({snapshotSummary.registrationsPreview.length})
                </p>
                <div className="max-h-44 overflow-y-auto border border-zinc-800/80 rounded-sm divide-y divide-zinc-800/60">
                  {snapshotSummary.registrationsPreview.map((r) => (
                    <div
                      key={r.id}
                      className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-zinc-200">{r.name}</span>
                        {r.channelHandle && (
                          <span className="text-zinc-400 ml-1.5">{r.channelHandle}</span>
                        )}
                        {r.channelUrl && (
                          <a
                            href={r.channelUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="block text-[10px] text-amber-400 hover:underline break-all"
                          >
                            {r.channelUrl}
                          </a>
                        )}
                      </div>
                      <span className="px-2 py-0.5 border border-zinc-700 rounded-sm text-zinc-300 font-mono-tabular">
                        {r.status}
                        {r.assignedGroupId ? ` · ${r.assignedGroupId.toUpperCase()}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {migrationReport && (
          <div className="space-y-3 bg-emerald-950/20 border border-emerald-700/50 p-4 rounded-sm text-emerald-100">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <CheckCircle2 className="w-4 h-4" />
              <span>Migração Concluída e Conferida no PostgreSQL!</span>
            </div>
            <p className="font-mono-tabular text-[11px]">
              Grupos: {migrationReport.counts.groups} · Participantes:{' '}
              {migrationReport.counts.participants} · Votos inseridos:{' '}
              {migrationReport.counts.votesInserted} · Votos já existentes preservados:{' '}
              {migrationReport.counts.votesExistingSkipped} · Comprovantes:{' '}
              {migrationReport.counts.receiptsInserted} · Anúncios:{' '}
              {migrationReport.counts.announcements} · Chat:{' '}
              {migrationReport.counts.chatMessages} · Usuários Chat:{' '}
              {migrationReport.counts.chatUsers ?? 0} · Cargos:{' '}
              {migrationReport.counts.chatRoles ?? 0} · Vínculos Cargo:{' '}
              {migrationReport.counts.chatUserRoles ?? 0} · Punições:{' '}
              {migrationReport.counts.chatPunishments ?? 0} · Histórico Nomes:{' '}
              {migrationReport.counts.chatNameHistory ?? 0}
            </p>
            {migrationReport.groupVoteTotals.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {migrationReport.groupVoteTotals.map((g) => (
                  <span
                    key={g.groupId}
                    className="px-2.5 py-1 border border-emerald-700/50 bg-[#0b130f] rounded-sm font-mono-tabular"
                  >
                    PG {g.groupId.toUpperCase()}: {g.votes} votos
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Primary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 studio-panel rounded-sm divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80">
        <div className="p-5">
          <p className="text-xs text-zinc-500">Total de Votos</p>
          <p className="font-mono-tabular text-3xl font-semibold text-white mt-2">
            {stats.totalVotes}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {publishedGroupsCount}/{groups.length} grupos publicados
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-zinc-500">Participantes</p>
          <p className="font-mono-tabular text-3xl font-semibold text-white mt-2">
            {participants.length}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {realCount} reais · {Math.max(0, participants.length - realCount)} exemplos
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-zinc-500">Participante Mais Votado</p>
          <p className="text-sm font-semibold text-white mt-2 truncate">
            {stats.topParticipant && stats.topParticipant.votes > 0
              ? stats.topParticipant.participant.name
              : 'Sem votos ainda'}
          </p>
          <p className="font-mono-tabular text-xs text-zinc-500 mt-0.5">
            {stats.topParticipant ? `${stats.topParticipant.votes} votos` : '0 votos'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-zinc-500">Grupo Líder</p>
          <p className="text-sm font-semibold text-white mt-2 truncate">
            {stats.topGroup && stats.topGroup.votes > 0
              ? stats.topGroup.group.name
              : 'Sem votos ainda'}
          </p>
          <p className="font-mono-tabular text-xs text-zinc-500 mt-0.5">
            {stats.topGroup ? `${stats.topGroup.votes} votos` : '0 votos'}
          </p>
        </div>
      </div>

      {/* Quick Action Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <button
          type="button"
          onClick={() => onNavigateTab('participants', 'registrations')}
          className="studio-panel p-4 rounded-sm text-left hover:border-amber-400/50 transition-colors space-y-1.5"
        >
          <div className="flex items-center justify-between text-amber-400">
            <Users className="w-4 h-4" />
            <span className="font-mono-tabular">{pendingRegistrationsCount} pendentes</span>
          </div>
          <p className="font-display text-sm font-bold text-white">Central de Inscrições & Pré</p>
          <p className="text-zinc-400">
            {registrationsCount} na edição atual · {preRegistrationsCount} na pré de Ano Novo.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('voting')}
          className="studio-panel p-4 rounded-sm text-left hover:border-amber-400/50 transition-colors space-y-1.5"
        >
          <div className="flex items-center justify-between text-emerald-400">
            <Clock className="w-4 h-4" />
            <span className="font-mono-tabular">
              {openGroupsCount}/{groups.length} abertos
            </span>
          </div>
          <p className="font-display text-sm font-bold text-white">Votação, Foco & Apuração</p>
          <p className="text-zinc-400">
            Ative o Foco independente em 1 grupo, agende as chaves ou publique os classificados.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('participants', 'roster')}
          className="studio-panel p-4 rounded-sm text-left hover:border-amber-400/50 transition-colors space-y-1.5"
        >
          <div className="flex items-center justify-between text-zinc-300">
            <Layers className="w-4 h-4" />
            <span className="font-mono-tabular">{realCount} reais</span>
          </div>
          <p className="font-display text-sm font-bold text-white">Participantes & Fotos Reais</p>
          <p className="text-zinc-400">
            Atualize todas as fotos de canal no YouTube com 1 clique ou edite competidores.
          </p>
        </button>
      </div>

      {/* Participation by Group */}
      <div className="studio-panel rounded-sm p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-lg font-semibold text-white">
              Participação por Grupo
            </h3>
            <p className="text-xs text-zinc-500">
              Contagem real apurada diretamente do banco de votos
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-zinc-400">{groups.length} chaves</span>
        </div>

        <div className="space-y-3">
          {groups.map((g) => {
            const count = stats.votesByGroup.get(g.id) || 0;
            const ratio = count / stats.maxGroupVotes;
            return (
              <div key={g.id} className="grid grid-cols-12 items-center gap-3 text-xs">
                <span className="col-span-3 sm:col-span-2 font-medium text-zinc-300 truncate">
                  {g.name}
                </span>
                <div className="col-span-7 sm:col-span-8 h-2 bg-zinc-900 rounded-sm overflow-hidden">
                  <div
                    style={{
                      transform: `scaleX(${Math.max(0.01, ratio)})`,
                      transformOrigin: 'left',
                    }}
                    className="h-full w-full bg-amber-400/85 transition-transform duration-300"
                  />
                </div>
                <span className="col-span-2 text-right font-mono-tabular text-zinc-300">
                  {count}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent Votes Table */}
      <div className="studio-panel rounded-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-amber-400" />
            <h3 className="font-display text-base font-semibold text-white">
              Registro Recente de Votações
            </h3>
          </div>
          <span className="font-mono-tabular text-xs text-zinc-500">
            Últimos {Math.min(15, votes.length)} registros (Total geral: {stats.totalVotes})
          </span>
        </div>
        {votes.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            Nenhum voto registrado no banco até o momento.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800/80 text-zinc-500 bg-[#08080a]">
                <tr>
                  <th className="px-5 py-3 font-medium">Grupo</th>
                  <th className="px-5 py-3 font-medium">Participante</th>
                  <th className="px-5 py-3 font-medium">Identificador</th>
                  <th className="px-5 py-3 font-medium text-right">Data / Hora</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {votes.slice(0, 15).map((v) => {
                  const part = participants.find((p) => p.id === v.participantId);
                  const grp = groups.find((g) => g.id === v.groupId);
                  return (
                    <tr key={v.id} className="hover:bg-[#121216]">
                      <td className="px-5 py-3 text-zinc-200">{grp?.name || v.groupId}</td>
                      <td className="px-5 py-3 text-zinc-200">{part?.name || v.participantId}</td>
                      <td className="px-5 py-3 font-mono-tabular text-zinc-500">
                        {String(v.voterId || '').slice(0, 12)}…
                      </td>
                      <td className="px-5 py-3 font-mono-tabular text-zinc-400 text-right">
                        {formatTimestamp(v.updatedAt || v.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
