import { ArrowRight, CheckCircle2, Play, Vote, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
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

      {/* Editorial Hero */}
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
            {config.title} — Campeonato Oficial de Edição
          </h1>

          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed max-w-2xl">
            Escolha qualquer grupo abaixo para ver os participantes, assistir às edições e registrar
            seu voto. Regra oficial: 1 voto por dispositivo em cada grupo e em cada confronto do
            mata-mata.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => navigate('/grupos')}
              className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm transition-colors duration-150 whitespace-nowrap"
            >
              <Vote className="w-4 h-4" />
              <span>Escolher Grupo para Votar</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/chaveamento')}
              className="px-5 py-3 text-sm font-medium text-zinc-200 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 hover:text-white rounded-sm transition-colors whitespace-nowrap"
            >
              Ver Chaveamento (Oitavas → Final)
            </button>
          </div>
        </div>

        {/* 3-Step Flow */}
        <div className="grid grid-cols-1 sm:grid-cols-3 border border-zinc-800/80 bg-[#0b0b0e] rounded-sm divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80 text-xs">
          <div className="p-5 space-y-1">
            <p className="font-mono-tabular text-zinc-500">01. Escolha o grupo</p>
            <p className="font-display text-sm font-semibold text-white">Prévia dos competidores</p>
            <p className="text-zinc-400">
              Veja quem está em cada um dos 8 grupos (A–H) antes mesmo de entrar na chave.
            </p>
          </div>
          <div className="p-5 space-y-1">
            <p className="font-mono-tabular text-zinc-500">02. Assista e vote</p>
            <p className="font-display text-sm font-semibold text-white">1 voto por dispositivo</p>
            <p className="text-zinc-400">
              Todos os grupos abrem juntos. Você vota em 1 editor por grupo com confirmação direta.
            </p>
          </div>
          <div className="p-5 space-y-1">
            <p className="font-mono-tabular text-zinc-500">03. Chaveamento eliminatório</p>
            <p className="font-display text-sm font-semibold text-white">1º vs 2º até a Final</p>
            <p className="text-zinc-400">
              Os 2 melhores de cada grupo avançam para Oitavas, Quartas, Semifinais e Grande Final.
            </p>
          </div>
        </div>
      </section>

      {/* Group Selection Grid with Rich Competitor Previews */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div>
            <p className="text-xs text-zinc-500 mb-1">
              {openGroups.length} de {groups.length} grupos abertos · {activeParticipantCount}{' '}
              participantes
            </p>
            <h2 className="font-display text-2xl font-semibold text-white">
              Escolha um grupo e veja quem participa
            </h2>
          </div>
          <button
            type="button"
            onClick={() => navigate('/grupos')}
            className="inline-flex items-center gap-2 text-xs font-medium text-zinc-200 hover:text-white transition-colors whitespace-nowrap"
          >
            <span>Votar em todos na mesma tela</span>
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
                      className={`text-[11px] font-mono-tabular ${
                        isOpen ? 'text-zinc-100 font-medium' : 'text-zinc-500'
                      }`}
                    >
                      {isPreviewDemo ? 'Em preparação' : status.label}
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {groupMembers.length > 0 ? (
                      groupMembers.map((member) => {
                        const channelTitle = member.channelName?.trim() || member.name;
                        return (
                          <div
                            key={member.id}
                            className="flex items-center justify-between gap-2.5 text-xs"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ParticipantAvatar
                                name={member.name}
                                channelName={channelTitle}
                                avatarUrl={member.avatarUrl}
                                sizeClass="w-7 h-7"
                              />
                              <div className="min-w-0">
                                <p className="text-zinc-100 font-medium truncate">
                                  {member.name}
                                </p>
                                <p className="text-[11px] text-zinc-500 truncate">
                                  {channelTitle !== member.name ? channelTitle : member.editTitle}
                                </p>
                              </div>
                            </div>

                            {member.youtubeUrl ? (
                              <button
                                type="button"
                                onClick={() => setTheaterParticipant(member)}
                                title={`Assistir ${member.editTitle}`}
                                aria-label={`Assistir prévia de ${member.name}`}
                                className="p-1.5 text-zinc-400 hover:text-white border border-zinc-800/90 hover:border-zinc-600 rounded-sm shrink-0 transition-colors"
                              >
                                <Play className="w-3 h-3" />
                              </button>
                            ) : member.qualified ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                            ) : null}
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-xs text-zinc-500 py-2">Sem participantes cadastrados.</p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => navigate(`/grupos/${group.id}`)}
                  className="w-full px-5 py-3 border-t border-zinc-800/80 bg-[#08080a] hover:bg-[#121216] text-xs font-semibold text-zinc-100 flex items-center justify-between transition-colors"
                >
                  <span>{isOpen ? `Entrar e votar no ${group.name}` : `Abrir ${group.name}`}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* Tournament Progression */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-800/80 pb-5">
            <div>
              <p className="text-xs text-zinc-500 mb-1">
                {publishedCount}/{groups.length} grupos apurados · 1 voto por dispositivo
              </p>
              <h2 className="font-display text-xl font-semibold text-white">
                Fases do Campeonato
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/chaveamento')}
              className="text-xs font-medium text-zinc-200 hover:text-white transition-colors whitespace-nowrap"
            >
              Abrir Chaveamento do Mata-Mata →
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
