import { BookOpen, Clock, FileText, Plus, Shield, Sliders, Trash2, Youtube } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DEFAULT_CHAMPIONSHIP_CONFIG } from '../../config/constants';
import {
  addAdminUser,
  ensureChampionshipInitialized,
  removeAdminUser,
  saveChampionshipConfig,
} from '../../services/championshipService';
import type {
  AdminUser,
  AuthSessionState,
  ChampionshipConfig,
  ChampionshipStatus,
  RegistrationMode,
} from '../../types/championship';
import { resolveRegistrationMode } from '../../utils/votingRules';
import { AdminPartnersTab } from './AdminAnnouncementsPartnersTabs';
import {
  type AdminActionRunner,
  parseDatetimeLocalInput,
  toDatetimeLocalValue,
} from './adminUtils';

interface AdminSettingsTabProps {
  authSession: AuthSessionState;
  actorRole?: 'super_admin' | 'admin' | null;
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  admins: AdminUser[];
  isPreviewDemo: boolean;
  busyAction: string | null;
  runAction: AdminActionRunner;
  onSyncAllAvatars: (scope?: 'all' | 'partners') => Promise<void>;
  requestedSubSection?: string | null;
}

export function AdminSettingsTab({
  authSession,
  actorRole,
  configDraft,
  setConfigDraft,
  admins,
  isPreviewDemo,
  busyAction,
  runAction,
  onSyncAllAvatars,
  requestedSubSection,
}: AdminSettingsTabProps) {
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<'admin' | 'super_admin'>('admin');
  const [settingsSubSection, setSettingsSubSection] = useState<
    'identity' | 'timeline' | 'regulation' | 'partners' | 'admins'
  >('identity');

  useEffect(() => {
    if (
      requestedSubSection === 'identity' ||
      requestedSubSection === 'timeline' ||
      requestedSubSection === 'regulation' ||
      requestedSubSection === 'partners' ||
      requestedSubSection === 'admins'
    ) {
      setSettingsSubSection(requestedSubSection);
    }
  }, [requestedSubSection]);

  const canManageAdmins = authSession.isBootstrappedAdmin || actorRole === 'super_admin';
  const safeStageHistory = Array.isArray(configDraft.stageHistory) ? configDraft.stageHistory : [];
  const safeRegulation = {
    ...DEFAULT_CHAMPIONSHIP_CONFIG.regulation,
    ...(configDraft.regulation || {}),
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedConfig: ChampionshipConfig = {
      ...configDraft,
      votingFocusMode: Boolean(configDraft.votingFocusMode ?? configDraft.preRegistrationHidden),
      preRegistrationHidden: Boolean(
        configDraft.preRegistrationHidden ?? configDraft.votingFocusMode,
      ),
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
      'Configurações e regulamento do campeonato salvos e publicados no site.',
    );
  };

  return (
    <div className="space-y-6">
      <div className="studio-panel p-5 rounded-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <Sliders className="w-4 h-4" />
              <span>Configuração Completa da Plataforma</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              Site, Cronograma, Regulamento & Admins
            </h2>
            <p className="text-xs text-zinc-400">
              Tudo o que é exibido no cabeçalho, página inicial, regulamento oficial e permissões de
              acesso está organizado nas guias abaixo.
            </p>
          </div>
        </div>

        {/* Clean Section Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-t border-zinc-800/80 pt-3 text-xs">
          {[
            { id: 'identity', label: 'Identidade & Visibilidade', icon: FileText },
            { id: 'timeline', label: 'Fases na Home', icon: Clock },
            { id: 'regulation', label: 'Regulamento (01–08)', icon: BookOpen },
            {
              id: 'partners',
              label: `Organizador & Parceiros (${(configDraft.partnerYoutubers || []).length})`,
              icon: Youtube,
            },
            ...(canManageAdmins
              ? [{ id: 'admins', label: `Admins (${admins.length})`, icon: Shield }]
              : []),
          ].map((sec) => {
            const Icon = sec.icon;
            const active = settingsSubSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() =>
                  setSettingsSubSection(
                    sec.id as 'identity' | 'timeline' | 'regulation' | 'partners' | 'admins',
                  )
                }
                className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'border border-zinc-800 bg-[#08080a] text-zinc-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{sec.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {settingsSubSection === 'partners' ? (
        <AdminPartnersTab
          configDraft={configDraft}
          setConfigDraft={setConfigDraft}
          isPreviewDemo={isPreviewDemo}
          busyAction={busyAction}
          runAction={runAction}
          onSyncAllAvatars={onSyncAllAvatars}
        />
      ) : settingsSubSection !== 'admins' ? (
        <form onSubmit={handleSaveSettings} noValidate className="studio-panel rounded-sm p-6 space-y-6">
          {settingsSubSection === 'identity' && (
            <>
              <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-4">
                <FileText className="w-4 h-4 text-amber-400" />
                <div>
                  <h3 className="font-display text-lg font-semibold text-white">
                    Dados Gerais, Números e Visibilidade do Site
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Controle título, marca, edição, status oficial, cronômetro manual e contagem de
                    grupos/participantes.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <label className="block text-zinc-400 mb-1.5">Título do site / campeonato</label>
                  <input
                    type="text"
                    value={configDraft.title}
                    onChange={(e) => setConfigDraft({ ...configDraft, title: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1.5">Organizador / Marca</label>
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
                  <label className="block text-zinc-400 mb-1.5">Edição atual</label>
                  <input
                    type="text"
                    value={configDraft.edition}
                    onChange={(e) => setConfigDraft({ ...configDraft, edition: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1.5">Status geral</label>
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

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <label className="block text-zinc-400 mb-1.5">Total de grupos (ex: 8)</label>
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
                  <label className="block text-zinc-400 mb-1.5">
                    Total de vagas / participantes (ex: 32)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={256}
                    value={configDraft.totalParticipants}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        totalParticipants: Math.max(0, Math.min(256, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1.5">
                    Rótulo do cronômetro (opcional)
                  </label>
                  <input
                    type="text"
                    value={configDraft.countdownLabel || ''}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, countdownLabel: e.target.value })
                    }
                    placeholder="Automático pelos grupos se vazio"
                    className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1.5">
                    Data do cronômetro manual (opcional)
                  </label>
                  <input
                    type="datetime-local"
                    value={toDatetimeLocalValue(configDraft.countdownEndsAt || '')}
                    onChange={(e) => {
                      const { iso } = parseDatetimeLocalInput(e.target.value);
                      setConfigDraft({ ...configDraft, countdownEndsAt: iso });
                    }}
                    className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-200 font-mono-tabular"
                  />
                </div>
              </div>

              <div className="text-xs">
                <label className="block text-zinc-400 mb-1.5">
                  Descrição pública exibida na tela inicial (Hero)
                </label>
                <textarea
                  rows={3}
                  value={configDraft.description}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, description: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-zinc-800/80 text-xs">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <label htmlFor="settings-reg-mode" className="text-zinc-300 font-medium">
                      Inscrições em /inscricao:
                    </label>
                    <select
                      id="settings-reg-mode"
                      value={resolveRegistrationMode(configDraft)}
                      onChange={(e) => {
                        const mode = e.target.value as RegistrationMode;
                        setConfigDraft({
                          ...configDraft,
                          registrationStatus: mode,
                          registrationOpen: mode === 'open',
                        });
                      }}
                      className="px-3 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                    >
                      <option value="open">Abertas</option>
                      <option value="paused">Pausadas</option>
                      <option value="finished">Finalizadas</option>
                    </select>
                  </div>

                  <label className="flex items-center gap-2.5 text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(configDraft.knockoutUnlocked)}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, knockoutUnlocked: e.target.checked })
                      }
                      className="accent-amber-400 w-4 h-4"
                    />
                    <span>Liberar página Chaveamento (/chaveamento) manualmente</span>
                  </label>
                </div>

                <div className="space-y-2.5">
                  <label className="flex items-center gap-2.5 text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={configDraft.showPartnersCorner !== false}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, showPartnersCorner: e.target.checked })
                      }
                      className="accent-amber-400 w-4 h-4"
                    />
                    <span>Exibir faixa de Parceiros no rodapé das páginas</span>
                  </label>

                  <label className="flex items-center gap-2.5 text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(
                        configDraft.votingFocusMode ?? configDraft.preRegistrationHidden,
                      )}
                      onChange={(e) =>
                        setConfigDraft({
                          ...configDraft,
                          votingFocusMode: e.target.checked,
                          preRegistrationHidden: e.target.checked,
                        })
                      }
                      className="accent-amber-400 w-4 h-4"
                    />
                    <span>Ocultar Pré-Inscrição de Ano Novo no site público (Foco na Votação)</span>
                  </label>
                </div>
              </div>
            </>
          )}

          {settingsSubSection === 'timeline' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-4">
                <div>
                  <h3 className="font-display text-lg font-semibold text-white">
                    Fases do Campeonato (Linha do Tempo na Home)
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Edite nomes, datas, status e descrições das etapas exibidas na página inicial.
                  </p>
                </div>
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
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-zinc-700 hover:border-zinc-500 text-zinc-200 rounded-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar Etapa</span>
                </button>
              </div>

              <div className="space-y-3">
                {safeStageHistory.map((st, idx) => (
                  <div
                    key={st.id}
                    className="border border-zinc-800 bg-[#121216] p-3.5 rounded-sm grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end"
                  >
                    <div className="md:col-span-3">
                      <label className="block text-zinc-500 mb-1">Nome da etapa</label>
                      <input
                        type="text"
                        value={st.name}
                        onChange={(e) => {
                          const next = [...safeStageHistory];
                          next[idx] = { ...st, name: e.target.value };
                          setConfigDraft({ ...configDraft, stageHistory: next });
                        }}
                        className="w-full px-2.5 py-1.5 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-zinc-500 mb-1">Data / Período</label>
                      <input
                        type="text"
                        value={st.dateLabel}
                        onChange={(e) => {
                          const next = [...safeStageHistory];
                          next[idx] = { ...st, dateLabel: e.target.value };
                          setConfigDraft({ ...configDraft, stageHistory: next });
                        }}
                        className="w-full px-2.5 py-1.5 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-zinc-500 mb-1">Status</label>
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
                        className="w-full px-2.5 py-1.5 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                      >
                        <option value="upcoming">Em breve</option>
                        <option value="active">Ativa</option>
                        <option value="completed">Concluída</option>
                      </select>
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-zinc-500 mb-1">Resumo</label>
                      <input
                        type="text"
                        value={st.summary}
                        onChange={(e) => {
                          const next = [...safeStageHistory];
                          next[idx] = { ...st, summary: e.target.value };
                          setConfigDraft({ ...configDraft, stageHistory: next });
                        }}
                        className="w-full px-2.5 py-1.5 bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white"
                      />
                    </div>
                    <div className="md:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          const next = safeStageHistory.filter((_, i) => i !== idx);
                          setConfigDraft({ ...configDraft, stageHistory: next });
                        }}
                        aria-label={`Remover etapa ${st.name}`}
                        className="p-2 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {settingsSubSection === 'regulation' && (
            <div className="space-y-4">
              <div className="border-b border-zinc-800/80 pb-4">
                <h3 className="font-display text-lg font-semibold text-white">
                  Capítulos do Regulamento Oficial (01–08)
                </h3>
                <p className="text-xs text-zinc-500 mt-1">
                  O texto abaixo aparece organizado em blocos numerados e com busca na página
                  /regulamento. Quebras de linha são preservadas.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {(
                  [
                    ['generalRules', '01. Regras Gerais'],
                    ['participationRules', '02. Regras de Participação'],
                    ['evaluationCriteria', '03. Critérios de Avaliação'],
                    ['groupFormat', '04. Funcionamento dos Grupos'],
                    ['votingFormat', '05. Funcionamento da Votação'],
                    ['tiebreakers', '06. Critérios de Desempate'],
                    ['schedule', '07. Cronograma'],
                    ['disqualificationRules', '08. Regras de Desclassificação'],
                  ] as [keyof ChampionshipConfig['regulation'], string][]
                ).map(([key, label]) => (
                  <div key={key}>
                    <label className="block text-zinc-300 font-medium mb-1.5">{label}</label>
                    <textarea
                      rows={5}
                      value={safeRegulation[key]}
                      onChange={(e) =>
                        setConfigDraft({
                          ...configDraft,
                          regulation: {
                            ...safeRegulation,
                            [key]: e.target.value,
                          },
                        })
                      }
                      className="w-full px-3.5 py-2.5 bg-[#121216] border border-zinc-800 rounded-sm text-zinc-100 leading-relaxed"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="sticky bottom-[62px] md:bottom-4 z-30 -mx-1 px-1 pt-3 pb-2 border-t border-zinc-700/80 bg-[#09090b]/95 backdrop-blur-xl shadow-[0_-12px_30px_rgba(0,0,0,0.35)] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
            <span className="text-[11px] text-zinc-400">
              Suas alterações ficam como rascunho até você salvar.
            </span>
            <button
              type="submit"
              disabled={Boolean(busyAction)}
              className="min-h-[44px] px-6 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors disabled:opacity-45"
            >
              {busyAction === 'save-config'
                ? 'Salvando...'
                : 'Salvar e publicar alterações'}
            </button>
          </div>
        </form>
      ) : (
        canManageAdmins && (
          <div className="studio-panel rounded-sm p-6 space-y-5">
            <div>
              <h3 className="font-display text-lg font-semibold text-white">
                Administradores Autorizados
              </h3>
              <p className="text-xs text-zinc-500 mt-1">
                Adicione e-mails Google verificados para conceder acesso administrativo via login.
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
                aria-label="Nível de permissão do administrador"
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

            {admins.length > 0 && (
              <div className="divide-y divide-zinc-800 border-t border-zinc-800 text-xs">
                {admins.map((adm) => (
                  <div
                    key={adm.email || adm.uid}
                    className="py-3 flex items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-zinc-200 font-medium">{adm.email}</p>
                      <p className="font-mono-tabular text-[11px] text-amber-400">
                        {adm.role === 'super_admin' ? 'super_admin' : 'admin'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          `rm-adm-${adm.email || adm.uid}`,
                          () => removeAdminUser(adm.email || adm.uid),
                          'Administrador removido.',
                        )
                      }
                      className="text-zinc-400 hover:text-red-400"
                    >
                      Revogar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
}
