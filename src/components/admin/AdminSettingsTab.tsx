import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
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
  LayoutGrid,
  Layers,
  MessageSquare,
  Plus,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Users,
  Vote,
  Wrench,
  X,
  Youtube,
  type LucideIcon,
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
  Group,
  Matchup,
  Participant,
  PreRegistrationRecord,
  RegistrationMode,
  RegistrationRecord,
} from '../../types/championship';
import { resolveRegistrationMode } from '../../utils/votingRules';
import { Admin64SlotPrepCard } from './Admin64SlotPrepCard';
import { AdminPartnersTab } from './AdminAnnouncementsPartnersTabs';
import { AdminAuditTab } from './AdminAuditTab';
import { AdminEasterEggsGuide } from './AdminEasterEggsGuide';
import { AdminHolidayGreetingsCard } from './AdminHolidayGreetingsCard';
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
  groups?: Group[];
  participants?: Participant[];
  matchups?: Matchup[];
  registrations?: RegistrationRecord[];
  preRegistrations?: PreRegistrationRecord[];
  isPreviewDemo: boolean;
  busyAction: string | null;
  runAction: AdminActionRunner;
  onSyncAllAvatars: (scope?: 'all' | 'partners') => Promise<void>;
  requestedSubSection?: string | null;
  onNavigateTab?: AdminNavigateFn;
}

type SettingsGroupId = 'torneio' | 'site' | 'sistema';
type SettingsView = 'mapa' | AdminSettingsSection;

interface SettingCategoryDef {
  id: AdminSettingsSection;
  group: SettingsGroupId;
  label: string;
  shortDesc: string;
  icon: LucideIcon;
  keywords: string;
}

interface SettingIndexItem {
  id: string;
  title: string;
  hint: string;
  section: AdminSettingsSection;
  keywords: string;
}

const SETTING_GROUPS: Array<{ id: SettingsGroupId; label: string; description: string }> = [
  {
    id: 'torneio',
    label: 'Torneio ao vivo',
    description: 'Votação, formato 32/64 e inscrições',
  },
  {
    id: 'site',
    label: 'Site e conteúdo',
    description: 'Nome, cronograma, parceiros e regras',
  },
  {
    id: 'sistema',
    label: 'Chat e sistema',
    description: 'Chat, manutenção, admins e backup',
  },
];

const SETTING_CATEGORIES: SettingCategoryDef[] = [
  {
    id: 'votacao',
    group: 'torneio',
    label: 'Votação e edits',
    shortDesc: 'Cronômetro, destaque, vitrine justa e troca nas Oitavas/Final',
    icon: Vote,
    keywords:
      'votacao cronometro timer foco destaque rotacao banner aviso ocultar videos grupo a vitrine troca edit oitavas final quartas semis telas ao vivo',
  },
  {
    id: 'estrutura',
    group: 'torneio',
    label: 'Formato, preparo e chaves',
    shortDesc: '32 ou 64 vagas, pré-aquecimento seguro e liberar mata-mata',
    icon: Layers,
    keywords:
      'formato 32 64 vagas preparo seguro pre-aquecer grupos 8x4 8x8 16-avos chaveamento ordenacao mata-mata',
  },
  {
    id: 'inscricoes',
    group: 'torneio',
    label: 'Inscrições e ano novo',
    shortDesc: 'Página pública, pré-inscrição, convite 64 vagas e spoilers',
    icon: KeyRound,
    keywords:
      'inscricao pre inscricao esconder ocultar ano novo secreto 64 vagas convite spoiler misterio viagem limite data',
  },
  {
    id: 'identidade',
    group: 'site',
    label: 'Identidade do site',
    shortDesc: 'Nome, edição, selo na Home, descrição e rodapé',
    icon: FileText,
    keywords: 'titulo nome organizador edicao status hero slogan tagline rodape footer descricao',
  },
  {
    id: 'timeline',
    group: 'site',
    label: 'Cronograma na Home',
    shortDesc: 'Etapas, datas, status e ordem exibida ao público',
    icon: Clock,
    keywords: 'etapas fases linha do tempo cronograma home datas ordem',
  },
  {
    id: 'parceiros',
    group: 'site',
    label: 'Parceiros e canais',
    shortDesc: 'Organizador @JPEdits00, YouTubers e fotos de perfil',
    icon: Youtube,
    keywords: 'parceiros youtubers fotos avatar organizador jpedits canal youtube',
  },
  {
    id: 'regulamento',
    group: 'site',
    label: 'Regulamento (01–08)',
    shortDesc: 'Regras gerais, critérios, desempate e conduta',
    icon: BookOpen,
    keywords: 'regulamento regras criterios desempate desclassificacao capitulos',
  },
  {
    id: 'comunidade',
    group: 'sistema',
    label: 'Chat, avisos & Natal/Ano Novo',
    shortDesc: 'Banners programados de Natal/Ano Novo, chat ao vivo e manutenção',
    icon: MessageSquare,
    keywords:
      'natal feliz natal ano novo boas festas datas festivo banner chat lento slow mode bloqueio travar parceiros mostrar esconder manutencao aviso topo',
  },
  {
    id: 'sistema',
    group: 'sistema',
    label: 'Admins, segredos e backup',
    shortDesc: 'Equipe, guia de easter eggs, auditoria e exportar JSON',
    icon: Shield,
    keywords:
      'admin super_admin email permissoes auditoria logs backup json exportar easter eggs segredos temas beat-sync',
  },
];

// Direct index so searching or browsing the map leads straight to the right place
const SETTING_INDEX: SettingIndexItem[] = [
  {
    id: 'timer',
    title: 'Cronômetro oficial',
    hint: 'Definir título e data final da contagem regressiva',
    section: 'votacao',
    keywords: 'cronometro timer contagem regressiva data hora oitavas final',
  },
  {
    id: 'stage-edit',
    title: 'Trocar edits nas Oitavas e Final',
    hint: 'Permitir ou exigir vídeo novo por fase',
    section: 'votacao',
    keywords: 'edit video oitavas final quartas semis trocar manter',
  },
  {
    id: 'hide-home-videos',
    title: 'Esconder vídeos da Home (evitar favorecer Grupo A)',
    hint: 'Oculta a vitrine na página inicial ou embaralha grupos',
    section: 'votacao',
    keywords: 'esconder ocultar videos grupo a vitrine justa embaralhar home',
  },
  {
    id: 'vote-focus',
    title: 'Destaque de votação e rotação automática',
    hint: 'Mostrar 1 grupo ou confronto em foco na Home',
    section: 'votacao',
    keywords: 'foco destaque rotacao automatica intervalo minutos home',
  },
  {
    id: 'stage-cue',
    title: 'Telas ao vivo e contagem programada',
    hint: 'Disparar ou agendar telas de início e fim de fase',
    section: 'votacao',
    keywords: 'tela animacao ao vivo agendar programar contagem oitavas quartas',
  },
  {
    id: 'hide-prereg',
    title: 'Esconder pré-inscrição de ano novo',
    hint: 'Remove da Home mantendo todos os inscritos salvos',
    section: 'inscricoes',
    keywords: 'esconder ocultar pre inscricao ano novo sumir base dados',
  },
  {
    id: 'reg-mode',
    title: 'Abrir, pausar ou encerrar /inscricao',
    hint: 'Controle da página pública e agendamento',
    section: 'inscricoes',
    keywords: 'abrir fechar pausar encerrar inscricao publica data',
  },
  {
    id: 'secret-64',
    title: 'Link secreto de 64 vagas e spoilers',
    hint: 'Convite privado e banner misterioso de ano novo',
    section: 'inscricoes',
    keywords: 'secreto 64 vagas convite spoiler misterio viagem ano novo',
  },
  {
    id: 'format-32-64',
    title: 'Alternar entre 32 e 64 vagas',
    hint: 'Trocar grupos, vagas por chave e liberar /chaveamento',
    section: 'estrutura',
    keywords: '32 64 vagas formato 8x4 8x8 16-avos chaveamento liberar mata-mata',
  },
  {
    id: 'site-title',
    title: 'Nome do campeonato, edição e status',
    hint: 'Textos do topo, subtítulo da Home e nota no rodapé',
    section: 'identidade',
    keywords: 'nome titulo edicao organizador status hero subtitulo rodape footer',
  },
  {
    id: 'timeline-edit',
    title: 'Etapas e datas da linha do tempo',
    hint: 'Adicionar, editar ou reordenar fases na Home',
    section: 'timeline',
    keywords: 'cronograma etapas fases datas ordem home',
  },
  {
    id: 'partners-edit',
    title: 'Adicionar YouTubers parceiros e fotos',
    hint: 'Editar canais parceiros e destaque do organizador',
    section: 'parceiros',
    keywords: 'parceiros youtubers fotos avatar canal organizador jpedits',
  },
  {
    id: 'rules-edit',
    title: 'Textos do regulamento oficial',
    hint: 'Editar capítulos 01 a 08 com regras e desempate',
    section: 'regulamento',
    keywords: 'regulamento regras criterios desempate capitulos',
  },
  {
    id: 'chat-settings',
    title: 'Ligar/travar chat e modo lento',
    hint: 'Esconder chat, pausar envios e definir intervalo',
    section: 'comunidade',
    keywords: 'chat esconder travar bloquear modo lento slow mode segundos',
  },
  {
    id: 'maintenance',
    title: 'Faixa de manutenção e exibir parceiros',
    hint: 'Aviso global no topo e visibilidade dos parceiros',
    section: 'comunidade',
    keywords: 'manutencao aviso topo faixa parceiros mostrar esconder',
  },
  {
    id: 'seasonal-greetings',
    title: 'Mensagens de Feliz Natal e Feliz Ano Novo por data',
    hint: 'Agendar banners especiais automáticos com data e fogos',
    section: 'comunidade',
    keywords: 'natal feliz natal ano novo boas festas datas banner programado fogos',
  },
  {
    id: 'admins-backup',
    title: 'Administradores, easter eggs e backup JSON',
    hint: 'Permissões Google, guia de segredos e auditoria',
    section: 'sistema',
    keywords: 'admin email permissao easter egg segredo beat-sync json backup auditoria',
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
  stateHint,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  stateHint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full py-4 px-1 text-left transition-colors flex items-center justify-between gap-4 hover:bg-white/[0.02] rounded-sm"
    >
      <div className="space-y-0.5 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-xs sm:text-[13px] font-semibold text-white">{label}</span>
          {stateHint && (
            <span className="text-[11px] text-amber-400 font-medium">{stateHint}</span>
          )}
        </div>
        <p className="text-xs text-zinc-400 leading-relaxed max-w-2xl">{description}</p>
      </div>
      <span className="flex items-center gap-2 shrink-0">
        <span className="hidden sm:inline text-[11px] font-mono-tabular text-zinc-400">
          {checked ? 'Ligado' : 'Desligado'}
        </span>
        <span
          aria-hidden="true"
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
            checked ? 'bg-amber-400 border-amber-400' : 'bg-zinc-900 border-zinc-700'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 rounded-full transition-transform ${
              checked ? 'translate-x-5 bg-zinc-950' : 'translate-x-1 bg-zinc-400'
            }`}
          />
        </span>
      </span>
    </button>
  );
}

function SectionHeading({
  title,
  description,
  right,
}: {
  title: string;
  description?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 pb-3 border-b border-zinc-800/80">
      <div className="space-y-0.5">
        <h4 className="font-display text-sm sm:text-base font-bold text-white">{title}</h4>
        {description && <p className="text-xs text-zinc-400">{description}</p>}
      </div>
      {right}
    </div>
  );
}

function getCategoryById(id: AdminSettingsSection): SettingCategoryDef {
  return SETTING_CATEGORIES.find((c) => c.id === id) || SETTING_CATEGORIES[0];
}

export function AdminSettingsTab({
  authSession,
  actorRole,
  configDraft,
  setConfigDraft,
  admins,
  auditLogs = [],
  systemStatus,
  groups = [],
  participants = [],
  matchups = [],
  registrations = [],
  preRegistrations = [],
  isPreviewDemo,
  busyAction,
  runAction,
  onSyncAllAvatars,
  requestedSubSection,
  onNavigateTab,
}: AdminSettingsTabProps) {
  const [view, setView] = useState<SettingsView>(() => {
    const initial = normalizeSettingsSubSection(requestedSubSection || undefined);
    return initial || 'mapa';
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [activeRegChapter, setActiveRegChapter] =
    useState<keyof ChampionshipConfig['regulation']>('generalRules');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<'admin' | 'super_admin'>('admin');
  const [jsonExportedMsg, setJsonExportedMsg] = useState(false);

  useEffect(() => {
    const normalized = normalizeSettingsSubSection(requestedSubSection || undefined);
    if (normalized) {
      setView(normalized);
    }
  }, [requestedSubSection]);

  const canManageAdmins = authSession.isBootstrappedAdmin || actorRole === 'super_admin';
  const safeStageHistory = Array.isArray(configDraft.stageHistory) ? configDraft.stageHistory : [];
  const safeRegulation = {
    ...DEFAULT_CHAMPIONSHIP_CONFIG.regulation,
    ...(configDraft.regulation || {}),
  };

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SETTING_INDEX.filter((item) => {
      const cat = getCategoryById(item.section);
      return (
        item.title.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        cat.label.toLowerCase().includes(q)
      );
    });
  }, [searchQuery]);

  const jumpToSection = (sectionId: AdminSettingsSection) => {
    setView(sectionId);
    setSearchQuery('');
  };

  const activeCategoryMeta = view === 'mapa' ? null : getCategoryById(view);
  const activeGroupMeta = activeCategoryMeta
    ? SETTING_GROUPS.find((g) => g.id === activeCategoryMeta.group)
    : null;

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
      'Configurações salvas e publicadas no site.',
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

  const isStandaloneTab = view === 'mapa' || view === 'parceiros' || view === 'sistema';
  const currentRegMeta =
    REGULATION_CHAPTERS.find((c) => c.key === activeRegChapter) || REGULATION_CHAPTERS[0];

  return (
    <div className="space-y-6">
      {/* Calm Header + Instant Setting Search */}
      <header className="border-b border-zinc-800 pb-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <button
              type="button"
              onClick={() => setView('mapa')}
              className={`hover:text-white transition-colors ${
                view === 'mapa' ? 'text-amber-400 font-semibold' : ''
              }`}
            >
              Configurações
            </button>
            {activeGroupMeta && activeCategoryMeta && (
              <>
                <span aria-hidden="true">/</span>
                <span>{activeGroupMeta.label}</span>
                <span aria-hidden="true">/</span>
                <span className="text-amber-400 font-semibold">{activeCategoryMeta.label}</span>
              </>
            )}
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            {activeCategoryMeta ? activeCategoryMeta.label : 'Onde fica cada configuração'}
          </h2>
          <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl">
            {activeCategoryMeta
              ? activeCategoryMeta.shortDesc
              : 'Busque pelo nome do que você quer mudar ou clique direto na área abaixo.'}
          </p>
        </div>

        {/* Search Input with Direct Jump Dropdown */}
        <div className="relative w-full lg:w-[320px] shrink-0">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Ex: cronômetro, chat, oitavas, parceiros..."
            aria-label="Buscar configuração específica"
            className="w-full min-h-[42px] pl-9 pr-9 py-2 text-xs sm:text-sm bg-[#0b0b0e] border border-zinc-700 focus:border-amber-400 rounded-md text-white outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpar busca"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {searchQuery.trim().length > 0 && (
            <div className="absolute right-0 left-0 top-[calc(100%+6px)] z-40 rounded-md border border-zinc-700 bg-[#0d0d11] shadow-2xl overflow-hidden max-h-[340px] overflow-y-auto">
              {searchResults.length === 0 ? (
                <p className="p-4 text-xs text-zinc-400 text-center">
                  Nada encontrado para &ldquo;{searchQuery}&rdquo;. Tente &ldquo;chat&rdquo;,
                  &ldquo;timer&rdquo;, &ldquo;vídeo&rdquo; ou &ldquo;parceiros&rdquo;.
                </p>
              ) : (
                <div className="divide-y divide-zinc-800/80">
                  {searchResults.map((item) => {
                    const cat = getCategoryById(item.section);
                    const Icon = cat.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => jumpToSection(item.section)}
                        className="w-full px-3.5 py-3 text-left hover:bg-zinc-900 transition-colors flex items-start justify-between gap-3"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white">{item.title}</p>
                            <p className="text-[11px] text-zinc-400 truncate">{item.hint}</p>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono-tabular text-amber-300 shrink-0 mt-0.5">
                          {cat.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Mobile Quick Bar (only on small screens so user never scrolls past a tall sidebar) */}
      <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          onClick={() => setView('mapa')}
          className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
            view === 'mapa'
              ? 'bg-amber-400 border-amber-400 text-zinc-950'
              : 'border-zinc-800 bg-[#0b0b0e] text-zinc-300'
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          <span>Mapa</span>
        </button>
        {SETTING_CATEGORIES.map((cat) => {
          const Icon = cat.icon;
          const active = view === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setView(cat.id)}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
                active
                  ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                  : 'border-zinc-800 bg-[#0b0b0e] text-zinc-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Desktop Grouped Sidebar */}
        <aside className="hidden lg:block lg:col-span-3 space-y-6 lg:sticky lg:top-20">
          <button
            type="button"
            onClick={() => setView('mapa')}
            className={`w-full px-3 py-2.5 rounded-md text-left text-xs font-semibold flex items-center gap-2.5 transition-colors border ${
              view === 'mapa'
                ? 'bg-amber-400/15 border-amber-400/50 text-amber-300'
                : 'border-zinc-800/80 bg-[#0b0b0e] text-zinc-300 hover:border-zinc-600 hover:text-white'
            }`}
          >
            <LayoutGrid className="w-4 h-4 shrink-0" />
            <span>Mapa rápido (início)</span>
          </button>

          {SETTING_GROUPS.map((group) => {
            const items = SETTING_CATEGORIES.filter((c) => c.group === group.id);
            return (
              <div key={group.id} className="space-y-1.5">
                <p className="px-2 text-[11px] font-semibold text-zinc-500">{group.label}</p>
                <div className="space-y-0.5">
                  {items.map((cat) => {
                    const Icon = cat.icon;
                    const active = view === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setView(cat.id)}
                        className={`w-full px-2.5 py-2 rounded-md text-left transition-colors flex items-center gap-2.5 text-xs ${
                          active
                            ? 'bg-zinc-100 text-zinc-950 font-semibold'
                            : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                        }`}
                      >
                        <Icon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            active ? 'text-zinc-950' : 'text-zinc-500'
                          }`}
                        />
                        <span className="truncate">{cat.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </aside>

        {/* Workspace Area */}
        <div className="lg:col-span-9 min-w-0 space-y-6">
          {/* 0. VISUAL DIRECTORY MAP (default landing view!) */}
          {view === 'mapa' && (
            <div className="space-y-8">
              {/* Quick shortcuts to the most-used actions */}
              <div className="space-y-3">
                <h3 className="font-display text-sm font-bold text-zinc-200">
                  Mais usados (atalhos diretos)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {[
                    {
                      title: 'Cronômetro oficial',
                      meta: 'Votação e edits',
                      section: 'votacao' as AdminSettingsSection,
                      icon: Clock,
                    },
                    {
                      title: 'Trocar edits (Oitavas / Final)',
                      meta: 'Votação e edits',
                      section: 'votacao' as AdminSettingsSection,
                      icon: Film,
                    },
                    {
                      title: 'Esconder pré-inscrição',
                      meta: 'Inscrições e ano novo',
                      section: 'inscricoes' as AdminSettingsSection,
                      icon: KeyRound,
                    },
                    {
                      title: 'Esconder vídeos do Grupo A',
                      meta: 'Votação e edits',
                      section: 'votacao' as AdminSettingsSection,
                      icon: Vote,
                    },
                    {
                      title: 'Chat e modo lento',
                      meta: 'Chat e avisos',
                      section: 'comunidade' as AdminSettingsSection,
                      icon: MessageSquare,
                    },
                    {
                      title: 'Parceiros e fotos',
                      meta: 'Parceiros e canais',
                      section: 'parceiros' as AdminSettingsSection,
                      icon: Youtube,
                    },
                  ].map((shortcut) => {
                    const Icon = shortcut.icon;
                    return (
                      <button
                        key={shortcut.title}
                        type="button"
                        onClick={() => jumpToSection(shortcut.section)}
                        className="group p-4 rounded-md border border-zinc-800 bg-[#0b0b0e] hover:border-amber-400/60 transition-colors text-left flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-9 h-9 rounded-md bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0 text-amber-400">
                            <Icon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-[13px] font-semibold text-white truncate">
                              {shortcut.title}
                            </p>
                            <p className="text-[11px] text-zinc-400 truncate">{shortcut.meta}</p>
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-zinc-600 group-hover:text-amber-400 shrink-0 transition-colors" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Full Organized Directory in 3 clear columns */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 border-t border-zinc-800/80 pt-6">
                {SETTING_GROUPS.map((group) => {
                  const items = SETTING_CATEGORIES.filter((c) => c.group === group.id);
                  return (
                    <section key={group.id} className="space-y-3">
                      <div className="space-y-0.5 pb-2 border-b border-zinc-800/80">
                        <h3 className="font-display text-sm font-bold text-white">{group.label}</h3>
                        <p className="text-[11px] text-zinc-400">{group.description}</p>
                      </div>
                      <div className="divide-y divide-zinc-800/60">
                        {items.map((cat) => {
                          const Icon = cat.icon;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => jumpToSection(cat.id)}
                              className="w-full py-3 text-left flex items-start gap-2.5 group hover:bg-white/[0.02] rounded-sm px-1 transition-colors"
                            >
                              <Icon className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                              <div className="min-w-0 space-y-0.5">
                                <p className="text-xs font-semibold text-zinc-100 group-hover:text-amber-300 transition-colors">
                                  {cat.label}
                                </p>
                                <p className="text-[11px] text-zinc-400 leading-relaxed">
                                  {cat.shortDesc}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>

              {/* Quick reminder of current live status */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-400 border-t border-zinc-800/80 pt-4">
                <span>
                  Formato atual:{' '}
                  <strong className="text-zinc-200 font-medium">
                    {configDraft.tournamentFormat === '64_8x8' ? '64 vagas' : '32 vagas'}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Pré-inscrição:{' '}
                  <strong className="text-zinc-200 font-medium">
                    {configDraft.preRegistrationHidden ? 'Oculta na Home' : 'Visível'}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Chat:{' '}
                  <strong className="text-zinc-200 font-medium">
                    {configDraft.liveChatEnabled === false
                      ? 'Desligado'
                      : configDraft.liveChatLocked || configDraft.liveChatOpen === false
                        ? 'Somente leitura'
                        : `Aberto (${configDraft.liveChatSlowModeSeconds ?? 10}s)`}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Vídeos na Home:{' '}
                  <strong className="text-zinc-200 font-medium">
                    {configDraft.hideHomeVideosShowcase !== false ? 'Ocultos (justo)' : 'Visíveis'}
                  </strong>
                </span>
              </div>
            </div>
          )}

          {/* Back to Map button inside any sub-view */}
          {view !== 'mapa' && (
            <button
              type="button"
              onClick={() => setView('mapa')}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-amber-300 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar ao mapa de configurações</span>
            </button>
          )}

          {/* Standalone: Parceiros */}
          {view === 'parceiros' && (
            <AdminPartnersTab
              configDraft={configDraft}
              setConfigDraft={setConfigDraft}
              isPreviewDemo={isPreviewDemo}
              busyAction={busyAction}
              runAction={runAction}
              onSyncAllAvatars={onSyncAllAvatars}
            />
          )}

          {/* Standalone: Sistema, Admins, Easter Eggs, Audit */}
          {view === 'sistema' && (
            <div className="space-y-8">
              <section className="space-y-4">
                <SectionHeading
                  title="Backup das configurações"
                  description="Baixe um arquivo JSON com todas as definições atuais do torneio, etapas e regulamento."
                  right={
                    <button
                      type="button"
                      onClick={handleDownloadConfigJson}
                      className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-md shrink-0 transition-colors"
                    >
                      {jsonExportedMsg ? (
                        <>
                          <Check className="w-4 h-4" />
                          <span>Download iniciado</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4" />
                          <span>Baixar JSON</span>
                        </>
                      )}
                    </button>
                  }
                />
              </section>

              {canManageAdmins && (
                <section className="space-y-4">
                  <SectionHeading
                    title={`Equipe administrativa (${admins.length})`}
                    description="Contas Google verificadas autorizadas a operar este painel."
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <input
                      type="email"
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      placeholder="E-mail Google verificado"
                      className="px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                    />
                    <select
                      value={newAdminRole}
                      onChange={(e) =>
                        setNewAdminRole(e.target.value === 'super_admin' ? 'super_admin' : 'admin')
                      }
                      aria-label="Nível de permissão"
                      className="px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                    >
                      <option value="admin">Administrador (operação)</option>
                      <option value="super_admin">Super Administrador (total)</option>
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
                          'Administrador adicionado.',
                        )
                      }
                      className="min-h-[42px] px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-md disabled:opacity-40"
                    >
                      Adicionar admin
                    </button>
                  </div>

                  {Array.isArray(systemStatus?.envAdminEmails) &&
                    systemStatus.envAdminEmails.length > 0 && (
                      <div className="border border-amber-500/40 bg-amber-500/10 rounded-md p-3.5 text-xs space-y-1">
                        <p className="font-semibold text-amber-200">
                          Acesso via variável ADMIN_EMAILS ({systemStatus.envAdminEmails.length})
                        </p>
                        <p className="text-zinc-300 leading-relaxed">
                          Configurado na Vercel:{' '}
                          <span className="font-mono-tabular text-white">
                            {systemStatus.envAdminEmails.join(', ')}
                          </span>
                          .
                        </p>
                      </div>
                    )}

                  {admins.length > 0 && (
                    <div className="space-y-3">
                      {admins.some(
                        (a) => (a.email || '').toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL,
                      ) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-zinc-400">
                            Remover acessos extras mantendo apenas {BOOTSTRAPPED_ADMIN_EMAIL}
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
                                'Administradores secundários revogados.',
                              )
                            }
                            className="px-3 py-1.5 text-xs font-semibold border border-red-900/60 bg-red-950/25 hover:bg-red-950/45 text-red-200 rounded-md disabled:opacity-45"
                          >
                            Revogar outros admins
                          </button>
                        </div>
                      )}
                      <div className="divide-y divide-zinc-800/80 text-xs border-y border-zinc-800/80">
                        {admins.map((adm) => {
                          const isPrimary =
                            (adm.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
                          return (
                            <div
                              key={adm.email || adm.uid}
                              className="py-3 flex items-center justify-between gap-4"
                            >
                              <div>
                                <p className="text-zinc-100 font-medium">{adm.email}</p>
                                <p className="text-[11px] text-zinc-400">
                                  {adm.role === 'super_admin' ? 'Super admin' : 'Admin'}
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
                </section>
              )}

              <AdminEasterEggsGuide defaultOpen />

              <AdminAuditTab auditLogs={auditLogs} />
            </div>
          )}

          {/* Form-based Settings Views */}
          {!isStandaloneTab && (
            <form onSubmit={handleSaveSettings} noValidate className="space-y-8">
              {/* 1. IDENTIDADE DO SITE */}
              {view === 'identidade' && (
                <div className="space-y-8 text-xs">
                  <section className="space-y-4">
                    <SectionHeading
                      title="Informações principais"
                      description="Nome, canal organizador e status exibidos em todo o site."
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Nome do campeonato
                        </label>
                        <input
                          type="text"
                          value={configDraft.title}
                          onChange={(e) => setConfigDraft({ ...configDraft, title: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Organizador / canal oficial
                        </label>
                        <input
                          type="text"
                          value={configDraft.organizer}
                          onChange={(e) =>
                            setConfigDraft({ ...configDraft, organizer: e.target.value })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Etiqueta da edição
                        </label>
                        <input
                          type="text"
                          value={configDraft.edition}
                          onChange={(e) =>
                            setConfigDraft({ ...configDraft, edition: e.target.value })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Status oficial do torneio
                        </label>
                        <select
                          value={configDraft.status}
                          onChange={(e) =>
                            setConfigDraft({
                              ...configDraft,
                              status: e.target.value as ChampionshipStatus,
                            })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                        >
                          <option value="draft">Em preparação</option>
                          <option value="open">Votação em andamento</option>
                          <option value="evaluating">Em apuração</option>
                          <option value="finished">Edição encerrada</option>
                        </select>
                      </div>
                    </div>
                  </section>

                  <section className="space-y-4">
                    <SectionHeading
                      title="Textos da página inicial e rodapé"
                      description="Deixe em branco para usar os textos padrão."
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Selo de destaque na Home
                        </label>
                        <input
                          type="text"
                          value={configDraft.heroBadgeLabel || ''}
                          onChange={(e) =>
                            setConfigDraft({ ...configDraft, heroBadgeLabel: e.target.value })
                          }
                          placeholder="Usa a edição atual se ficar vazio"
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Subtítulo principal da Home
                        </label>
                        <input
                          type="text"
                          value={configDraft.heroTagline || ''}
                          onChange={(e) =>
                            setConfigDraft({ ...configDraft, heroTagline: e.target.value })
                          }
                          placeholder="Padrão: Campeonato Oficial de Edição"
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-zinc-300 font-medium mb-1.5">
                        Descrição do campeonato
                      </label>
                      <textarea
                        rows={3}
                        value={configDraft.description}
                        onChange={(e) =>
                          setConfigDraft({ ...configDraft, description: e.target.value })
                        }
                        className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white leading-relaxed"
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-300 font-medium mb-1.5">
                        Nota extra no rodapé (opcional)
                      </label>
                      <input
                        type="text"
                        value={configDraft.customFooterNote || ''}
                        onChange={(e) =>
                          setConfigDraft({ ...configDraft, customFooterNote: e.target.value })
                        }
                        placeholder="Ex: Rumo às Oitavas de Final · Transmissão oficial no YouTube"
                        className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                      />
                    </div>
                  </section>
                </div>
              )}

              {/* 2. FORMATO 32/64 & CHAVES */}
              {view === 'estrutura' && (
                <div className="space-y-8 text-xs">
                  <section className="space-y-4">
                    <SectionHeading
                      title="Tamanho do campeonato"
                      description="Escolha entre a edição atual de 32 vagas ou a estrutura expandida de 64 vagas."
                    />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div
                        className={`p-5 rounded-md border space-y-3 ${
                          configDraft.tournamentFormat !== '64_8x8'
                            ? 'border-amber-400/60 bg-amber-400/5'
                            : 'border-zinc-800 bg-[#0b0b0e]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-bold text-white">
                            32 vagas (8 grupos × 4)
                          </span>
                          {configDraft.tournamentFormat !== '64_8x8' && (
                            <span className="text-[11px] font-semibold text-amber-400">Ativo</span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed">
                          Top 2 de cada grupo avançam direto para as Oitavas de Final.
                        </p>
                        <button
                          type="button"
                          disabled={
                            Boolean(busyAction) || configDraft.tournamentFormat !== '64_8x8'
                          }
                          onClick={() =>
                            void runAction(
                              'settings-format-32',
                              async () => {
                                if (isPreviewDemo) await ensureChampionshipInitialized(false);
                                const saved = await applyTournamentFormat('32_8x4');
                                setConfigDraft(saved);
                              },
                              'Estrutura alterada para 32 vagas.',
                            )
                          }
                          className="w-full min-h-[40px] px-3 py-2 rounded-md font-semibold bg-zinc-100 hover:bg-white text-zinc-950 disabled:opacity-45"
                        >
                          {configDraft.tournamentFormat !== '64_8x8'
                            ? 'Formato ativo'
                            : 'Ativar 32 vagas'}
                        </button>
                      </div>

                      <div
                        className={`p-5 rounded-md border space-y-3 ${
                          configDraft.tournamentFormat === '64_8x8'
                            ? 'border-amber-400/60 bg-amber-400/5'
                            : 'border-zinc-800 bg-[#0b0b0e]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-bold text-white">
                            64 vagas (8 grupos × 8)
                          </span>
                          {configDraft.tournamentFormat === '64_8x8' && (
                            <span className="text-[11px] font-semibold text-amber-400">Ativo</span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed">
                          Top 4 de cada grupo avançam para os 16-avos de Final.
                        </p>
                        <button
                          type="button"
                          disabled={
                            Boolean(busyAction) || configDraft.tournamentFormat === '64_8x8'
                          }
                          onClick={() =>
                            void runAction(
                              'settings-format-64',
                              async () => {
                                if (isPreviewDemo) await ensureChampionshipInitialized(false);
                                const saved = await applyTournamentFormat('64_8x8');
                                setConfigDraft(saved);
                              },
                              'Estrutura preparada para 64 vagas (16-avos)!',
                            )
                          }
                          className="w-full min-h-[40px] px-3 py-2 rounded-md font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 disabled:opacity-45"
                        >
                          {configDraft.tournamentFormat === '64_8x8'
                            ? 'Formato ativo'
                            : 'Ativar 64 vagas'}
                        </button>
                      </div>
                    </div>
                  </section>

                  <section className="space-y-4">
                    <SectionHeading title="Números personalizados" />
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">Grupos</label>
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
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Total de vagas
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
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Vagas por grupo
                        </label>
                        <input
                          type="number"
                          min={2}
                          max={16}
                          value={configDraft.slotsPerGroup || 4}
                          onChange={(e) =>
                            setConfigDraft({
                              ...configDraft,
                              slotsPerGroup: Math.max(
                                2,
                                Math.min(16, Number(e.target.value) || 4),
                              ),
                            })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Classificam / grupo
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
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white font-mono-tabular"
                        />
                      </div>
                    </div>
                  </section>

                  <section className="space-y-1">
                    <SectionHeading title="Exibição das chaves" />
                    <div className="divide-y divide-zinc-800/80">
                      <SettingSwitchRow
                        label="Liberar página de chaveamento (/chaveamento)"
                        description="Permite que todos vejam os cruzamentos do mata-mata."
                        checked={Boolean(configDraft.knockoutUnlocked)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, knockoutUnlocked: checked })
                        }
                      />
                      <SettingSwitchRow
                        label="Colocar grupos abertos no topo"
                        description="Ordena automaticamente as chaves em votação aberta primeiro."
                        checked={Boolean(configDraft.autoSortOpenGroupsFirst)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, autoSortOpenGroupsFirst: checked })
                        }
                      />
                    </div>
                    {onNavigateTab && (
                      <div className="pt-3">
                        <button
                          type="button"
                          onClick={() => onNavigateTab('bracket', 'knockout')}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-zinc-700 hover:border-amber-400/60 rounded-md text-zinc-200"
                        >
                          <GitBranch className="w-3.5 h-3.5 text-amber-400" />
                          <span>Abrir Chaves e Cruzamentos</span>
                        </button>
                      </div>
                    )}
                  </section>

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
                    onJumpToSecretInvite={
                      onNavigateTab
                        ? () => onNavigateTab('participants', 'registrations')
                        : () => jumpToSection('inscricoes')
                    }
                  />
                </div>
              )}

              {/* 3. VOTAÇÃO, CRONÔMETRO, DESTAQUE & TROCA DE EDITS */}
              {view === 'votacao' && (
                <div className="space-y-8 text-xs">
                  <section className="space-y-4">
                    <SectionHeading
                      title="Cronômetro oficial e banner de aviso"
                      description="Controle o relógio principal da Home e o texto de destaque durante a votação."
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Título do cronômetro
                        </label>
                        <input
                          type="text"
                          value={configDraft.countdownLabel || ''}
                          onChange={(e) =>
                            setConfigDraft({ ...configDraft, countdownLabel: e.target.value })
                          }
                          placeholder="Ex: Oitavas de Final · Encerramento"
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Data e hora final
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="datetime-local"
                            value={toDatetimeLocalValue(configDraft.countdownEndsAt || '')}
                            onChange={(e) => {
                              const { iso } = parseDatetimeLocalInput(e.target.value);
                              setConfigDraft({ ...configDraft, countdownEndsAt: iso });
                            }}
                            className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-zinc-200 font-mono-tabular"
                          />
                          {configDraft.countdownEndsAt && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfigDraft({ ...configDraft, countdownEndsAt: '' })
                              }
                              className="px-3 py-2.5 border border-zinc-700 hover:border-red-400/60 text-zinc-300 rounded-md shrink-0"
                            >
                              Limpar
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    <div>
                      <label className="block text-zinc-300 font-medium mb-1.5">
                        Mensagem de aviso nas votações (opcional)
                      </label>
                      <input
                        type="text"
                        value={configDraft.publicVoteBannerText || ''}
                        onChange={(e) =>
                          setConfigDraft({ ...configDraft, publicVoteBannerText: e.target.value })
                        }
                        placeholder="Ex: Assista às duas edições antes de votar!"
                        className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                      />
                    </div>
                  </section>

                  <section className="space-y-1">
                    <SectionHeading
                      title="Destaque de votação na Home"
                      description="Mostra um grupo ou duelo no topo da página inicial e alterna automaticamente se quiser."
                    />
                    <div className="divide-y divide-zinc-800/80">
                      <SettingSwitchRow
                        label="Ativar painel de foco na Home"
                        description="Destaca 1 grupo ou confronto das Oitavas direto na página inicial."
                        checked={Boolean(
                          configDraft.votingFocusEnabled ?? configDraft.votingFocusMode,
                        )}
                        onChange={(checked) =>
                          setConfigDraft({
                            ...configDraft,
                            votingFocusEnabled: checked,
                            votingFocusMode: checked,
                          })
                        }
                      />
                      <SettingSwitchRow
                        label="Trocar o grupo/duelo automaticamente"
                        description="Alterna em sequência usando o intervalo abaixo."
                        checked={Boolean(configDraft.votingFocusAutoRotate)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, votingFocusAutoRotate: checked })
                        }
                      />
                    </div>
                    {configDraft.votingFocusAutoRotate && (
                      <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                        <span className="text-zinc-300">Intervalo da troca (em minutos)</span>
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
                          className="w-24 px-3 py-2 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white font-mono-tabular text-right"
                        />
                      </div>
                    )}
                  </section>

                  <section className="space-y-1">
                    <SectionHeading
                      title="Vitrine de vídeos (justiça entre grupos)"
                      description="Evita favorecer o Grupo A por aparecer primeiro na Home."
                    />
                    <div className="divide-y divide-zinc-800/80">
                      <SettingSwitchRow
                        label="Ocultar vídeos dos participantes na Home"
                        description="As edits continuam visíveis em /grupos, /chaveamento e no perfil de cada editor."
                        stateHint={
                          configDraft.hideHomeVideosShowcase !== false ? 'Recomendado' : undefined
                        }
                        checked={configDraft.hideHomeVideosShowcase !== false}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, hideHomeVideosShowcase: checked })
                        }
                      />
                      {configDraft.hideHomeVideosShowcase === false && (
                        <SettingSwitchRow
                          label="Misturar ordem entre todos os grupos (A–H)"
                          description="Intercala 1 vídeo de cada grupo por vez na Home."
                          checked={configDraft.shuffleHomeVideosShowcase !== false}
                          onChange={(checked) =>
                            setConfigDraft({ ...configDraft, shuffleHomeVideosShowcase: checked })
                          }
                        />
                      )}
                    </div>
                  </section>

                  <section className="space-y-1">
                    <SectionHeading
                      title="Troca de edits por fase (Oitavas, Quartas, Semis e Final)"
                      description="Defina quando os competidores podem ou precisam enviar um novo vídeo."
                    />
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
                        <div className="divide-y divide-zinc-800/80">
                          <SettingSwitchRow
                            label="Permitir vídeos diferentes por fase"
                            description="Libera campos de edit separados para Oitavas, Quartas, Semis e Final."
                            checked={stageRules.allowStageVideoSwaps}
                            onChange={(checked) =>
                              updateStageRules({ allowStageVideoSwaps: checked })
                            }
                          />
                          <SettingSwitchRow
                            label="Exigir nova edit nas Oitavas"
                            description="Sinaliza no painel de vídeos quem ainda está com a edit da fase de grupos."
                            checked={stageRules.requireNewEditInOitavas}
                            onChange={(checked) =>
                              updateStageRules({ requireNewEditInOitavas: checked })
                            }
                          />
                          <SettingSwitchRow
                            label="Exigir nova edit na Final"
                            description="Destaca finalistas que precisam cadastrar a edit da decisão."
                            checked={stageRules.requireNewEditInFinal}
                            onChange={(checked) =>
                              updateStageRules({ requireNewEditInFinal: checked })
                            }
                          />
                          <SettingSwitchRow
                            label="Manter a edit das Oitavas até trocar na Final"
                            description="Repete automaticamente a edit das Oitavas nas Quartas e Semis."
                            checked={stageRules.inheritPreviousStageEdit}
                            onChange={(checked) =>
                              updateStageRules({ inheritPreviousStageEdit: checked })
                            }
                          />
                        </div>
                      );
                    })()}

                    <div className="flex flex-wrap gap-2 pt-3">
                      {onNavigateTab && (
                        <>
                          <button
                            type="button"
                            onClick={() => onNavigateTab('participants', 'videos')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold rounded-md"
                          >
                            <Film className="w-3.5 h-3.5" />
                            <span>Trocar edits dos participantes</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigateTab('voting', 'votes')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-zinc-100 hover:bg-white text-zinc-950 font-semibold rounded-md"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Ver votos ao vivo</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => jumpToSection('inscricoes')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 border border-zinc-700 hover:border-amber-400/60 text-zinc-200 rounded-md"
                      >
                        <span>Esconder pré-inscrição</span>
                      </button>
                    </div>
                  </section>
                </div>
              )}

              {/* 4. INSCRIÇÕES, PRÉ-INSCRIÇÃO & ANO NOVO */}
              {view === 'inscricoes' && (
                <div className="space-y-8 text-xs">
                  <section className="space-y-4">
                    <SectionHeading
                      title="Inscrições públicas (/inscricao)"
                      description="Controle se a página está aberta, pausada ou encerrada."
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="settings-reg-mode-v2"
                          className="block text-zinc-300 font-medium mb-1.5"
                        >
                          Status da página /inscricao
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
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                        >
                          <option value="open">Abertas</option>
                          <option value="paused">Pausadas</option>
                          <option value="finished">Encerradas</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Agendar abertura automática (opcional)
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
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-zinc-200 font-mono-tabular"
                        />
                      </div>
                    </div>
                  </section>

                  <section className="space-y-4">
                    <SectionHeading
                      title="Pré-inscrição de ano novo"
                      description="Você pode esconder da Home mantendo todos os inscritos salvos na sua base."
                    />
                    <div className="divide-y divide-zinc-800/80">
                      <SettingSwitchRow
                        label="Ocultar pré-inscrição no site público"
                        description="Remove o banner e os botões da Home sem apagar nenhuma pessoa já pré-inscrita."
                        stateHint={configDraft.preRegistrationHidden ? 'Oculta agora' : undefined}
                        checked={Boolean(configDraft.preRegistrationHidden)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, preRegistrationHidden: checked })
                        }
                      />
                      <SettingSwitchRow
                        label="Aceitar novas pré-inscrições"
                        description="Quando desligado, ninguém novo consegue entrar na fila."
                        checked={Boolean(configDraft.preRegistrationOpen)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, preRegistrationOpen: checked })
                        }
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">Título</label>
                        <input
                          type="text"
                          value={configDraft.preRegistrationTitle || ''}
                          onChange={(e) =>
                            setConfigDraft({
                              ...configDraft,
                              preRegistrationTitle: e.target.value,
                            })
                          }
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Limite de vagas na fila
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
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white font-mono-tabular"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-zinc-300 font-medium mb-1.5">Descrição</label>
                      <textarea
                        rows={2}
                        value={configDraft.preRegistrationDescription || ''}
                        onChange={(e) =>
                          setConfigDraft({
                            ...configDraft,
                            preRegistrationDescription: e.target.value,
                          })
                        }
                        className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                      />
                    </div>
                  </section>

                  <section className="space-y-4">
                    <SectionHeading
                      title="Convite secreto de 64 vagas"
                      description="Aceita inscrições somente pelo link privado (?convite=...)."
                    />
                    <SettingSwitchRow
                      label="Ativar link secreto de 64 vagas"
                      description="Mantém a lista protegida fora da navegação pública."
                      checked={Boolean(configDraft.secretNewYearRegEnabled)}
                      onChange={(checked) =>
                        setConfigDraft({ ...configDraft, secretNewYearRegEnabled: checked })
                      }
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Título do convite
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
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Limite de vagas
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
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white font-mono-tabular"
                        />
                      </div>
                    </div>
                    {onNavigateTab && (
                      <button
                        type="button"
                        onClick={() => onNavigateTab('participants', 'registrations')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 border border-amber-400/50 bg-amber-400/10 hover:bg-amber-400/20 text-amber-200 rounded-md font-semibold"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Ver inscritos e link secreto</span>
                      </button>
                    )}
                  </section>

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
                      <section className="space-y-4">
                        <SectionHeading
                          title="Spoilers misteriosos (sem revelar 64 vagas)"
                          description="Cria expectativa na Home enquanto você viaja."
                        />
                        <SettingSwitchRow
                          label="Mostrar banner de spoiler na Home"
                          description="Some automaticamente quando o formato de 64 vagas entrar no ar."
                          checked={Boolean(teaser.enabled && teaser.level !== 'off')}
                          onChange={(checked) =>
                            updateTeaser({
                              enabled: checked,
                              level: checked
                                ? teaser.level === 'off'
                                  ? 'enigma'
                                  : teaser.level
                                : 'off',
                            })
                          }
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-zinc-300 font-medium mb-1.5">
                              Nível do mistério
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
                              className="w-full px-3 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                            >
                              <option value="off">Desligado</option>
                              <option value="subtle">Sutil</option>
                              <option value="enigma">Enigma com pista</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-zinc-300 font-medium mb-1.5">Selo</label>
                            <input
                              type="text"
                              maxLength={48}
                              value={teaser.badge}
                              onChange={(e) => updateTeaser({ badge: e.target.value })}
                              placeholder="Próxima Temporada"
                              className="w-full px-3 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-zinc-300 font-medium mb-1.5">
                              Data alvo (opcional)
                            </label>
                            <input
                              type="datetime-local"
                              value={toDatetimeLocalValue(teaser.targetDateIso || '')}
                              onChange={(e) => {
                                const { iso } = parseDatetimeLocalInput(e.target.value);
                                updateTeaser({ targetDateIso: iso });
                              }}
                              className="w-full px-3 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-zinc-200 font-mono-tabular"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-zinc-300 font-medium mb-1.5">Título</label>
                            <input
                              type="text"
                              maxLength={100}
                              value={teaser.title}
                              onChange={(e) => updateTeaser({ title: e.target.value })}
                              className="w-full px-3 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-zinc-300 font-medium mb-1.5">
                              Pista decodificável
                            </label>
                            <input
                              type="text"
                              maxLength={96}
                              value={teaser.clueCode}
                              onChange={(e) => updateTeaser({ clueCode: e.target.value })}
                              className="w-full px-3 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-amber-300 font-mono-tabular"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-zinc-300 font-medium mb-1.5">
                            Texto misterioso
                          </label>
                          <textarea
                            rows={2}
                            maxLength={260}
                            value={teaser.message}
                            onChange={(e) => updateTeaser({ message: e.target.value })}
                            className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                          />
                        </div>
                      </section>
                    );
                  })()}
                </div>
              )}

              {/* 5. CHAT & AVISOS */}
              {view === 'comunidade' && (
                <div className="space-y-8 text-xs">
                  <section className="space-y-3">
                    <SectionHeading
                      title="Chat ao vivo"
                      description="Mostre, trave ou controle a velocidade das mensagens."
                    />
                    <div className="divide-y divide-zinc-800/80">
                      <SettingSwitchRow
                        label="Exibir chat na Home"
                        description="Desligue para esconder completamente o chat no site público."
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
                        label="Permitir envio de mensagens"
                        description="Se desligar, as pessoas só conseguem ler o chat."
                        checked={
                          configDraft.liveChatOpen !== false && !configDraft.liveChatLocked
                        }
                        onChange={(checked) =>
                          setConfigDraft({
                            ...configDraft,
                            liveChatOpen: checked,
                            liveChatLocked: !checked,
                          })
                        }
                      />
                    </div>
                    <div className="pt-2 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          Modo lento (intervalo por pessoa)
                        </span>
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
                              className={`min-h-[38px] px-3.5 py-1.5 rounded-md border font-mono-tabular font-semibold ${
                                active
                                  ? 'bg-zinc-100 border-zinc-100 text-zinc-950'
                                  : 'border-zinc-800 bg-[#0b0b0e] text-zinc-300 hover:border-amber-400/50'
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
                          className="w-20 min-h-[38px] px-2.5 py-1.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white font-mono-tabular"
                        />
                      </div>
                    </div>
                  </section>

                  <section className="space-y-3">
                    <SectionHeading title="Parceiros e faixa de manutenção" />
                    <div className="divide-y divide-zinc-800/80">
                      <SettingSwitchRow
                        label="Exibir seção de parceiros no site"
                        description="Mostra ou esconde o bloco de YouTubers parceiros."
                        checked={configDraft.showPartnersCorner !== false}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, showPartnersCorner: checked })
                        }
                      />
                      <SettingSwitchRow
                        label="Mostrar faixa de aviso/manutenção no topo"
                        description="Aparece em todas as páginas públicas (o Admin continua normal)."
                        checked={Boolean(configDraft.maintenanceMode)}
                        onChange={(checked) =>
                          setConfigDraft({ ...configDraft, maintenanceMode: checked })
                        }
                      />
                    </div>
                    {configDraft.maintenanceMode && (
                      <div className="pt-2">
                        <label className="block text-zinc-300 font-medium mb-1.5">
                          Texto da faixa de aviso
                        </label>
                        <input
                          type="text"
                          value={configDraft.maintenanceMessage || ''}
                          onChange={(e) =>
                            setConfigDraft({ ...configDraft, maintenanceMessage: e.target.value })
                          }
                          placeholder="Ex: Estamos preparando as Oitavas — abertura hoje às 20h!"
                          className="w-full px-3.5 py-2.5 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-3">
                      <button
                        type="button"
                        onClick={() => jumpToSection('parceiros')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 border border-zinc-700 hover:border-amber-400/60 text-zinc-200 rounded-md font-medium"
                      >
                        <Youtube className="w-3.5 h-3.5 text-amber-400" />
                        <span>Editar canais parceiros</span>
                      </button>
                      {onNavigateTab && (
                        <>
                          <button
                            type="button"
                            onClick={() => onNavigateTab('community', 'roles')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-zinc-100 hover:bg-white text-zinc-950 font-semibold rounded-md"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>Cargos do chat</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigateTab('community', 'announcements')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 border border-zinc-700 hover:border-amber-400/60 text-zinc-200 rounded-md font-medium"
                          >
                            <span>Anúncios ao vivo</span>
                          </button>
                        </>
                      )}
                    </div>
                  </section>

                  <AdminHolidayGreetingsCard
                    configDraft={configDraft}
                    setConfigDraft={setConfigDraft}
                    busyAction={busyAction}
                    runAction={runAction}
                  />
                </div>
              )}

              {/* 6. CRONOGRAMA NA HOME */}
              {view === 'timeline' && (
                <section className="space-y-4">
                  <SectionHeading
                    title="Etapas exibidas na Home"
                    description="Reordene, mude datas e atualize o status de cada fase."
                    right={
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
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-md"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Nova etapa</span>
                      </button>
                    }
                  />

                  <div className="divide-y divide-zinc-800/80">
                    {safeStageHistory.map((st, idx) => (
                      <div key={st.id} className="py-5 space-y-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-tabular text-xs font-bold text-amber-400">
                            {String(idx + 1).padStart(2, '0')}. {st.name || 'Sem nome'}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveStage(idx, -1)}
                              title="Mover acima"
                              className="p-2 border border-zinc-800 hover:border-zinc-500 text-zinc-300 rounded-md disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === safeStageHistory.length - 1}
                              onClick={() => moveStage(idx, 1)}
                              title="Mover abaixo"
                              className="p-2 border border-zinc-800 hover:border-zinc-500 text-zinc-300 rounded-md disabled:opacity-30"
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
                              className="p-2 border border-zinc-800 hover:border-zinc-500 text-zinc-300 rounded-md"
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
                              className="p-2 border border-zinc-800 hover:border-red-500/60 text-zinc-400 hover:text-red-400 rounded-md"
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
                              className="w-full px-3 py-2 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                            />
                          </div>
                          <div className="md:col-span-4">
                            <label className="block text-zinc-400 mb-1">Data / período</label>
                            <input
                              type="text"
                              value={st.dateLabel}
                              onChange={(e) => {
                                const next = [...safeStageHistory];
                                next[idx] = { ...st, dateLabel: e.target.value };
                                setConfigDraft({ ...configDraft, stageHistory: next });
                              }}
                              className="w-full px-3 py-2 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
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
                              className="w-full px-3 py-2 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                            >
                              <option value="upcoming">Em breve</option>
                              <option value="active">Ativa</option>
                              <option value="completed">Concluída</option>
                            </select>
                          </div>
                          <div className="md:col-span-12">
                            <label className="block text-zinc-400 mb-1">Resumo</label>
                            <input
                              type="text"
                              value={st.summary}
                              onChange={(e) => {
                                const next = [...safeStageHistory];
                                next[idx] = { ...st, summary: e.target.value };
                                setConfigDraft({ ...configDraft, stageHistory: next });
                              }}
                              className="w-full px-3 py-2 bg-[#0b0b0e] border border-zinc-800 rounded-md text-white"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 7. REGULAMENTO */}
              {view === 'regulamento' && (
                <section className="space-y-5 text-xs">
                  <SectionHeading
                    title="Capítulos do regulamento"
                    description="Escolha um capítulo abaixo para editar o texto oficial."
                  />
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {REGULATION_CHAPTERS.map((ch) => {
                      const active = activeRegChapter === ch.key;
                      return (
                        <button
                          key={ch.key}
                          type="button"
                          onClick={() => setActiveRegChapter(ch.key)}
                          className={`p-3 rounded-md border text-left transition-colors ${
                            active
                              ? 'bg-amber-400 border-amber-400 text-zinc-950 font-semibold'
                              : 'border-zinc-800 bg-[#0b0b0e] text-zinc-300 hover:border-amber-400/50'
                          }`}
                        >
                          <span
                            className={`block font-mono-tabular text-[10px] ${
                              active ? 'text-zinc-950/75' : 'text-amber-400'
                            }`}
                          >
                            {ch.num}
                          </span>
                          <span className="block truncate">{ch.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-white">
                          {currentRegMeta.num}. {currentRegMeta.label}
                        </p>
                        <p className="text-[11px] text-zinc-400">{currentRegMeta.hint}</p>
                      </div>
                      <span className="font-mono-tabular text-[11px] text-zinc-500">
                        {safeRegulation[currentRegMeta.key].length} caracteres
                      </span>
                    </div>
                    <textarea
                      rows={9}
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
                      className="w-full px-4 py-3 bg-[#0b0b0e] border border-zinc-800 rounded-md text-zinc-100 leading-relaxed"
                    />
                  </div>
                </section>
              )}

              {/* Single Clear Sticky Save Bar */}
              <div className="sticky bottom-[66px] md:bottom-4 z-30 px-4 py-3 border border-zinc-700/80 bg-[#09090b]/95 sm:backdrop-blur-sm rounded-xl shadow-[0_-12px_30px_rgba(0,0,0,0.4)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs text-zinc-300">
                  Lembre de salvar após alterar os campos acima.
                </span>
                <button
                  type="submit"
                  disabled={Boolean(busyAction)}
                  className="min-h-[42px] px-6 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-md transition-colors disabled:opacity-45 whitespace-nowrap"
                >
                  {busyAction === 'save-config' ? 'Salvando...' : 'Salvar e publicar'}
                </button>
              </div>
            </form>
          )}

          {/* Stage cues live clearly labeled right inside Votação */}
          {view === 'votacao' && (
            <div className="pt-4 border-t border-zinc-800 space-y-3">
              <SectionHeading
                title="Telas ao vivo e contagem programada"
                description="Solte ou agende animações de início e fim de fase quando quiser."
              />
              <AdminStageCueControl
                configDraft={configDraft}
                setConfigDraft={setConfigDraft}
                busyAction={busyAction}
                runAction={runAction}
                compact
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
