import { ExternalLink, Plus, RefreshCw, RotateCcw, Shuffle, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { resolveVideoThumbnailUrl } from '../../config/constants';
import { useRouter } from '../../context/RouterContext';
import {
  deleteParticipant,
  ensureChampionshipInitialized,
  removeExampleParticipants,
  resetParticipantsToExamples,
} from '../../services/championshipService';
import type { Group, Participant } from '../../types/championship';
import { ParticipantAvatar } from '../ParticipantAvatar';
import type { AdminActionRunner, AdminStatsSummary } from './adminUtils';

interface AdminParticipantsTabProps {
  groups: Group[];
  participants: Participant[];
  stats: AdminStatsSummary;
  isPreviewDemo: boolean;
  busyAction: string | null;
  isDrawing: boolean;
  runAction: AdminActionRunner;
  onSyncAllAvatars: (scope?: 'all' | 'partners') => Promise<void>;
  onTriggerFairDrawPreview: (modeOverride?: 'real_only' | 'all', switchToDrawTab?: boolean) => void;
  onOpenParticipantEditor: (p: Participant) => void;
  onOpenNewParticipantForGroup: (groupId: string) => void;
}

export function AdminParticipantsTab({
  groups,
  participants,
  stats,
  isPreviewDemo,
  busyAction,
  isDrawing,
  runAction,
  onSyncAllAvatars,
  onTriggerFairDrawPreview,
  onOpenParticipantEditor,
  onOpenNewParticipantForGroup,
}: AdminParticipantsTabProps) {
  const { navigate } = useRouter();
  const [searchTerm, setSearchTerm] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grouped' | 'table'>('grouped');
  const [confirmResetExamples, setConfirmResetExamples] = useState(false);

  const filteredParticipants = participants.filter((p) => {
    const matchesGroup = groupFilter === 'all' || p.groupId === groupFilter;
    const term = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !term ||
      p.name.toLowerCase().includes(term) ||
      (p.channelName || '').toLowerCase().includes(term) ||
      p.editTitle.toLowerCase().includes(term);
    return matchesGroup && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <div className="studio-panel px-5 py-4 rounded-sm flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
        <span>
          Toda edição salva aqui atualiza o banco oficial e aparece ao vivo no site. Use{' '}
          <strong className="text-amber-300">Atualizar Fotos Reais</strong> sempre que quiser puxar
          a foto oficial atual de cada canal do YouTube.
        </span>
        <button
          type="button"
          onClick={() => navigate('/grupos')}
          className="min-h-[38px] inline-flex items-center gap-1.5 text-zinc-200 hover:text-white whitespace-nowrap shrink-0"
        >
          <span>Ver página pública de grupos</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Filters & Primary Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar editor, canal ou título..."
            className="w-full sm:w-64 min-h-[42px] px-3.5 py-2 text-xs bg-[#0b0b0e] border border-zinc-800 rounded-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
          />
          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            aria-label="Filtrar por grupo"
            className="min-h-[42px] px-3.5 py-2 text-xs bg-[#0b0b0e] border border-zinc-800 rounded-sm text-zinc-200 focus:outline-none focus:border-zinc-600"
          >
            <option value="all">Todos os grupos</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center p-0.5 border border-zinc-800 bg-[#0b0b0e] rounded-sm text-xs">
            <button
              type="button"
              onClick={() => setViewMode('grouped')}
              className={`min-h-[38px] px-3 py-1.5 rounded-sm transition-colors ${
                viewMode === 'grouped'
                  ? 'bg-zinc-100 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Por Grupo
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`min-h-[38px] px-3 py-1.5 rounded-sm transition-colors ${
                viewMode === 'table'
                  ? 'bg-zinc-100 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Lista Geral
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={isDrawing || Boolean(busyAction)}
            onClick={() => void onSyncAllAvatars('all')}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-zinc-700 hover:border-amber-400/60 bg-[#121216] text-zinc-100 rounded-sm whitespace-nowrap transition-colors disabled:opacity-45"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-amber-400 ${busyAction === 'sync-avatars-all' ? 'animate-spin' : ''}`}
            />
            <span>
              {busyAction === 'sync-avatars-all' ? 'Buscando fotos...' : 'Atualizar Fotos Reais'}
            </span>
          </button>

          <button
            type="button"
            disabled={isDrawing || Boolean(busyAction) || participants.length === 0}
            onClick={() => onTriggerFairDrawPreview('real_only', true)}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm whitespace-nowrap transition-colors"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>Sortear Todos (A–H)</span>
          </button>

          {participants.some((p) => p.isDemo) && participants.some((p) => !p.isDemo) && (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() =>
                void runAction(
                  'clear-examples',
                  async () => {
                    if (isPreviewDemo) {
                      await ensureChampionshipInitialized(false);
                    }
                    await removeExampleParticipants(participants);
                  },
                  'Espaços de exemplo removidos. Apenas competidores reais permaneceram nos grupos.',
                )
              }
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-300 border border-zinc-800 hover:border-zinc-600 hover:text-white rounded-sm whitespace-nowrap transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpar Exemplos ({participants.filter((p) => p.isDemo).length})</span>
            </button>
          )}

          {confirmResetExamples ? (
            <div className="inline-flex items-center gap-1.5 border border-red-900/60 bg-red-950/20 px-2.5 py-1.5 rounded-sm">
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  setConfirmResetExamples(false);
                  void runAction(
                    'reset-examples',
                    async () => {
                      if (isPreviewDemo) {
                        await ensureChampionshipInitialized(false);
                      }
                      await resetParticipantsToExamples(groups);
                    },
                    'Todos os grupos foram restaurados com os espaços de exemplo (Exemplo A1–H4) para grupos vazios.',
                  );
                }}
                className="px-2.5 py-1.5 text-xs font-semibold bg-red-500 hover:bg-red-400 text-white rounded-sm disabled:opacity-40"
              >
                {busyAction === 'reset-examples' ? 'Restaurando...' : 'Confirmar Reset (Exemplos)'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetExamples(false)}
                className="px-2 py-1.5 text-xs text-zinc-400 hover:text-white"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => setConfirmResetExamples(true)}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-300 border border-zinc-800 hover:border-red-800/70 hover:text-red-300 rounded-sm whitespace-nowrap transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurar Exemplos</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onOpenNewParticipantForGroup(groupFilter !== 'all' ? groupFilter : groups[0]?.id || 'a')
            }
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Adicionar Participante</span>
          </button>
        </div>
      </div>

      {searchTerm.toLowerCase().includes('jpedits') && (
        <div className="border border-zinc-700/80 bg-[#121216] px-4 py-2.5 rounded-sm text-xs text-zinc-300 font-mono-tabular">
          @JPEdits00 · Sequência master ativa — boa curadoria nesta edição do CAMP JP.
        </div>
      )}

      {viewMode === 'grouped' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {groups
            .filter((g) => groupFilter === 'all' || g.id === groupFilter)
            .map((g) => {
              const groupMembers = filteredParticipants
                .filter((p) => p.groupId === g.id)
                .sort((a, b) => a.slotOrder - b.slotOrder);
              return (
                <div key={g.id} className="studio-panel rounded-sm p-5 space-y-4">
                  <div className="flex items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
                    <div>
                      <h3 className="font-display text-base font-semibold text-white">{g.name}</h3>
                      <p className="text-[11px] font-mono-tabular text-zinc-500">
                        {groupMembers.length} participante{groupMembers.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenNewParticipantForGroup(g.id)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Adicionar no {g.letter}</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    {groupMembers.map((p) => {
                      const vCount = stats.votesByParticipant.get(p.id) || 0;
                      return (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-3 px-3 py-2.5 bg-[#121216] border border-zinc-800/70 rounded-sm text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ParticipantAvatar
                              name={p.name}
                              channelName={p.channelName}
                              avatarUrl={p.avatarUrl}
                              channelUrl={p.channelUrl}
                              youtubeUrl={p.youtubeUrl}
                              sizeClass="w-9 h-9"
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-zinc-100 truncate">
                                #{p.slotOrder} · {p.name}
                                {p.isDemo && (
                                  <span className="ml-2 text-[10px] font-mono-tabular text-zinc-500 border border-zinc-800 px-1.5 py-0.5 rounded-sm">
                                    Exemplo
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-zinc-500 truncate">
                                {p.channelName || 'Canal não informado'} ·{' '}
                                {p.isDemo
                                  ? 'Espaço de exemplo'
                                  : p.youtubeUrl
                                    ? 'Com vídeo'
                                    : 'Canal confirmado'}{' '}
                                · {vCount} votos
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onOpenParticipantEditor(p)}
                              className="min-h-[36px] px-3 py-1 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              disabled={isPreviewDemo || Boolean(busyAction)}
                              onClick={() =>
                                void runAction(
                                  `del-${p.id}`,
                                  () => deleteParticipant(p.id),
                                  `Participante "${p.name}" removido.`,
                                )
                              }
                              aria-label={`Remover ${p.name}`}
                              className="min-h-[36px] px-2.5 py-1.5 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {groupMembers.length === 0 && (
                      <p className="text-xs text-zinc-500 py-4 text-center">
                        Nenhum participante listado neste grupo.
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      ) : (
        <div className="studio-panel rounded-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800/80 text-zinc-500 bg-[#08080a]">
                <tr>
                  <th className="px-5 py-3 font-medium">Editor & Canal</th>
                  <th className="px-5 py-3 font-medium">Grupo</th>
                  <th className="px-5 py-3 font-medium">Edição</th>
                  <th className="px-5 py-3 font-medium">Mídia</th>
                  <th className="px-5 py-3 font-medium text-right">Votos</th>
                  <th className="px-5 py-3 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {filteredParticipants.map((p) => {
                  const grp = groups.find((g) => g.id === p.groupId);
                  const vCount = stats.votesByParticipant.get(p.id) || 0;
                  const hasThumb = Boolean(resolveVideoThumbnailUrl(p));
                  return (
                    <tr key={p.id} className="hover:bg-[#121216]">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <ParticipantAvatar
                            name={p.name}
                            channelName={p.channelName}
                            avatarUrl={p.avatarUrl}
                            channelUrl={p.channelUrl}
                            youtubeUrl={p.youtubeUrl}
                            sizeClass="w-8 h-8"
                          />
                          <div className="min-w-0">
                            <p className="font-medium text-zinc-100 truncate">{p.name}</p>
                            <p className="text-[11px] text-zinc-500 truncate">
                              {p.channelName || 'Sem canal'} · #{p.slotOrder}
                              {p.isDemo ? ' · Exemplo (grupo vazio)' : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-zinc-300">{grp?.name || p.groupId}</td>
                      <td className="px-5 py-3 text-zinc-300 max-w-[180px] truncate">
                        {p.editTitle}
                      </td>
                      <td className="px-5 py-3 text-zinc-400 whitespace-nowrap">
                        {p.youtubeUrl ? (hasThumb ? 'Vídeo + Thumb' : 'Vídeo') : 'Pendente'}
                      </td>
                      <td className="px-5 py-3 font-mono-tabular text-zinc-200 text-right">
                        {vCount}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenParticipantEditor(p)}
                            className="px-2.5 py-1.5 text-xs text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={isPreviewDemo || Boolean(busyAction)}
                            onClick={() =>
                              void runAction(
                                `del-${p.id}`,
                                () => deleteParticipant(p.id),
                                `Participante "${p.name}" removido.`,
                              )
                            }
                            aria-label={`Remover ${p.name}`}
                            className="p-1.5 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredParticipants.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-zinc-500">
                      Nenhum participante encontrado com esses filtros.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
