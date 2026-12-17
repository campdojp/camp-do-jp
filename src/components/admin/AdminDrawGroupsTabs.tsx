import { CheckCircle2, Dices, Plus, Shuffle, Sparkles, Trash2 } from 'lucide-react';
import {
  applyGroupDrawAssignments,
  deleteGroup,
  ensureChampionshipInitialized,
  removeExampleParticipants,
} from '../../services/championshipService';
import type { Group, Participant, RegistrationRecord } from '../../types/championship';
import { ParticipantAvatar } from '../ParticipantAvatar';
import type { AdminActionRunner } from './adminUtils';

interface AdminDrawTabProps {
  groups: Group[];
  participants: Participant[];
  registrations: RegistrationRecord[];
  isPreviewDemo: boolean;
  slotsPerGroup?: number;
  busyAction: string | null;
  runAction: AdminActionRunner;
  drawMode: 'real_only' | 'all';
  setDrawMode: (mode: 'real_only' | 'all') => void;
  drawSource: 'participants' | 'approved_waiting';
  setDrawSource: (source: 'participants' | 'approved_waiting') => void;
  drawDraft: Array<{ group: Group; members: Participant[] }> | null;
  drawRemovedIds: string[];
  drawSeed: string;
  isDrawing: boolean;
  onTriggerFairDrawPreview: (modeOverride?: 'real_only' | 'all', switchToDrawTab?: boolean) => void;
  onOpenDramaticDrawStage: (sourceOverride?: 'participants' | 'approved_waiting') => void;
}

export function AdminDrawTab({
  groups,
  participants,
  registrations,
  isPreviewDemo,
  slotsPerGroup = 4,
  busyAction,
  runAction,
  drawMode,
  setDrawMode,
  drawSource,
  setDrawSource,
  drawDraft,
  drawRemovedIds,
  drawSeed,
  isDrawing,
  onTriggerFairDrawPreview,
  onOpenDramaticDrawStage,
}: AdminDrawTabProps) {
  const realEditors = participants.filter((p) => !p.isDemo);
  const exampleSlots = participants.filter((p) => p.isDemo);
  const approvedWaiting = registrations.filter(
    (r) => r.status === 'approved' && !r.assignedGroupId,
  );

  return (
    <div className="space-y-6">
      <div className="studio-panel p-6 rounded-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <Dices className="w-4 h-4" />
              <span>Sorteio Aleatório & Justo · Palco ao Vivo p/ Anúncio no Canal</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              Sorteio Oficial dos Grupos (A–H · {Math.max(4, slotsPerGroup)} por grupo)
            </h2>
            <p className="text-xs text-zinc-400 max-w-2xl leading-relaxed">
              Use o <span className="text-amber-300 font-medium">Palco Dramático</span> para revelar
              1 por 1 com roleta e som para anunciar no canal @JPEdits00, ou gere o sorteio
              instantâneo usando <span className="text-zinc-200">crypto.getRandomValues()</span>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={
                Boolean(busyAction) ||
                (drawSource === 'approved_waiting'
                  ? approvedWaiting.length === 0
                  : participants.length === 0)
              }
              onClick={() => onOpenDramaticDrawStage(drawSource)}
              className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              <span>Abrir Palco de Sorteio Dramático (Live)</span>
            </button>

            {drawSource === 'participants' && (
              <button
                type="button"
                disabled={isDrawing || Boolean(busyAction) || participants.length === 0}
                onClick={() => onTriggerFairDrawPreview()}
                className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border border-zinc-700 hover:border-zinc-500 bg-[#121216] disabled:opacity-45 text-zinc-100 rounded-sm transition-colors"
              >
                <Shuffle className={`w-4 h-4 ${isDrawing ? 'animate-spin' : ''}`} />
                <span>
                  {isDrawing
                    ? 'Sorteando...'
                    : drawDraft
                      ? 'Prévia Instantânea Novamente'
                      : 'Prévia Instantânea'}
                </span>
              </button>
            )}

            {drawDraft && drawSource === 'participants' && (
              <button
                type="button"
                disabled={isDrawing || Boolean(busyAction)}
                onClick={() => {
                  const assignments: Array<{
                    participantId: string;
                    groupId: string;
                    slotOrder: number;
                  }> = [];
                  for (const bucket of drawDraft) {
                    bucket.members.forEach((member, idx) => {
                      assignments.push({
                        participantId: member.id,
                        groupId: bucket.group.id,
                        slotOrder: idx + 1,
                      });
                    });
                  }
                  void runAction(
                    'save-group-draw',
                    async () => {
                      if (isPreviewDemo) {
                        await ensureChampionshipInitialized(true);
                      }
                      await applyGroupDrawAssignments(assignments, participants);
                      if (drawRemovedIds.length > 0) {
                        const toRemove = participants.filter((p) => drawRemovedIds.includes(p.id));
                        if (toRemove.length > 0) {
                          await removeExampleParticipants(toRemove);
                        }
                      }
                    },
                    `Sorteio (${drawSeed}) salvo e publicado ao vivo nos 8 grupos!`,
                  );
                }}
                className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-zinc-100 hover:bg-white disabled:opacity-45 text-zinc-950 rounded-sm transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {busyAction === 'save-group-draw'
                    ? 'Salvando sorteio...'
                    : 'Salvar Sorteio no Banco'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Draw Source Selector */}
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-zinc-400">Quem será sorteado:</span>
            <button
              type="button"
              onClick={() => setDrawSource('approved_waiting')}
              className={`min-h-[38px] px-3 py-1.5 rounded-sm border transition-colors ${
                drawSource === 'approved_waiting'
                  ? 'bg-amber-400 border-amber-400 text-zinc-950 font-semibold'
                  : 'border-zinc-800 bg-[#121216] text-zinc-300 hover:text-white'
              }`}
            >
              Aprovados s/ Grupo (Anúncio) · {approvedWaiting.length}
            </button>
            <button
              type="button"
              onClick={() => setDrawSource('participants')}
              className={`min-h-[38px] px-3 py-1.5 rounded-sm border transition-colors ${
                drawSource === 'participants'
                  ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                  : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-white'
              }`}
            >
              Participantes Atuais dos Grupos ({realEditors.length} reais)
            </button>
          </div>

          {drawSource === 'participants' && (
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-zinc-400">Modo:</span>
                <button
                  type="button"
                  onClick={() => setDrawMode('real_only')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-sm border transition-colors ${
                    drawMode === 'real_only'
                      ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                      : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-white'
                  }`}
                >
                  Sortear editores reais ({realEditors.length}) · Exemplos só nos vazios (
                  {exampleSlots.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDrawMode('all')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-sm border transition-colors ${
                    drawMode === 'all'
                      ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                      : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-white'
                  }`}
                >
                  Embaralhar tudo ({participants.length})
                </button>
              </div>

              {drawSeed && (
                <div className="font-mono-tabular text-[11px] text-amber-400 border border-amber-500/40 bg-[#121216] px-3 py-1.5 rounded-sm">
                  Semente de auditoria: {drawSeed}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Preview Board */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {(drawDraft
          ? drawDraft
          : groups.map((g) => ({
              group: g,
              members: participants
                .filter((p) => p.groupId === g.id)
                .sort((a, b) => a.slotOrder - b.slotOrder),
            }))
        ).map(({ group, members }) => (
          <div
            key={group.id}
            className={`studio-panel rounded-sm p-4 space-y-3 transition-colors ${
              drawDraft ? 'border-amber-500/40' : ''
            }`}
          >
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2.5">
              <h3 className="font-display text-sm font-bold text-white">{group.name}</h3>
              <span className="font-mono-tabular text-[11px] text-zinc-500">
                {members.filter((m) => !m.isDemo).length} reais · {members.length} total
              </span>
            </div>

            <div className="space-y-2">
              {members.map((m, idx) => (
                <div
                  key={m.id}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-sm border text-xs ${
                    m.isDemo
                      ? 'border-dashed border-zinc-800/80 bg-[#08080a] text-zinc-500'
                      : 'border-zinc-800 bg-[#121216] text-zinc-100'
                  }`}
                >
                  <span className="font-mono-tabular text-[10px] text-zinc-500 w-4 shrink-0">
                    #{idx + 1}
                  </span>
                  <ParticipantAvatar
                    name={m.name}
                    channelName={m.channelName}
                    avatarUrl={m.avatarUrl}
                    channelUrl={m.channelUrl}
                    youtubeUrl={m.youtubeUrl}
                    sizeClass="w-6 h-6"
                  />
                  <span className="truncate flex-1">{m.name}</span>
                  {m.isDemo && (
                    <span className="text-[10px] font-mono-tabular text-zinc-600 shrink-0">
                      Exemplo
                    </span>
                  )}
                </div>
              ))}
              {members.length === 0 && (
                <p className="text-xs text-zinc-600 py-2 text-center">Grupo vazio</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface AdminGroupsTabProps {
  groups: Group[];
  participants: Participant[];
  isPreviewDemo: boolean;
  slotsPerGroup?: number;
  busyAction: string | null;
  isDrawing: boolean;
  runAction: AdminActionRunner;
  onTriggerFairDrawPreview: (modeOverride?: 'real_only' | 'all', switchToDrawTab?: boolean) => void;
  onOpenParticipantEditor: (p: Participant) => void;
  onOpenGroupModal: (group: Group) => void;
}

export function AdminGroupsTab({
  groups,
  participants,
  isPreviewDemo,
  slotsPerGroup = 4,
  busyAction,
  isDrawing,
  runAction,
  onTriggerFairDrawPreview,
  onOpenParticipantEditor,
  onOpenGroupModal,
}: AdminGroupsTabProps) {
  return (
    <div className="space-y-6">
      <div className="studio-panel p-5 rounded-sm flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-white">Gerenciar Chaves e Grupos</h2>
          <p className="text-xs text-zinc-400">
            Organize as chaves ({Math.max(4, slotsPerGroup)} competidores por grupo), defina quantos
            classificam ou edite cada participante.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isDrawing || Boolean(busyAction) || participants.length === 0}
            onClick={() => onTriggerFairDrawPreview('real_only', true)}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-zinc-950 rounded-sm"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>Sortear Todos nos Grupos</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const nextOrder = groups.length + 1;
              const letter = String.fromCharCode(64 + Math.min(26, nextOrder));
              onOpenGroupModal({
                id: `g_${Date.now()}`,
                letter,
                name: `Grupo ${letter}`,
                order: nextOrder,
                votingStatus: 'scheduled',
                votingOpensAt: '',
                votingClosesAt: '',
                allowVoteChange: false,
                resultsPublished: false,
                qualifiedCount: 2,
              });
            }}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Grupo</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {groups.map((g) => {
          const members = participants
            .filter((p) => p.groupId === g.id)
            .sort((a, b) => a.slotOrder - b.slotOrder);
          return (
            <div key={g.id} className="studio-panel rounded-sm p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
                <div>
                  <p className="text-[11px] font-mono-tabular text-zinc-500">
                    Ordem #{g.order} · Chave {g.letter} · Classifica {g.qualifiedCount}
                  </p>
                  <h3 className="font-display text-lg font-semibold text-white">{g.name}</h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenGroupModal(g)}
                    className="min-h-[36px] px-3 py-1.5 text-xs text-zinc-200 border border-zinc-700 hover:border-zinc-500 rounded-sm"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    disabled={isPreviewDemo || Boolean(busyAction)}
                    onClick={() =>
                      void runAction(`del-grp-${g.id}`, () => deleteGroup(g.id), `${g.name} removido.`)
                    }
                    aria-label={`Excluir ${g.name}`}
                    className="min-h-[36px] px-2.5 py-1.5 text-zinc-400 hover:text-red-400 border border-zinc-800 rounded-sm disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {members.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 bg-[#121216] border border-zinc-800/70 rounded-sm text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ParticipantAvatar
                        name={m.name}
                        channelName={m.channelName}
                        avatarUrl={m.avatarUrl}
                        channelUrl={m.channelUrl}
                        youtubeUrl={m.youtubeUrl}
                        sizeClass="w-6 h-6"
                      />
                      <span className="font-mono-tabular text-zinc-500">#{m.slotOrder}</span>
                      <span className="text-zinc-100 truncate">{m.name}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenParticipantEditor(m)}
                      className="text-zinc-400 hover:text-white shrink-0"
                    >
                      Editar
                    </button>
                  </div>
                ))}
                {members.length === 0 && (
                  <p className="text-xs text-zinc-500 py-3">Nenhum participante neste grupo.</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
