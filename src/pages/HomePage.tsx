import { ArrowRight, CheckCircle2, Play, Vote, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { YouTubePlayer } from '../components/YouTubePlayer';
import { useRouter } from '../context/RouterContext';
import type { ChampionshipConfig, Group, Participant } from '../types/championship';
import { getChampionshipStatusLabel, getVotingStatusInfo } from '../utils/votingRules';

interface HomePageProps {
  config: ChampionshipConfig;
  groups: Group[];
  participants: Participant[];
  isPreviewDemo: boolean;
}

export function HomePage({ config, groups, participants, isPreviewDemo }: HomePageProps) {
  const { navigate } = useRouter();
  const [theaterParticipant, setTheaterParticipant] = useState<Participant | null>(null);

  useEffect(() => {
    if (!theaterParticipant) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTheaterParticipant(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [theaterParticipant]);

  const openGroups = groups.filter(
    (g) => getVotingStatusInfo(g).effectiveStatus === 'open',
  );
  const publishedCount = groups.filter((g) => g.resultsPublished).length;
  const activeParticipantCount = participants.length || config.totalParticipants;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-16"
    >
      {isPreviewDemo && (
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
          <div className="border border-zinc-700 bg-[#0b0b0e] px-5 py-4 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-zinc-300">
            <p>
              Para liberar a votação oficial para o público, acesse o{' '}
              <span className="text-white font-medium">Admin</span> e clique em{' '}
              <span className="text-white font-medium">Ativar Campeonato Agora</span>.
            </p>
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="px-4 py-2 text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              Ativar no Admin
            </button>
          </div>
        </div>
      )}

      {/* Clean Hero Section */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 sm:pt-14 space-y-10">
        <div className="max-w-3xl space-y-6">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="text-zinc-200 font-medium">{config.organizer}</span>
            <span aria-hidden="true">·</span>
            <span>{config.edition}</span>
            <span aria-hidden="true">·</span>
            <span>{getChampionshipStatusLabel(config.status)}</span>
          </div>

          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white text-balance leading-[1.08]">
            {config.title} — Campeonato de Edição
          </h1>

          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
            Escolha um grupo abaixo, assista às edições enviadas e vote no seu favorito (1 voto por
            grupo e por confronto no mata-mata).
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => navigate('/grupos')}
              className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm transition-colors duration-150 whitespace-nowrap"
            >
              <Vote className="w-4 h-4" />
              <span>Votar nos Grupos</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/chaveamento')}
              className="px-5 py-3 text-sm font-medium text-zinc-200 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 hover:text-white rounded-sm transition-colors whitespace-nowrap"
            >
              Ver Mata-Mata
            </button>

            <button
              type="button"
              onClick={() => navigate('/resultados')}
              className="px-4 py-3 text-sm font-medium text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
            >
              Resultados
            </button>
          </div>
        </div>

        {/* Simple 3-step How Voting Works Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 border border-zinc-800/80 bg-[#0b0b0e] rounded-sm divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80 text-xs">
          <div className="p-5 space-y-1">
            <p className="font-mono-tabular text-zinc-500">PASSO 01</p>
            <p className="font-display text-sm font-semibold text-white">Escolha um grupo</p>
            <p className="text-zinc-400">Todos os 8 grupos (A–H) estão listados logo abaixo.</p>
          </div>
          <div className="p-5 space-y-1">
            <p className="font-mono-tabular text-zinc-500">PASSO 02</p>
            <p className="font-display text-sm font-semibold text-white">Assista e vote</p>
            <p className="text-zinc-400">Clique em Votar na melhor edição (1 voto por grupo).</p>
          </div>
          <div className="p-5 space-y-1">
            <p className="font-mono-tabular text-zinc-500">PASSO 03</p>
            <p className="font-display text-sm font-semibold text-white">Fases eliminatórias</p>
            <p className="text-zinc-400">
              Os melhores avançam para Oitavas, Quartas, Semis e Final.
            </p>
          </div>
        </div>
      </section>

      {/* All 8 Groups Direct Entry Grid */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div>
            <p className="text-xs text-zinc-500 mb-1">
              {openGroups.length} de {groups.length} grupos abertos · {activeParticipantCount}{' '}
              participantes
            </p>
            <h2 className="font-display text-2xl font-semibold text-white">
              Escolha um grupo para votar
            </h2>
          </div>
          <button
            type="button"
            onClick={() => navigate('/grupos')}
            className="inline-flex items-center gap-2 text-xs font-medium text-zinc-200 hover:text-white transition-colors"
          >
            <span>Ver todos os vídeos em uma página</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {groups.map((group, idx) => {
            const status = getVotingStatusInfo(group);
            const isOpen = status.effectiveStatus === 'open' && !isPreviewDemo;
            const groupMembers = participants
              .filter((p) => p.groupId === group.id)
              .sort((a, b) => a.slotOrder - b.slotOrder);

            return (
              <motion.div
                key={group.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: Math.min(idx * 0.03, 0.2) }}
                className="border border-zinc-800/80 bg-[#0b0b0e] hover:border-zinc-600 rounded-sm flex flex-col justify-between transition-colors"
              >
                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-zinc-800/70 pb-3">
                    <h3 className="font-display text-lg font-semibold text-white">{group.name}</h3>
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] ${
                        isOpen ? 'text-zinc-100 font-medium' : 'text-zinc-500'
                      }`}
                    >
                      {isOpen && (
                        <span className="w-1.5 h-1.5 rounded-full bg-zinc-100 animate-pulse" />
                      )}
                      {isPreviewDemo ? 'Em preparação' : status.label}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {groupMembers.length > 0 ? (
                      groupMembers.map((member) => (
                        <div
                          key={member.id}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-zinc-300 truncate">
                            {member.slotOrder}. {member.name}
                          </span>
                          {member.youtubeUrl ? (
                            <button
                              type="button"
                              onClick={() => setTheaterParticipant(member)}
                              title={`Assistir ${member.editTitle}`}
                              className="text-zinc-500 hover:text-white shrink-0"
                            >
                              <Play className="w-3 h-3" />
                            </button>
                          ) : member.qualified ? (
                            <CheckCircle2 className="w-3 h-3 text-zinc-300 shrink-0" />
                          ) : null}
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-zinc-500">Sem participantes cadastrados.</p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => navigate(`/grupos/${group.id}`)}
                  className="w-full px-5 py-3 border-t border-zinc-800/80 bg-[#08080a] hover:bg-[#121216] text-xs font-semibold text-zinc-100 flex items-center justify-between transition-colors"
                >
                  <span>{isOpen ? `Entrar e votar no ${group.name}` : `Ver ${group.name}`}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* Compact Stage Progression */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-800/80 pb-5">
            <div>
              <p className="text-xs text-zinc-500 mb-1">
                {publishedCount}/{groups.length} grupos apurados · 1 voto por confronto
              </p>
              <h2 className="font-display text-xl font-semibold text-white">
                Fases do Campeonato
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/chaveamento')}
              className="text-xs font-medium text-zinc-200 hover:text-white transition-colors"
            >
              Abrir Mata-Mata (Oitavas → Final) →
            </button>
          </div>

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 gap-6 ${
              config.stageHistory.length >= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-3'
            }`}
          >
            {config.stageHistory.map((stage, idx) => (
              <div
                key={stage.id}
                className="space-y-1.5 border-t border-zinc-800/70 pt-4 sm:border-t-0 sm:pt-0"
              >
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span className="font-mono-tabular">
                    0{idx + 1}. {stage.dateLabel}
                  </span>
                  <span className={stage.status === 'active' ? 'text-zinc-200 font-medium' : ''}>
                    {stage.status === 'active'
                      ? 'Ativa'
                      : stage.status === 'completed'
                        ? 'Concluída'
                        : 'Em breve'}
                  </span>
                </div>
                <h3 className="font-display text-sm font-semibold text-white">{stage.name}</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">{stage.summary}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Theater Video Player Modal */}
      {theaterParticipant && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8"
        >
          <div className="w-full max-w-4xl border border-zinc-800 bg-[#0b0b0e] rounded-sm overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
              <div className="min-w-0">
                <p className="text-xs text-zinc-400">
                  {theaterParticipant.name}
                  {theaterParticipant.channelName ? ` · ${theaterParticipant.channelName}` : ''}
                </p>
                <h3 className="font-display text-base font-semibold text-white truncate">
                  {theaterParticipant.editTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTheaterParticipant(null)}
                aria-label="Fechar reprodutor"
                className="p-2 text-zinc-400 hover:text-white rounded-sm"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 sm:p-6">
              <YouTubePlayer
                youtubeUrl={theaterParticipant.youtubeUrl}
                title={theaterParticipant.editTitle}
                participantName={theaterParticipant.name}
              />
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
