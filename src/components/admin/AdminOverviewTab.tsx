import { BarChart2, Clock, ExternalLink, Layers, Lock, Users } from 'lucide-react';
import { useRouter } from '../../context/RouterContext';
import type { Group, Participant, VoteRecord } from '../../types/championship';
import { type AdminStatsSummary, type AdminTab, formatTimestamp } from './adminUtils';

interface AdminOverviewTabProps {
  groups: Group[];
  participants: Participant[];
  votes: VoteRecord[];
  stats: AdminStatsSummary;
  registrationsCount: number;
  pendingRegistrationsCount: number;
  preRegistrationsCount: number;
  onNavigateTab: (tab: AdminTab) => void;
}

export function AdminOverviewTab({
  groups,
  participants,
  votes,
  stats,
  registrationsCount,
  pendingRegistrationsCount,
  preRegistrationsCount,
  onNavigateTab,
}: AdminOverviewTabProps) {
  const { navigate } = useRouter();
  const realCount = participants.filter((p) => !p.isDemo).length;
  const openGroupsCount = groups.filter((g) => g.votingStatus === 'open').length;
  const publishedGroupsCount = groups.filter((g) => g.resultsPublished).length;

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
            Acompanhe votos privados por grupo, status de publicação e atalhos rápidos de operação.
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
          onClick={() => onNavigateTab('registrations')}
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
          <p className="font-display text-sm font-bold text-white">Votação, Cronômetro & Apuração</p>
          <p className="text-zinc-400">
            Agende os 8 grupos juntos, confira o ranking secreto ou publique os classificados.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('participants')}
          className="studio-panel p-4 rounded-sm text-left hover:border-amber-400/50 transition-colors space-y-1.5"
        >
          <div className="flex items-center justify-between text-zinc-300">
            <Layers className="w-4 h-4" />
            <span className="font-mono-tabular">{realCount} reais</span>
          </div>
          <p className="font-display text-sm font-bold text-white">Participantes & Fotos Reais</p>
          <p className="text-zinc-400">
            Atualize todas as fotos de canal no YouTube com 1 clique ou edite vídeos dos editores.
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
              Contagem real apurada diretamente da coleção de votos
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
            Últimos {Math.min(15, votes.length)} registros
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
                        {v.voterId.slice(0, 12)}…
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
