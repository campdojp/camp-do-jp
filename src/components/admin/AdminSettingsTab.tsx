import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  Film,
  GitBranch,
  KeyRound,
  Layers,
  MessageSquare,
  Plus,
  Search,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  Users,
  Vote,
  Wrench,
  X,
  Youtube,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_CHAMPIONSHIP_CONFIG,
  DEFAULT_NEW_YEAR_TEASER,
  DEFAULT_STAGE_VIDEO_RULES,
} from '../../config/constants';
import type { AdminSystemStatus } from '../../services/adminApiClient';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../../services/authService';
import {
  addAdminUser,
  applyTournamentFormat,
  ensureChampionshipInitialized,
  removeAdminUser,
  revokeAllSecondaryAdmins,
  saveChampionshipConfig,
} from '../../services/championshipService';
import type {
  AdminAuditLog,
  AdminUser,
  AuthSessionState,
  ChampionshipConfig,
  ChampionshipStatus,
  RegistrationMode,
} from '../../types/championship';
import { resolveRegistrationMode } from '../../utils/votingRules';
import { AdminPartnersTab } from './AdminAnnouncementsPartnersTabs';
import { AdminAuditTab } from './AdminAuditTab';
import { AdminEasterEggsGuide } from './AdminEasterEggsGuide';
import { AdminStageCueControl } from './AdminStageCueControl';
import {
  type AdminActionRunner,
  type AdminNavigateFn,
  type AdminSettingsSection,
  normalizeSettingsSubSection,
  parseDatetimeLocalInput,
  toDatetimeLocalValue,
} from './adminUtils';

interface AdminSettingsTabProps {
  authSession: AuthSessionState;
  actorRole?: 'super_admin' | 'admin' | null;
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  admins: AdminUser[];
  auditLogs?: AdminAuditLog[];
  systemStatus?: AdminSystemStatus;
  isPreviewDemo: boolean;
  busyAction: string | null;
  runAction: AdminActionRunner;
  onSyncAllAvatars: (scope?: 'all' | 'partners') => Promise<void>;
  requestedSubSection?: string | null;
  onNavigateTab?: AdminNavigateFn;
}

interface SettingCategoryDef {
  id: AdminSettingsSection;
  label: string;
  shortDesc: string;
  icon: typeof FileText;
  keywords: string;
}

const SETTING_CATEGORIES: SettingCategoryDef[] = [
  {
    id: 'identidade',
    label: 'Identidade & Textos',
    shortDesc: 'Nome, edição, selo Hero, rodapé',
    icon: FileText,
    keywords: 'titulo nome organizador edicao status hero slogan tagline rodape footer',
  },
  {
    id: 'estrutura',
    label: 'Formato 32/64 & Chaves',
    shortDesc: '32 vs 64 vagas, grupos, mata-mata',
    icon: Layers,
    keywords: 'formato 32 64 vagas grupos 8x4 8x8 16-avos chaveamento ordenacao',
  },
  {
    id: 'votacao',
    label: 'Votação & Edits por Fase',
    shortDesc: 'Foco, vitrine justa e troca nas Oitavas/Final',
    icon: Vote,
    keywords: 'votacao cronometro foco auto rotacao intervalo oitavas final banner aviso ocultar videos grupo a vitrine troca edit fase',
  },
  {
    id: 'inscricoes',
    label: 'Inscrições & 64 Vagas',
    shortDesc: 'Pública, pré-inscrição e secreto',
    icon: KeyRound,
    keywords: 'inscricao pre inscricao ano novo secreto 64 vagas agendamento limite',
  },
  {
    id: 'comunidade',
    label: 'Chat, Parceiros & Avisos',
    shortDesc: 'Chat, slow mode, manutenção',
    icon: MessageSquare,
    keywords: 'chat lento slow mode bloqueio parceiros manutencao banner',
  },
  {
    id: 'timeline',
    label: 'Cronograma na Home',
    shortDesc: 'Etapas, datas e ordem visual',
    icon: Clock,
    keywords: 'etapas fases linha do tempo cronograma home datas',
  },
  {
    id: 'regulamento',
    label: 'Regulamento (01–08)',
    shortDesc: 'Capítulos e regras oficiais',
    icon: BookOpen,
    keywords: 'regulamento regras criterios desempate desclassificacao capitulos',
  },
  {
    id: 'parceiros',
    label: 'Organizador & Parceiros',
    shortDesc: 'Canais YouTube e fotos',
    icon: Youtube,
    keywords: 'parceiros youtubers fotos avatar organizador jpedits',
  },
  {
    id: 'sistema',
    label: 'Admins, Segredos & Backup',
    shortDesc: 'Easter eggs, permissões e JSON',
    icon: Shield,
    keywords: 'admin super_admin email permissoes auditoria backup json exportar easter eggs segredos temas beat-sync',
  },
];

const REGULATION_CHAPTERS: Array<{
  key: keyof ChampionshipConfig['regulation'];
  num: string;
  label: string;
  hint: string;
}> = [
  { key: 'generalRules', num: '01', label: 'Regras Gerais', hint: 'Diretrizes centrais e formatos aceitos' },
  { key: 'participationRules', num: '02', label: 'Participação', hint: 'Vagas, requisitos e envio de canal' },
  { key: 'evaluationCriteria', num: '03', label: 'Avaliação', hint: 'Ritmo, sound design, cortes e color' },
  { key: 'groupFormat', num: '04', label: 'Grupos', hint: 'Classificação por chave e vagas' },
  { key: 'votingFormat', num: '05', label: 'Votação', hint: 'Regra de 1 voto secreto por dispositivo' },
  { key: 'tiebreakers', num: '06', label: 'Desempate', hint: 'Critérios aplicados em empate técnico' },
  { key: 'schedule', num: '07', label: 'Cronograma', hint: 'Horários oficiais e prazos por fase' },
  { key: 'disqualificationRules', num: '08', label: 'Desclassificação', hint: 'Conduta e integridade de votos' },
];

function SettingSwitchRow({
  label,
  description,
  checked,
  onChange,
  badge,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  badge?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`w-full p-4 rounded-sm border text-left transition-colors flex items-center justify-between gap-4 ${
        checked
          ? 'border-amber-400/50 bg-amber-400/10'
          : 'border-zinc-800/80 bg-[#0b0b0e] hover:border-zinc-600'
      }`}
    >
      <div className="space-y-0.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-white">{label}</span>
          {badge && (
            <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded-sm border border-amber-400/40 text-amber-300">
              {badge}
            </span>
          )}
        </div>
        <p className="text-[11px] text-zinc-400 leading-relaxed">{description}</p>
      </div>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? 'bg-amber-400 border-amber-400'
            : 'bg-zinc-900 border-zinc-700'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full transition-transform ${
            checked
              ? 'translate-x-5 bg-zinc-950'
              : 'translate-x-1 bg-zinc-400'
          }`}
        />
      </span>
    </button>
  );
}

export function AdminSettingsTab({
  authSession,
  actorRole,
  configDraft,
  setConfigDraft,
  admins,
  auditLogs = [],
  systemStatus,
  isPreviewDemo,
  busyAction,
  runAction,
  onSyncAllAvatars,
  requestedSubSection,
  onNavigateTab,
}: AdminSettingsTabProps) {
  const [section, setSection] = useState<AdminSettingsSection>('identidade');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeRegChapter, setActiveRegChapter] =
    useState<keyof ChampionshipConfig['regulation']>('generalRules');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<'admin' | 'super_admin'>('admin');
  const [jsonExportedMsg, setJsonExportedMsg] = useState(false);

  useEffect(() => {
    const normalized = normalizeSettingsSubSection(requestedSubSection || undefined);
    if (normalized) {
      setSection(normalized);
    }
  }, [requestedSubSection]);

  const canManageAdmins = authSession.isBootstrappedAdmin || actorRole === 'super_admin';
  const safeStageHistory = Array.isArray(configDraft.stageHistory) ? configDraft.stageHistory : [];
  const safeRegulation = {
    ...DEFAULT_CHAMPIONSHIP_CONFIG.regulation,
    ...(configDraft.regulation || {}),
  };

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return SETTING_CATEGORIES;
    return SETTING_CATEGORIES.filter(
      (cat) =>
        cat.label.toLowerCase().includes(q) ||
        cat.shortDesc.toLowerCase().includes(q) ||
        cat.keywords.toLowerCase().includes(q),
    );
  }, [searchQuery]);

  useEffect(() => {
    if (filteredCategories.length > 0 && !filteredCategories.some((c) => c.id === section)) {
      setSection(filteredCategories[0].id);
    }
  }, [filteredCategories, section]);

  const activeCategoryMeta =
    SETTING_CATEGORIES.find((c) => c.id === section) || SETTING_CATEGORIES[0];

  const handleSaveSettings = (e?: React.FormEvent) => {
    e?.preventDefault();
    const normalizedConfig: ChampionshipConfig = {
      ...configDraft,
      votingFocusMode: Boolean(configDraft.votingFocusEnabled ?? configDraft.votingFocusMode),
      votingFocusEnabled: Boolean(configDraft.votingFocusEnabled ?? configDraft.votingFocusMode),
    };
    void runAction(
      'save-config',
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false, normalizedConfig);
        } else {
          await saveChampionshipConfig(normalizedConfig);
        }
      },
      'Todas as configurações do sistema foram salvas e publicadas no site.',
    );
  };

  const handleDownloadConfigJson = () => {
    try {
      const payload = { ...configDraft, secretNewYearRegToken: undefined };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `campjp-config-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setJsonExportedMsg(true);
      window.setTimeout(() => setJsonExportedMsg(false), 3000);
    } catch {
      // Ignore browser download failure
    }
  };

  const moveStage = (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= safeStageHistory.length) return;
    const next = [...safeStageHistory];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    setConfigDraft({ ...configDraft, stageHistory: next });
  };

  const isStandaloneTab = section === 'parceiros' || section === 'sistema';
  const currentRegMeta =
    REGULATION_CHAPTERS.find((c) => c.key === activeRegChapter) || REGULATION_CHAPTERS[0];

  return (
    <div className="space-y-6">
      {/* Top Studio Settings Header + Instant Search */}
      <div className="studio-panel-accent p-5 sm:p-6 rounded-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono-tabular text-amber-400">
            <Sliders className="w-3.5 h-3.5 shrink-0" />
            <span>CENTRAL DE CONFIGURAÇÕES · {SETTING_CATEGORIES.length} ÁREAS</span>
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
            Estúdio Completo do Campeonato
          </h2>
          <p className="text-xs text-zinc-400 max-w-2xl">
            Cada aspecto público e operacional do CAMP JP está dividido por domínio com busca
            instantânea, switches visuais e publicação em um clique.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <div className="relative min-w-[230px]">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar configuração..."
              className="w-full min-h-[40px] pl-9 pr-8 py-2 text-xs bg-[#0b0b0e] border border-zinc-700 rounded-sm text-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {!isStandaloneTab && (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => handleSaveSettings()}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap transition-colors disabled:opacity-45"
            >
              {busyAction === 'save-config' ? 'Publicando...' : 'Salvar Configurações'}
            </button>
          )}
        </div>
      </div>

      {/* Organized 2-Column Command Settings Architecture */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Vertical Category Rail */}
        <aside className="lg:col-span-4 xl:col-span-3 studio-panel rounded-sm p-2.5 space-y-1">
          <p className="px-2.5 py-1.5 text-[10px] font-mono-tabular uppercase tracking-wider text-zinc-500">
            Categorias ({filteredCategories.length})
          </p>
          {filteredCategories.length === 0 ? (
            <p className="px-3 py-6 text-xs text-zinc-500 text-center">
              Nenhuma categoria encontrada para &ldquo;{searchQuery}&rdquo;.
            </p>
          ) : (
            filteredCategories.map((cat) => {
              const Icon = cat.icon;
              const active = section === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSection(cat.id)}
                  className={`w-full p-2.5 rounded-sm text-left transition-colors flex items-start gap-2.5 border ${
                    active
                      ? 'bg-zinc-100 border-zinc-100 text-zinc-950'
                      : 'border-transparent text-zinc-300 hover:bg-[#121216] hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      active ? 'text-zinc-950' : 'text-amber-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-semibold truncate ${
                        active ? 'text-zinc-950' : 'text-white'
                      }`}
                    >
                      {cat.label}
                    </p>
                    <p
                      className={`text-[11px] truncate ${
                        active ? 'text-zinc-700' : 'text-zinc-400'
                      }`}
                    >
                      {cat.shortDesc}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </aside>

        {/* Right Structured Settings Workspace */}
        <div className="lg:col-span-8 xl:col-span-9 min-w-0 space-y-6">
          {section === 'parceiros' ? (
            <AdminPartnersTab
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              isPreviewDemo={isPreviewDemo}
              busyAction={busyAction}
              runAction={runAction}
              onSyncAllAvatars={onSyncAllAvatars}
            />
          ) : section === 'sistema' ? (
            <div className="space-y-6">
              {/* Config Export / Tools Card */}
              <div className="studio-panel rounded-sm p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-xs font-mono-tabular text-amber-400">
                      <Wrench className="w-3.5 h-3.5" />
                      <span>PORTABILIDADE & CÓPIA DE SEGURANÇA</span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-white">
                      Exportar Configurações Atuais (.json)
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Baixe todas as definições do campeonato, etapas e regulamento em arquivo JSON.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadConfigJson}
                    className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm shrink-0"
                  >
                    {jsonExportedMsg ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Download Iniciado!</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4" />
                        <span>Baixar JSON de Config</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Admin Access Control */}
              {canManageAdmins && (
                <div className="studio-panel rounded-sm p-6 space-y-5">
                  <div className="border-b border-zinc-800/80 pb-4">
                    <div className="flex items-center gap-2 text-xs font-mono-tabular text-amber-400">
                      <Shield className="w-3.5 h-3.5" />
                      <span>EQUIPE ADMINISTRATIVA</span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-white mt-0.5">
                      Administradores Autorizados ({admins.length})
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Adicione contas Google verificadas para operar este painel com segurança.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <input
                      type="email"
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      placeholder="E-mail Google verificado"
                      className="px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    />
                    <select
                      value={newAdminRole}
                      onChange={(e) =>
                        setNewAdminRole(e.target.value === 'super_admin' ? 'super_admin' : 'admin')
                      }
                      aria-label="Nível de permissão"
                      className="px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    >
                      <option value="admin">Administrador (Operação)</option>
                      <option value="super_admin">Super Administrador (Total)</option>
                    </select>
                    <button
                      type="button"
                      disabled={!newAdminEmail.trim() || Boolean(busyAction)}
                      onClick={() =>
                        void runAction(
                          'add-admin',
                          async () => {
                            await addAdminUser(newAdminEmail, newAdminEmail, newAdminRole);
                            setNewAdminEmail('');
                          },
                          'Administrador adicionado com sucesso.',
                        )
                      }
                      className="min-h-[42px] px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm disabled:opacity-40"
                    >
                      Conceder Acesso
                    </button>
                  </div>

                  {Array.isArray(systemStatus?.envAdminEmails) &&
                    systemStatus.envAdminEmails.length > 0 && (
                      <div className="border border-amber-500/40 bg-amber-500/10 rounded-sm p-3.5 text-xs space-y-1">
                        <p className="font-semibold text-amber-200">
                          Variável de ambiente ADMIN_EMAILS ativa ({systemStatus.envAdminEmails.length})
                        </p>
                        <p className="text-zinc-300 leading-relaxed">
                          Os seguintes e-mails possuem acesso via configuração da Vercel:{' '}
                          <span className="font-mono-tabular text-white">
                            {systemStatus.envAdminEmails.join(', ')}
                          </span>
                          . Para restringir apenas ao seu e-mail principal, remova os extras de{' '}
                          <span className="font-mono-tabular">ADMIN_EMAILS</span> na Vercel.
                        </p>
                      </div>
                    )}

                  {admins.length > 0 && (
                    <div className="space-y-3 border-t border-zinc-800 pt-3">
                      {admins.some(
                        (a) => (a.email || '').toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL,
                      ) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                          <span className="text-[11px] text-zinc-400">
                            Revogar todos os acessos secundários mantendo apenas o administrador
                            principal ({BOOTSTRAPPED_ADMIN_EMAIL}):
                          </span>
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void runAction(
                                'revoke-all-secondary-admins',
                                async () => {
                                  await revokeAllSecondaryAdmins();
                                },
                                'Todos os administradores secundários foram revogados.',
                              )
                            }
                            className="px-3 py-1.5 text-[11px] font-semibold border border-red-900/60 bg-red-950/25 hover:bg-red-950/45 text-red-200 rounded-sm disabled:opacity-45"
                          >
                            Revogar Outros Admins
                          </button>
                        </div>
                      )}
                      <div className="divide-y divide-zinc-800 text-xs">
                        {admins.map((adm) => {
                          const isPrimary =
                            (adm.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
                          return (
                            <div
                              key={adm.email || adm.uid}
                              className="py-3 flex items-center justify-between gap-4"
                            >
                              <div>
                                <p className="text-zinc-200 font-medium">{adm.email}</p>
                                <p className="font-mono-tabular text-[11px] text-amber-400">
                                  {adm.role === 'super_admin' ? 'super_admin' : 'admin'}
                                  {isPrimary ? ' · Principal' : ''}
                                </p>
                              </div>
                              {!isPrimary && (
                                <button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() =>
                                    void runAction(
                                      `rm-adm-${adm.email || adm.uid}`,
                                      () => removeAdminUser(adm.email || adm.uid),
                                      'Administrador removido.',
                                    )
                                  }
                                  className="text-zinc-400 hover:text-red-400 font-medium disabled:opacity-45"
                                >
                                  Revogar
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <AdminEasterEggsGuide defaultOpen />

              <AdminAuditTab auditLogs={auditLogs} />
            </div>
          ) : (
            <form onSubmit={handleSaveSettings} noValidate className="space-y-6">
              {/* Category Header Card */}
              <div className="studio-panel rounded-sm p-6 space-y-6">
                <div className="flex items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
                  <div className="flex items-center gap-2.5">
                    <activeCategoryMeta.icon className="w-4 h-4 text-amber-400 shrink-0" />
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">
                        {activeCategoryMeta.label}
                      </h3>
                      <p className="text-xs text-zinc-400">{activeCategoryMeta.shortDesc}</p>
                    </div>
                  </div>
                </div>

                {/* 1. IDENTIDADE & TEXTOS PÚBLICOS */}
                {section === 'identidade' && (
                  <div className="space-y-6 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Nome do Campeonato
                        </label>
                        <input
                          type="text"
                          value={configDraft.title}
                          onChange={(e) => setConfigDraft({ ...configDraft, title: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Organizador / Canal Oficial
                        </label>
                        <input
                          type="text"
                          value={configDraft.organizer}
                          onChange={(e) =>
                            setConfigDraft({ ...configDraft, organizer: e.target.value })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Etiqueta da Edição
                        </label>
                        <input
                          type="text"
                          value={configDraft.edition}
                          onChange={(e) => setConfigDraft({ ...configDraft, edition: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Status Oficial do Torneio
                        </label>
                        <select
                          value={configDraft.status}
                          onChange={(e) =>
                            setConfigDraft({
                              ...configDraft,
                              status: e.target.value as ChampionshipStatus,
                            })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        >
                          <option value="draft">Em preparação</option>
                          <option value="open">Votação em andamento</option>
                          <option value="evaluating">Em apuração</option>
                          <option value="finished">Edição encerrada</option>
                        </select>
                      </div>
                    </div>

                    <div className="border-t border-zinc-800/80 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Selo de Destaque na Home (opcional)
                        </label>
                        <input
                          type="text"
                          value={configDraft.heroBadgeLabel || ''}
                          onChange={(e) =>
                            setConfigDraft({ ...configDraft, heroBadgeLabel: e.target.value })
                          }
                          placeholder="Usa a Edição Atual se ficar vazio"
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Subtítulo Principal do Hero (opcional)
                        </label>
                        <input
                          type="text"
                          value={configDraft.heroTagline || ''}
                          onChange={(e) =>
                            setConfigDraft({ ...configDraft, heroTagline: e.target.value })
                          }
                          placeholder="Padrão: Campeonato Oficial de Edição"
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-zinc-300 font-medium mb-1.5">
                        Descrição Institucional do Campeonato
                      </label>
                      <textarea
                        rows={3}
                        value={configDraft.description}
                        onChange={(e) =>
                          setConfigDraft({ ...configDraft, description: e.target.value })
                        }
                        className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white leading-relaxed"
                      />
                    </div>

                    <div>
                      <label className="block text-zinc-300 font-medium mb-1.5">
                        Nota Extra no Rodapé de Todas as Páginas (opcional)
                      </label>
                      <input
                        type="text"
                        value={configDraft.customFooterNote || ''}
                        onChange={(e) =>
                          setConfigDraft({ ...configDraft, customFooterNote: e.target.value })
                        }
                        placeholder="Ex: Rumo às Oitavas de Final · Transmissão oficial no YouTube"
                        className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                      />
                    </div>
                  </div>
                )}

                {/* 2. ESTRUTURA (32 vs 64) & CHAVEAMENTO */}
                {section === 'estrutura' && (
                  <div className="space-y-6 text-xs">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div
                        className={`p-4 rounded-sm border space-y-3 ${
                          configDraft.tournamentFormat !== '64_8x8'
                            ? 'border-amber-400/60 bg-amber-400/10'
                            : 'border-zinc-800 bg-[#0b0b0e]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-bold text-white">
                            Formato Clássico · 32 Vagas
                          </span>
                          {configDraft.tournamentFormat !== '64_8x8' && (
                            <span className="font-mono-tabular text-[10px] font-bold text-amber-400">
                              ATIVO
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-relaxed">
                          8 grupos com 4 editores cada. Top 2 de cada grupo avançam direto para as
                          Oitavas de Final (16 duelos até o título).
                        </p>
                        <button
                          type="button"
                          disabled={Boolean(busyAction) || configDraft.tournamentFormat !== '64_8x8'}
                          onClick={() =>
                            void runAction(
                              'settings-format-32',
                              async () => {
                                if (isPreviewDemo) await ensureChampionshipInitialized(false);
                                const saved = await applyTournamentFormat('32_8x4');
                                setConfigDraft(saved);
                              },
                              'Estrutura alterada para 32 vagas (8 grupos × 4 · Top 2).',
                            )
                          }
                          className="w-full min-h-[38px] px-3 py-1.5 rounded-sm font-semibold bg-zinc-100 hover:bg-white text-zinc-950 disabled:opacity-45"
                        >
                          {configDraft.tournamentFormat !== '64_8x8'
                            ? 'Formato 32 Vagas Ativo'
                            : 'Ativar 32 Vagas (8×4)'}
                        </button>
                      </div>

                      <div
                        className={`p-4 rounded-sm border space-y-3 ${
                          configDraft.tournamentFormat === '64_8x8'
                            ? 'border-amber-400/60 bg-amber-400/10'
                            : 'border-zinc-800 bg-[#0b0b0e]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-bold text-white">
                            Edição Expandida · 64 Vagas
                          </span>
                          {configDraft.tournamentFormat === '64_8x8' && (
                            <span className="font-mono-tabular text-[10px] font-bold text-amber-400">
                              ATIVO
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-relaxed">
                          8 grupos com 8 competidores em cada. Os 4 melhores avançam para os
                          16-avos de Final (32 classificados → Final).
                        </p>
                        <button
                          type="button"
                          disabled={Boolean(busyAction) || configDraft.tournamentFormat === '64_8x8'}
                          onClick={() =>
                            void runAction(
                              'settings-format-64',
                              async () => {
                                if (isPreviewDemo) await ensureChampionshipInitialized(false);
                                const saved = await applyTournamentFormat('64_8x8');
                                setConfigDraft(saved);
                              },
                              'Estrutura preparada para 64 vagas (8 grupos × 8 · Top 4 · 16-avos)!',
                            )
                          }
                          className="w-full min-h-[38px] px-3 py-1.5 rounded-sm font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 disabled:opacity-45"
                        >
                          {configDraft.tournamentFormat === '64_8x8'
                            ? 'Formato 64 Vagas Ativo'
                            : 'Preparar 64 Vagas (8×8 + 16-avos)'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-t border-zinc-800/80 pt-5">
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Total de Grupos
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={32}
                          value={configDraft.totalGroups}
                          onChange={(e) =>
                            setConfigDraft({
                              ...configDraft,
                              totalGroups: Math.max(1, Number(e.target.value) || 8),
                            })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Total de Vagas
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={256}
                          value={configDraft.totalParticipants}
                          onChange={(e) =>
                            setConfigDraft({
                              ...configDraft,
                              totalParticipants: Math.max(
                                0,
                                Math.min(256, Number(e.target.value) || 0),
                              ),
                            })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Vagas por Grupo
                        </label>
                        <input
                          type="number"
                          min={2}
                          max={16}
                          value={configDraft.slotsPerGroup || 4}
                          onChange={(e) =>
                            setConfigDraft({
                              ...configDraft,
                              slotsPerGroup: Math.max(2, Math.min(16, Number(e.target.value) || 4)),
                            })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Classificam / Grupo
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={8}
                          value={configDraft.qualifiedPerGroup || 2}
                          onChange={(e) =>
                            setConfigDraft({
                              ...configDraft,
                              qualifiedPerGroup: Math.max(
                                1,
                                Math.min(8, Number(e.target.value) || 2),
                              ),
                            })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                        />
                      </div>
                    </div>

                    <div className="space-y-3 border-t border-zinc-800/80 pt-5">
                      <SettingSwitchRow
                        label="Liberar página /chaveamento para o público"
                        description="Permite que todos acompanhem os cruzamentos do mata-mata (Oitavas, Quartas, Semis e Final)."
                        checked={Boolean(configDraft.knockoutUnlocked)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, knockoutUnlocked: checked })
                        }
                      />
                      <SettingSwitchRow
                        label="Listar grupos abertos primeiro na página /grupos e na Home"
                        description="Coloca automaticamente as chaves em votação aberta no topo para acelerar o voto do visitante."
                        checked={Boolean(configDraft.autoSortOpenGroupsFirst)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, autoSortOpenGroupsFirst: checked })
                        }
                      />
                    </div>

                    {onNavigateTab && (
                      <div className="flex flex-wrap gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => onNavigateTab('bracket', 'knockout')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-zinc-700 hover:border-amber-400/60 rounded-sm text-zinc-200 font-medium"
                        >
                          <GitBranch className="w-3.5 h-3.5 text-amber-400" />
                          <span>Ir p/ Chaves & Cruzamentos</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 3. VOTAÇÃO, CRONÔMETRO & POLÍTICAS */}
                {section === 'votacao' && (
                  <div className="space-y-6 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Rótulo Manual do Cronômetro (opcional)
                        </label>
                        <input
                          type="text"
                          value={configDraft.countdownLabel || ''}
                          onChange={(e) =>
                            setConfigDraft({ ...configDraft, countdownLabel: e.target.value })
                          }
                          placeholder="Ex: Oitavas de Final · Encerramento"
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Data/Hora Manual do Cronômetro
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="datetime-local"
                            value={toDatetimeLocalValue(configDraft.countdownEndsAt || '')}
                            onChange={(e) => {
                              const { iso } = parseDatetimeLocalInput(e.target.value);
                              setConfigDraft({ ...configDraft, countdownEndsAt: iso });
                            }}
                            className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                          />
                          {configDraft.countdownEndsAt && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfigDraft({ ...configDraft, countdownEndsAt: '' })
                              }
                              className="px-2.5 py-2.5 border border-zinc-700 hover:border-red-400/60 text-zinc-300 rounded-sm shrink-0"
                            >
                              Limpar
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-zinc-300 font-medium mb-1.5">
                        Mensagem Pública de Destaque para Votação (Home e /grupos · opcional)
                      </label>
                      <input
                        type="text"
                        value={configDraft.publicVoteBannerText || ''}
                        onChange={(e) =>
                          setConfigDraft({ ...configDraft, publicVoteBannerText: e.target.value })
                        }
                        placeholder="Ex: Assista às duas edições antes de votar — Oitavas em votação aberta!"
                        className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                      />
                    </div>

                    <div className="space-y-3 border-t border-zinc-800/80 pt-5">
                      <SettingSwitchRow
                        label="Ativar Painel de Foco de Votação na Home"
                        description="Destaca 1 grupo ou confronto específico das Oitavas/Mata-Mata direto no topo da página inicial."
                        checked={Boolean(configDraft.votingFocusEnabled ?? configDraft.votingFocusMode)}
                        onChange={(checked) =>
                          setConfigDraft({
                            ...configDraft,
                            votingFocusEnabled: checked,
                            votingFocusMode: checked,
                          })
                        }
                      />

                      <SettingSwitchRow
                        label="Ocultar Pré-Inscrição de Ano Novo durante a Votação"
                        description="Mantém a Home limpa focada apenas nos votos e no cronograma atual."
                        checked={Boolean(configDraft.preRegistrationHidden)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, preRegistrationHidden: checked })
                        }
                      />

                      <SettingSwitchRow
                        label="Rotação Automática de Grupos/Confrontos em Foco"
                        description="Alterna automaticamente entre as chaves ou duelos no intervalo configurado abaixo."
                        checked={Boolean(configDraft.votingFocusAutoRotate)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, votingFocusAutoRotate: checked })
                        }
                      />

                      {configDraft.votingFocusAutoRotate && (
                        <div className="p-4 border border-zinc-800 bg-[#0b0b0e] rounded-sm flex flex-wrap items-center justify-between gap-3">
                          <span className="text-zinc-300 font-medium">
                            Intervalo da rotação automática (minutos)
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={180}
                            value={configDraft.votingFocusIntervalMinutes || 10}
                            onChange={(e) =>
                              setConfigDraft({
                                ...configDraft,
                                votingFocusIntervalMinutes: Math.max(
                                  1,
                                  Math.min(180, Number(e.target.value) || 10),
                                ),
                              })
                            }
                            className="w-24 px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular text-right"
                          />
                        </div>
                      )}
                    </div>

                    <div className="space-y-3 border-t border-zinc-800/80 pt-5">
                      <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                        Vitrine de Vídeos na Home (Imparcialidade entre Grupos)
                      </p>

                      <SettingSwitchRow
                        label="Ocultar bloco 'Edits dos Participantes' na Página Inicial"
                        description="Esconde a grade de vídeos na Home para evitar favorecer os editores do Grupo A que apareciam primeiro. As edits continuam visíveis dentro de /grupos, /chaveamento e na página de cada participante."
                        badge={configDraft.hideHomeVideosShowcase !== false ? 'Oculto (Recomendado)' : 'Visível na Home'}
                        checked={configDraft.hideHomeVideosShowcase !== false}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, hideHomeVideosShowcase: checked })
                        }
                      />

                      {configDraft.hideHomeVideosShowcase === false && (
                        <SettingSwitchRow
                          label="Misturar ordem justa entre os grupos (A–H)"
                          description="Intercala os vídeos de todos os grupos (1 de cada grupo por vez) caso você reative a vitrine na Página Inicial, evitando agrupar só o Grupo A no topo."
                          checked={configDraft.shuffleHomeVideosShowcase !== false}
                          onChange={(checked) =>
                            setConfigDraft({ ...configDraft, shuffleHomeVideosShowcase: checked })
                          }
                        />
                      )}
                    </div>

                    <div className="space-y-3 border-t border-zinc-800/80 pt-5">
                      <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                        Troca de Edits por Fase (Oitavas, Quartas, Semis & Final)
                      </p>

                      {(() => {
                        const stageRules = {
                          ...DEFAULT_STAGE_VIDEO_RULES,
                          ...(configDraft.stageVideoRules || {}),
                        };
                        const updateStageRules = (patch: Partial<typeof stageRules>) =>
                          setConfigDraft({
                            ...configDraft,
                            stageVideoRules: { ...stageRules, ...patch },
                          });
                        return (
                          <>
                            <SettingSwitchRow
                              label="Permitir troca de edit por fase do Mata-Mata"
                              description="Ativa vídeos específicos por fase (Oitavas de Final, Quartas, Semis e Grande Final) na exibição do Foco, do Chaveamento e do perfil do competidor."
                              checked={stageRules.allowStageVideoSwaps}
                              onChange={(checked) => updateStageRules({ allowStageVideoSwaps: checked })}
                            />
                            <SettingSwitchRow
                              label="Sinalizar / exigir nova edit nas Oitavas de Final"
                              description="Marca no Painel de Vídeos quem ainda está com a edit da Fase de Grupos e precisa enviar um novo vídeo para as Oitavas."
                              badge={stageRules.requireNewEditInOitavas ? 'Obrigatória p/ Oitavas' : 'Opcional'}
                              checked={stageRules.requireNewEditInOitavas}
                              onChange={(checked) => updateStageRules({ requireNewEditInOitavas: checked })}
                            />
                            <SettingSwitchRow
                              label="Sinalizar / exigir nova edit na Grande Final"
                              description="Destaca os finalistas que ainda precisam cadastrar uma edit exclusiva para a decisão do título."
                              badge={stageRules.requireNewEditInFinal ? 'Obrigatória na Final' : 'Opcional'}
                              checked={stageRules.requireNewEditInFinal}
                              onChange={(checked) => updateStageRules({ requireNewEditInFinal: checked })}
                            />
                            <SettingSwitchRow
                              label="Manter edit das Oitavas até surgir troca na Final"
                              description="Herdar automaticamente a última edit cadastrada (ex: a edit das Oitavas continua valendo nas Quartas e Semis até você trocar na Final)."
                              checked={stageRules.inheritPreviousStageEdit}
                              onChange={(checked) => updateStageRules({ inheritPreviousStageEdit: checked })}
                            />
                          </>
                        );
                      })()}
                    </div>

                    {onNavigateTab && (
                      <div className="flex flex-wrap gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => onNavigateTab('participants', 'videos')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold rounded-sm"
                        >
                          <Film className="w-3.5 h-3.5" />
                          <span>Gerenciar Edits por Fase (Grupos / Oitavas / Final)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigateTab('voting', 'votes')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-zinc-100 hover:bg-white text-zinc-950 font-semibold rounded-sm"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Abrir Explorador Ver Votos ao Vivo</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigateTab('voting', 'oitavas')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-zinc-700 hover:border-amber-400/60 text-zinc-200 rounded-sm font-medium"
                        >
                          <span>Gerenciar Oitavas</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 4. INSCRIÇÕES, PRÉ-INSCRIÇÃO & 64 VAGAS SECRETAS */}
                {section === 'inscricoes' && (
                  <div className="space-y-6 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="settings-reg-mode-v2"
                          className="block text-zinc-300 font-medium mb-1.5"
                        >
                          Modo da Página Pública (/inscricao)
                        </label>
                        <select
                          id="settings-reg-mode-v2"
                          value={resolveRegistrationMode(configDraft)}
                          onChange={(e) => {
                            const mode = e.target.value as RegistrationMode;
                            setConfigDraft({
                              ...configDraft,
                              registrationStatus: mode,
                              registrationOpen: mode === 'open',
                            });
                          }}
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        >
                          <option value="open">Abertas para envio de canais</option>
                          <option value="paused">Temporariamente pausadas</option>
                          <option value="finished">Encerradas nesta edição</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Agendamento de Abertura (/inscricao · opcional)
                        </label>
                        <input
                          type="datetime-local"
                          value={toDatetimeLocalValue(configDraft.registrationOpensAt || '')}
                          onChange={(e) => {
                            const { iso, ms } = parseDatetimeLocalInput(e.target.value);
                            setConfigDraft({
                              ...configDraft,
                              registrationOpensAt: iso,
                              registrationOpensAtMs: ms,
                            });
                          }}
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                        />
                      </div>
                    </div>

                    <div className="border-t border-zinc-800/80 pt-5 space-y-4">
                      <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                        Pré-Inscrição · Edição de Ano Novo
                      </p>
                      <SettingSwitchRow
                        label="Abrir Pré-Inscrição Pública"
                        description="Permite que editores garantam vaga na fila prioritária para a próxima temporada."
                        checked={Boolean(configDraft.preRegistrationOpen)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, preRegistrationOpen: checked })
                        }
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-zinc-300 font-medium mb-1.5">
                            Título da Pré-Inscrição
                          </label>
                          <input
                            type="text"
                            value={configDraft.preRegistrationTitle || ''}
                            onChange={(e) =>
                              setConfigDraft({
                                ...configDraft,
                                preRegistrationTitle: e.target.value,
                              })
                            }
                            className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-zinc-300 font-medium mb-1.5">
                            Limite de Vagas na Fila
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={256}
                            value={configDraft.preRegistrationLimit || 32}
                            onChange={(e) =>
                              setConfigDraft({
                                ...configDraft,
                                preRegistrationLimit: Math.max(
                                  1,
                                  Math.min(256, Number(e.target.value) || 32),
                                ),
                              })
                            }
                            className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Descrição da Pré-Inscrição
                        </label>
                        <textarea
                          rows={2}
                          value={configDraft.preRegistrationDescription || ''}
                          onChange={(e) =>
                            setConfigDraft({
                              ...configDraft,
                              preRegistrationDescription: e.target.value,
                            })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                    </div>

                    <div className="border-t border-zinc-800/80 pt-5 space-y-4">
                      <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                        Inscrição Geral Secreta · 64 Vagas (Ano Novo)
                      </p>
                      <SettingSwitchRow
                        label="Habilitar Link Secreto de 64 Vagas"
                        description="Aceita inscrições exclusivamente através da URL com convite privado (?convite=...)."
                        checked={Boolean(configDraft.secretNewYearRegEnabled)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, secretNewYearRegEnabled: checked })
                        }
                        badge="64 VAGAS"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-zinc-300 font-medium mb-1.5">
                            Título do Convite Secreto
                          </label>
                          <input
                            type="text"
                            value={configDraft.secretNewYearRegTitle || ''}
                            onChange={(e) =>
                              setConfigDraft({
                                ...configDraft,
                                secretNewYearRegTitle: e.target.value,
                              })
                            }
                            className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-zinc-300 font-medium mb-1.5">
                            Limite de Vagas do Convite
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={256}
                            value={configDraft.secretNewYearRegLimit || 64}
                            onChange={(e) =>
                              setConfigDraft({
                                ...configDraft,
                                secretNewYearRegLimit: Math.max(
                                  1,
                                  Math.min(256, Number(e.target.value) || 64),
                                ),
                              })
                            }
                            className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                          />
                        </div>
                      </div>
                      {onNavigateTab && (
                        <button
                          type="button"
                          onClick={() => onNavigateTab('participants', 'registrations')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-amber-400/50 bg-amber-400/10 hover:bg-amber-400/20 text-amber-200 rounded-sm font-semibold"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Gerenciar Token e Lista Secreta (64 Vagas)</span>
                        </button>
                      )}
                    </div>

                    {/* Spoilero Seguros & Viagem (Ano Novo) */}
                    {(() => {
                      const teaser = configDraft.newYearTeaser || DEFAULT_NEW_YEAR_TEASER;
                      const updateTeaser = (patch: Partial<typeof teaser>) =>
                        setConfigDraft({
                          ...configDraft,
                          newYearTeaser: {
                            ...DEFAULT_NEW_YEAR_TEASER,
                            ...teaser,
                            ...patch,
                          },
                        });
                      return (
                        <div className="border-t border-zinc-800/80 pt-5 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                              Spoilers Misteriosos &amp; Modo Viagem (Ano Novo)
                            </p>
                            <span className="px-2 py-0.5 text-[10px] font-mono-tabular border border-emerald-700/60 bg-emerald-950/30 text-emerald-300 rounded-sm">
                              Sigilo 64 vagas blindado
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 leading-relaxed">
                            Gera expectativa na Página Inicial para a próxima temporada enquanto você viaja, sem jamais revelar a estrutura de 64 vagas, 8 grupos de 8 ou 16-avos de final.
                          </p>

                          <SettingSwitchRow
                            label="Exibir Banner de Spoiler Misterioso na Home"
                            description="Fica visível automaticamente enquanto o campeonato estiver no formato clássico e some sozinho quando o 64 vagas entrar no ar."
                            checked={Boolean(teaser.enabled && teaser.level !== 'off')}
                            onChange={(checked) =>
                              updateTeaser({
                                enabled: checked,
                                level: checked ? (teaser.level === 'off' ? 'enigma' : teaser.level) : 'off',
                              })
                            }
                            badge={teaser.enabled ? teaser.level.toUpperCase() : 'OCULTO'}
                          />

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-zinc-300 font-medium mb-1.5">
                                Nível do Mistério
                              </label>
                              <select
                                value={teaser.level}
                                onChange={(e) => {
                                  const nextLevel = e.target.value as 'off' | 'subtle' | 'enigma';
                                  updateTeaser({
                                    level: nextLevel,
                                    enabled: nextLevel !== 'off',
                                  });
                                }}
                                className="w-full px-3 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                              >
                                <option value="off">Desligado</option>
                                <option value="subtle">Sutil (apenas aviso elegante)</option>
                                <option value="enigma">Enigma + Pista Decodificável</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-zinc-300 font-medium mb-1.5">
                                Selo / Etiqueta Pública
                              </label>
                              <input
                                type="text"
                                maxLength={48}
                                value={teaser.badge}
                                onChange={(e) => updateTeaser({ badge: e.target.value })}
                                placeholder="Sinal Criptografado · Próxima Temporada"
                                className="w-full px-3 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-zinc-300 font-medium mb-1.5">
                                Data Alvo (opcional)
                              </label>
                              <input
                                type="datetime-local"
                                value={toDatetimeLocalValue(teaser.targetDateIso || '')}
                                onChange={(e) => {
                                  const { iso } = parseDatetimeLocalInput(e.target.value);
                                  updateTeaser({ targetDateIso: iso });
                                }}
                                className="w-full px-3 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-zinc-300 font-medium mb-1.5">
                                Título do Spoiler (sem números reveladores)
                              </label>
                              <input
                                type="text"
                                maxLength={100}
                                value={teaser.title}
                                onChange={(e) => updateTeaser({ title: e.target.value })}
                                className="w-full px-3 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-zinc-300 font-medium mb-1.5">
                                Código / Pista Enigma (ao decodificar)
                              </label>
                              <input
                                type="text"
                                maxLength={96}
                                value={teaser.clueCode}
                                onChange={(e) => updateTeaser({ clueCode: e.target.value })}
                                className="w-full px-3 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-amber-300 font-mono-tabular"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-zinc-300 font-medium mb-1.5">
                              Texto Misterioso Público
                            </label>
                            <textarea
                              rows={2}
                              maxLength={260}
                              value={teaser.message}
                              onChange={(e) => updateTeaser({ message: e.target.value })}
                              className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                            />
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* 5. COMUNIDADE, CHAT AO VIVO & MODO MANUTENÇÃO */}
                {section === 'comunidade' && (
                  <div className="space-y-6 text-xs">
                    <div className="space-y-3">
                      <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                        Controles do Chat ao Vivo
                      </p>
                      <SettingSwitchRow
                        label="Exibir Chat ao Vivo no site público"
                        description="Desligue para ocultar completamente o bloco de Chat ao Vivo na Home."
                        checked={configDraft.liveChatEnabled !== false}
                        onChange={(checked) =>
                          setConfigDraft({
                            ...configDraft,
                            liveChatEnabled: checked,
                            liveChatOpen: checked ? configDraft.liveChatOpen !== false : false,
                          })
                        }
                      />
                      <SettingSwitchRow
                        label="Permitir envio de novas mensagens"
                        description="Quando desativado, visitantes ainda leem o chat mas não podem enviar mensagens."
                        checked={configDraft.liveChatOpen !== false && !configDraft.liveChatLocked}
                        onChange={(checked) =>
                          setConfigDraft({
                            ...configDraft,
                            liveChatOpen: checked,
                            liveChatLocked: !checked,
                          })
                        }
                      />
                      <div className="p-4 rounded-sm border border-zinc-800/90 bg-[#0b0b0e] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-white">
                              Modo Lento (Intervalo entre mensagens)
                            </p>
                            <p className="text-[11px] text-zinc-400">
                              Evita flood durante votações intensas. Cargos especiais podem ignorar.
                            </p>
                          </div>
                          <span className="font-mono-tabular text-amber-400 font-bold">
                            {(configDraft.liveChatSlowModeSeconds ?? 10) === 0
                              ? 'Desligado'
                              : `${configDraft.liveChatSlowModeSeconds ?? 10}s`}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {[0, 3, 5, 10, 30, 60].map((sec) => {
                            const active = (configDraft.liveChatSlowModeSeconds ?? 10) === sec;
                            return (
                              <button
                                key={sec}
                                type="button"
                                onClick={() =>
                                  setConfigDraft({ ...configDraft, liveChatSlowModeSeconds: sec })
                                }
                                className={`px-3 py-1.5 rounded-sm border font-mono-tabular font-semibold ${
                                  active
                                    ? 'bg-zinc-100 border-zinc-100 text-zinc-950'
                                    : 'border-zinc-700 bg-[#121216] text-zinc-300 hover:border-amber-400/50'
                                }`}
                              >
                                {sec === 0 ? 'Off' : `${sec}s`}
                              </button>
                            );
                          })}
                          <input
                            type="number"
                            min={0}
                            max={300}
                            value={configDraft.liveChatSlowModeSeconds ?? 10}
                            onChange={(e) =>
                              setConfigDraft({
                                ...configDraft,
                                liveChatSlowModeSeconds: Math.max(
                                  0,
                                  Math.min(300, Number(e.target.value) || 0),
                                ),
                              })
                            }
                            aria-label="Segundos personalizados do modo lento"
                            className="w-20 px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-zinc-800/80 pt-5 space-y-3">
                      <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                        Vitrines & Aviso Técnico Global
                      </p>
                      <SettingSwitchRow
                        label="Exibir Faixa de Criadores Parceiros no Site"
                        description="Mostra o bloco discreto de criadores parceiros no rodapé das páginas públicas."
                        checked={configDraft.showPartnersCorner !== false}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, showPartnersCorner: checked })
                        }
                      />
                      <SettingSwitchRow
                        label="Exibir Faixa de Atualização / Manutenção no Topo"
                        description="Mostra um comunicado destacado no topo de todas as páginas públicas (o Admin segue funcionando)."
                        checked={Boolean(configDraft.maintenanceMode)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, maintenanceMode: checked })
                        }
                      />
                      {configDraft.maintenanceMode && (
                        <div>
                          <label className="block text-zinc-300 font-medium mb-1.5">
                            Texto da Faixa de Atualização / Manutenção
                          </label>
                          <input
                            type="text"
                            value={configDraft.maintenanceMessage || ''}
                            onChange={(e) =>
                              setConfigDraft({ ...configDraft, maintenanceMessage: e.target.value })
                            }
                            placeholder="Ex: Estamos preparando as chaves das Oitavas — abertura hoje às 20h!"
                            className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                          />
                        </div>
                      )}
                    </div>

                    {onNavigateTab && (
                      <div className="flex flex-wrap gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => onNavigateTab('community', 'roles')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-zinc-100 hover:bg-white text-zinc-950 font-semibold rounded-sm"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>Estúdio de Cargos</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigateTab('community', 'announcements')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-zinc-700 hover:border-amber-400/60 text-zinc-200 rounded-sm font-medium"
                        >
                          <span>Gerenciar Anúncios</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 6. CRONOGRAMA & ETAPAS NA HOME */}
                {section === 'timeline' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                      <p className="text-xs text-zinc-400">
                        Reordene, edite status e ajuste datas das fases exibidas na Home.
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          setConfigDraft({
                            ...configDraft,
                            stageHistory: [
                              ...safeStageHistory,
                              {
                                id: `stage_${Date.now()}`,
                                name: `Etapa ${safeStageHistory.length + 1}`,
                                dateLabel: 'A definir',
                                status: 'upcoming',
                                summary: 'Descrição da etapa.',
                              },
                            ],
                          })
                        }
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Adicionar Etapa</span>
                      </button>
                    </div>

                    <div className="space-y-3">
                      {safeStageHistory.map((st, idx) => (
                        <div
                          key={st.id}
                          className="border border-zinc-800 bg-[#121216] p-4 rounded-sm space-y-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
                            <span className="font-mono-tabular text-[11px] font-bold text-amber-400">
                              ETAPA {String(idx + 1).padStart(2, '0')} · {st.name || 'Sem nome'}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveStage(idx, -1)}
                                title="Mover acima"
                                className="p-1.5 border border-zinc-700 hover:border-zinc-500 text-zinc-300 rounded-sm disabled:opacity-30"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === safeStageHistory.length - 1}
                                onClick={() => moveStage(idx, 1)}
                                title="Mover abaixo"
                                className="p-1.5 border border-zinc-700 hover:border-zinc-500 text-zinc-300 rounded-sm disabled:opacity-30"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = [...safeStageHistory];
                                  next.splice(idx + 1, 0, {
                                    ...st,
                                    id: `stage_${Date.now()}_${idx}`,
                                    name: `${st.name} (cópia)`,
                                  });
                                  setConfigDraft({ ...configDraft, stageHistory: next });
                                }}
                                title="Duplicar etapa"
                                className="p-1.5 border border-zinc-700 hover:border-zinc-500 text-zinc-300 rounded-sm"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfigDraft({
                                    ...configDraft,
                                    stageHistory: safeStageHistory.filter((_, i) => i !== idx),
                                  })
                                }
                                title="Remover etapa"
                                className="p-1.5 border border-zinc-700 hover:border-red-500/60 text-zinc-400 hover:text-red-400 rounded-sm"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                            <div className="md:col-span-5">
                              <label className="block text-zinc-400 mb-1">Nome da etapa</label>
                              <input
                                type="text"
                                value={st.name}
                                onChange={(e) => {
                                  const next = [...safeStageHistory];
                                  next[idx] = { ...st, name: e.target.value };
                                  setConfigDraft({ ...configDraft, stageHistory: next });
                                }}
                                className="w-full px-3 py-2 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                              />
                            </div>
                            <div className="md:col-span-4">
                              <label className="block text-zinc-400 mb-1">Período / Rótulo</label>
                              <input
                                type="text"
                                value={st.dateLabel}
                                onChange={(e) => {
                                  const next = [...safeStageHistory];
                                  next[idx] = { ...st, dateLabel: e.target.value };
                                  setConfigDraft({ ...configDraft, stageHistory: next });
                                }}
                                className="w-full px-3 py-2 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                              />
                            </div>
                            <div className="md:col-span-3">
                              <label className="block text-zinc-400 mb-1">Status</label>
                              <select
                                value={st.status}
                                onChange={(e) => {
                                  const next = [...safeStageHistory];
                                  next[idx] = {
                                    ...st,
                                    status: e.target.value as 'upcoming' | 'active' | 'completed',
                                  };
                                  setConfigDraft({ ...configDraft, stageHistory: next });
                                }}
                                className="w-full px-3 py-2 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                              >
                                <option value="upcoming">Em breve</option>
                                <option value="active">Ativa</option>
                                <option value="completed">Concluída</option>
                              </select>
                            </div>
                            <div className="md:col-span-12">
                              <label className="block text-zinc-400 mb-1">Resumo exibido</label>
                              <input
                                type="text"
                                value={st.summary}
                                onChange={(e) => {
                                  const next = [...safeStageHistory];
                                  next[idx] = { ...st, summary: e.target.value };
                                  setConfigDraft({ ...configDraft, stageHistory: next });
                                }}
                                className="w-full px-3 py-2 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 7. REGULAMENTO OFICIAL (NAVEGAÇÃO POR CAPÍTULO 01-08) */}
                {section === 'regulamento' && (
                  <div className="space-y-5 text-xs">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {REGULATION_CHAPTERS.map((ch) => {
                        const active = activeRegChapter === ch.key;
                        return (
                          <button
                            key={ch.key}
                            type="button"
                            onClick={() => setActiveRegChapter(ch.key)}
                            className={`p-2.5 rounded-sm border text-left transition-colors ${
                              active
                                ? 'bg-amber-400 border-amber-400 text-zinc-950 font-semibold'
                                : 'border-zinc-800 bg-[#0b0b0e] text-zinc-300 hover:border-amber-400/50'
                            }`}
                          >
                            <span
                              className={`block font-mono-tabular text-[10px] ${
                                active ? 'text-zinc-950/80' : 'text-amber-400'
                              }`}
                            >
                              CAP. {ch.num}
                            </span>
                            <span className="block truncate">{ch.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="border border-zinc-800 bg-[#121216] rounded-sm p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-mono-tabular text-[11px] text-amber-400">
                            Capítulo {currentRegMeta.num} · {currentRegMeta.label}
                          </p>
                          <p className="text-[11px] text-zinc-400">{currentRegMeta.hint}</p>
                        </div>
                        <span className="font-mono-tabular text-[11px] text-zinc-500">
                          {safeRegulation[currentRegMeta.key].length} caracteres
                        </span>
                      </div>

                      <textarea
                        rows={8}
                        value={safeRegulation[currentRegMeta.key]}
                        onChange={(e) =>
                          setConfigDraft({
                            ...configDraft,
                            regulation: {
                              ...safeRegulation,
                              [currentRegMeta.key]: e.target.value,
                            },
                          })
                        }
                        className="w-full px-3.5 py-3 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-zinc-100 leading-relaxed"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Sticky Publish Bar */}
              <div className="sticky bottom-[66px] md:bottom-4 z-30 px-4 py-3 border border-zinc-700/80 bg-[#09090b]/95 backdrop-blur-xl rounded-sm shadow-[0_-12px_30px_rgba(0,0,0,0.35)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs text-zinc-300">
                  Alterações ficam sincronizadas via auto-save e podem ser publicadas imediatamente.
                </span>
                <button
                  type="submit"
                  disabled={Boolean(busyAction)}
                  className="min-h-[42px] px-6 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors disabled:opacity-45 whitespace-nowrap"
                >
                  {busyAction === 'save-config'
                    ? 'Publicando...'
                    : 'Salvar e Publicar Configurações'}
                </button>
              </div>
            </form>
          )}

          {section === 'votacao' && (
            <AdminStageCueControl
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              busyAction={busyAction}
              runAction={runAction}
              compact
            />
          )}
        </div>
      </div>
    </div>
  );
}
