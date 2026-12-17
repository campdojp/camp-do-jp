import {
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  ChevronDown,
  Clock,
  Database,
  Download,
  ExternalLink,
  GitBranch,
  KeyRound,
  Lock,
  RefreshCw,
  Sparkles,
  UploadCloud,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { useRouter } from '../../context/RouterContext';
import { resolveFocusScope } from '../../server/votingFocusRotation';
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
import type {
  ChampionshipConfig,
  Group,
  Matchup,
  MigrationReport,
  Participant,
  VoteRecord,
} from '../../types/championship';
import {
  type AdminNavigateFn,
  type AdminStatsSummary,
  formatTimestamp,
} from './adminUtils';

interface AdminOverviewTabProps {
  dbConfigured: boolean;
  dbCounts?: AdminDbCounts;
  systemStatus?: AdminSystemStatus;
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  votes: VoteRecord[];
  stats: AdminStatsSummary;
  registrationsCount: number;
  pendingRegistrationsCount: number;
  preRegistrationsCount: number;
  secretNewYearCount?: number;
  busyAction?: string | null;
  onFocusOitavas?: () => void;
  onNavigateTab: AdminNavigateFn;
  onDataMigrated: () => Promise<void>;
}

export function AdminOverviewTab({
  dbConfigured,
  dbCounts,
  systemStatus,
  config,
  groups,
  matchups,
  participants,
  votes,
  stats,
  registrationsCount,
  pendingRegistrationsCount,
  preRegistrationsCount,
  secretNewYearCount = 0,
  busyAction,
  onFocusOitavas,
  onNavigateTab,
  onDataMigrated,
}: AdminOverviewTabProps) {
  const { navigate } = useRouter();
  const realCount = participants.filter((p) => !p.isDemo).length;
  const openGroupsCount = groups.filter((g) => g.votingStatus === 'open').length;
  const publishedGroupsCount = groups.filter((g) => g.resultsPublished).length;

  const r16Matchups = matchups.filter((m) => m.stage === 'round_of_16');
  const r16FilledCount = r16Matchups.filter(
    (m) => Boolean(m.participantAId && m.participantBId),
  ).length;
  const r16OpenCount = r16Matchups.filter((m) => m.votingStatus === 'open').length;

  const focusActive = Boolean(config.votingFocusEnabled ?? config.votingFocusMode);
  const focusScope = resolveFocusScope(config);
  const secretLimit = Math.max(1, Number(config.secretNewYearRegLimit) || 64);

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
      {/* Operational Command Banner: Oitavas + Secret 64-slot Prep */}
      <div className="studio-panel p-5 rounded-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
              <BarChart2 className="w-4 h-4 shrink-0" />
              <span>Central de Comando · Operação do Torneio</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              {config.tournamentFormat === '64_8x8'
                ? 'Modo 64 Vagas (8 Grupos × 8 · 16-avos → Final)'
                : 'Oitavas de Final & Preparação de Ano Novo'}
            </h2>
            <p className="text-xs text-zinc-400 max-w-2xl">
              Foco na Home:{' '}
              <strong className="text-zinc-200">
                {focusActive
                  ? `${focusScope === 'round_of_16' ? 'Oitavas' : focusScope === 'groups' ? 'Grupos' : focusScope} (${(config.votingFocusGroupId || 'a').toUpperCase()})`
                  : 'Desativado'}
              </strong>{' '}
              · Oitavas prontas:{' '}
              <strong className="text-zinc-200 font-mono-tabular">
                {r16FilledCount}/8 duelos ({r16OpenCount} abertos)
              </strong>{' '}
              · Link Secreto Ano Novo:{' '}
              <strong className="text-zinc-200 font-mono-tabular">
                {secretNewYearCount}/{secretLimit} vagas
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
            {onFocusOitavas && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onFocusOitavas}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap disabled:opacity-45"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {focusActive && focusScope === 'round_of_16'
                    ? 'Foco nas Oitavas ATIVO'
                    : 'Focar Oitavas na Home'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigateTab('voting', 'oitavas')}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>Configurar Oitavas</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('participants', 'registrations')}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 font-medium text-zinc-200 border border-zinc-700 hover:border-amber-400/60 bg-[#121216] rounded-sm whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5 text-amber-400" />
              <span>Link Secreto 64 Vagas</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/')}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 font-medium text-zinc-300 border border-zinc-800 hover:border-zinc-600 rounded-sm whitespace-nowrap"
            >
              <span>Ver Site</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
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
            {realCount}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {participants.length} totais ({Math.max(0, participants.length - realCount)} exemplos)
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-zinc-500">Mais Votado</p>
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
          <p className="text-xs text-zinc-500">Inscrições Pendentes</p>
          <p className="font-mono-tabular text-3xl font-semibold text-white mt-2">
            {pendingRegistrationsCount}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {registrationsCount} atuais · {preRegistrationsCount} pré/Ano Novo
          </p>
        </div>
      </div>

      {/* 3 Quick Workspace Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <button
          type="button"
          onClick={() => onNavigateTab('voting', 'oitavas')}
          className="studio-panel p-4 rounded-sm text-left hover:border-amber-400/50 transition-colors space-y-1.5"
        >
          <div className="flex items-center justify-between text-emerald-400">
            <Clock className="w-4 h-4" />
            <span className="font-mono-tabular">
              {openGroupsCount}/{groups.length} grupos abertos
            </span>
          </div>
          <p className="font-display text-sm font-bold text-white">Votações & Foco Ao Vivo</p>
          <p className="text-zinc-400">
            Agende as Oitavas, controle o Foco da Home e acompanhe a apuração em tempo real.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('bracket', 'knockout')}
          className="studio-panel p-4 rounded-sm text-left hover:border-amber-400/50 transition-colors space-y-1.5"
        >
          <div className="flex items-center justify-between text-amber-400">
            <GitBranch className="w-4 h-4" />
            <span className="font-mono-tabular">
              {config.tournamentFormat === '64_8x8' ? '64 vagas (8×8)' : '32 vagas (8×4)'}
            </span>
          </div>
          <p className="font-display text-sm font-bold text-white">Chaveamento & 64 Vagas</p>
          <p className="text-zinc-400">
            Monte Oitavas até a Final, sorteie chaves ou prepare a estrutura 8×8 com 16-avos.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('participants', 'registrations')}
          className="studio-panel p-4 rounded-sm text-left hover:border-amber-400/50 transition-colors space-y-1.5"
        >
          <div className="flex items-center justify-between text-zinc-300">
            <Users className="w-4 h-4" />
            <span className="font-mono-tabular">
              {secretNewYearCount}/{secretLimit} secreto
            </span>
          </div>
          <p className="font-display text-sm font-bold text-white">
            Participantes & Link Secreto
          </p>
          <p className="text-zinc-400">
            Gerencie editores, vídeos, fotos e o convite privado de 64 vagas de Ano Novo.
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
                  <th className="px-5 py-3 font-medium">Grupo / Confronto</th>
                  <th className="px-5 py-3 font-medium">Participante</th>
                  <th className="px-5 py-3 font-medium">Identificador</th>
                  <th className="px-5 py-3 font-medium text-right">Data / Hora</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {votes.slice(0, 15).map((v) => {
                  const part = participants.find((p) => p.id === v.participantId);
                  const grp = groups.find((g) => g.id === v.groupId);
                  const mat = matchups.find((m) => m.id === v.groupId);
                  return (
                    <tr key={v.id} className="hover:bg-[#121216]">
                      <td className="px-5 py-3 text-zinc-200">
                        {grp?.name || mat?.label || v.groupId.toUpperCase()}
                      </td>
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

      {/* Collapsible Technical Diagnostics, Backup & Migration Panel */}
      <details
        open={!dbConfigured}
        className="studio-panel rounded-sm group overflow-hidden text-xs"
      >
        <summary className="px-5 py-4 flex items-center justify-between gap-3 cursor-pointer select-none hover:bg-[#111116] transition-colors">
          <div className="flex items-center gap-2.5 min-w-0">
            <Database className="w-4 h-4 text-zinc-400 shrink-0" />
            <span className="font-display text-sm font-semibold text-white">
              Diagnóstico Neon, Backup (.json) & Migração Firestore
            </span>
            {dbConfigured ? (
              <span className="font-mono-tabular text-[11px] text-emerald-400">
                · PostgreSQL Conectado
              </span>
            ) : (
              <span className="font-mono-tabular text-[11px] text-amber-300">
                · Configure DATABASE_URL
              </span>
            )}
          </div>
          <ChevronDown className="w-4 h-4 text-zinc-400 transition-transform group-open:rotate-180 shrink-0" />
        </summary>

        <div className="p-5 pt-2 border-t border-zinc-800/80 space-y-5">
          {!dbConfigured ? (
            <div className="border border-amber-500/60 bg-[#15120a] p-4 rounded-sm space-y-2">
              <div className="flex items-center gap-2 text-amber-300 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>PostgreSQL Externo Pendente (Configure DATABASE_URL)</span>
              </div>
              <p className="text-zinc-300 leading-relaxed">
                Adicione a variável <code className="px-1 bg-zinc-900 text-amber-300">DATABASE_URL</code>{' '}
                no painel da Vercel (Environment Variables → Production) para habilitar salvamento completo.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-emerald-800/50 bg-emerald-950/15 px-4 py-3 rounded-sm">
              <div className="flex items-center gap-2 text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>PostgreSQL operacional e sincronizado com o site público.</span>
              </div>
              <button
                type="button"
                disabled={exportingPg}
                onClick={() => void handleExportPostgresBackup()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-emerald-700/60 hover:border-emerald-500 text-emerald-200 rounded-sm shrink-0 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exportingPg ? 'Gerando...' : 'Baixar Backup PostgreSQL (.json)'}</span>
              </button>
            </div>
          )}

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
                  label: 'Votação HMAC',
                  ok: systemStatus.hmacSecretConfigured,
                  detail: systemStatus.hmacSecretConfigured
                    ? 'VOTING_HMAC_SECRET configurada'
                    : 'Chave efêmera (defina na Vercel)',
                },
                {
                  label: 'Domínio & YouTube',
                  ok: systemStatus.appUrlConfigured,
                  detail: `${systemStatus.appUrlConfigured ? 'APP_URL OK' : 'APP_URL pendente'} · ${
                    systemStatus.youtubeApiConfigured ? 'YT API OK' : 'Fallback público'
                  }`,
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`px-3 py-2 rounded-sm border ${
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
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px] font-mono-tabular">
              {[
                { label: 'Votos', value: dbCounts.votes },
                { label: 'Participantes', value: dbCounts.participants },
                { label: 'Grupos', value: dbCounts.groups },
                { label: 'Confrontos', value: dbCounts.matchups },
                { label: 'Inscrições', value: dbCounts.registrations },
                { label: 'Pré-Inscrições', value: dbCounts.preRegistrations },
                { label: 'Banco Canais', value: dbCounts.channelRegistry },
                { label: 'Anúncios', value: dbCounts.announcements },
                { label: 'Msgs Chat', value: dbCounts.chatMessages },
                { label: 'Contas Chat', value: dbCounts.chatUsers },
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
          )}

          <div className="border-t border-zinc-800/80 pt-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-semibold text-white">
                  Migração Verificada (Firestore → PostgreSQL)
                </h4>
                <p className="text-zinc-400">
                  Leia coleções antigas do Firestore com segurança ou baixe um snapshot completo.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={scanningFirestore}
                  onClick={() => void handleScanFirestore()}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-45"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanningFirestore ? 'animate-spin' : ''}`} />
                  <span>{scanningFirestore ? 'Lendo Firestore...' : '1. Ler Firestore'}</span>
                </button>
                {snapshotSummary && (
                  <>
                    <button
                      type="button"
                      onClick={() => downloadJsonBackup('campjp-firestore-backup', snapshotSummary)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-zinc-700 text-zinc-200 rounded-sm"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>2. Backup JSON</span>
                    </button>
                    <button
                      type="button"
                      disabled={
                        !dbConfigured || migratingPg || snapshotSummary.collectionErrors.length > 0
                      }
                      onClick={() => void handleRunMigration()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm disabled:opacity-45"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>{migratingPg ? 'Migrando...' : '3. Migrar p/ PostgreSQL'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {migrationError && (
              <div className="border border-red-900/60 bg-red-950/25 px-3 py-2 rounded-sm text-red-200">
                {migrationError}
              </div>
            )}

            {snapshotSummary && (
              <div className="bg-[#08080a] border border-zinc-800/80 p-3 rounded-sm text-[11px] font-mono-tabular text-amber-300">
                Snapshot ({formatTimestamp(snapshotSummary.exportedAt)}):{' '}
                {snapshotSummary.counts.participants} participantes · {snapshotSummary.counts.votes}{' '}
                votos · {snapshotSummary.counts.registrations} inscrições ·{' '}
                {snapshotSummary.counts.liveChatMessages} msgs chat
              </div>
            )}

            {migrationReport && (
              <div className="bg-emerald-950/20 border border-emerald-700/50 p-3 rounded-sm text-emerald-100 text-[11px] font-mono-tabular">
                Migração concluída: {migrationReport.counts.participants} participantes ·{' '}
                {migrationReport.counts.votesInserted} votos inseridos ·{' '}
                {migrationReport.counts.votesExistingSkipped} preservados.
              </div>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
