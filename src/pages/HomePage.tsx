import { ArrowRight, CheckCircle2, ExternalLink, Film, Play, Trophy, Vote, X, Youtube } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CountdownTimer, resolveActiveCountdown } from '../components/CountdownTimer';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { YouTubePlayer } from '../components/YouTubePlayer';
import { isSafeHttpUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import { fetchVoterReceipt, getDeviceVoterIdSync } from '../services/votingService';
import type { ChampionshipConfig, Group, Matchup, Participant } from '../types/championship';
import {
  getChampionshipStatusLabel,
  getGroupPublicState,
  getVotingStatusInfo,
  isKnockoutStageUnlocked,
  resolveRegistrationMode,
  useNowTick,
} from '../utils/votingRules';

interface HomePageProps {
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  isPreviewDemo: boolean;
  onSecretTrigger?: () => void;
}

export function HomePage({
  config,
  groups,
  matchups,
  participants,
  isPreviewDemo,
  onSecretTrigger,
}: HomePageProps) {
  const { navigate } = useRouter();
  const [theaterParticipant, setTheaterParticipant] = useState<Participant | null>(null);
  const [votedGroupIds, setVotedGroupIds] = useState<Record<string, boolean>>({});
  const chronoClickCountRef = useRef(0);
  const chronoTimerRef = useRef<number | null>(null);

  const handleChronoHeaderClick = () => {
    chronoClickCountRef.current += 1;
    if (chronoTimerRef.current) window.clearTimeout(chronoTimerRef.current);
    if (chronoClickCountRef.current >= 3) {
      chronoClickCountRef.current = 0;
      onSecretTrigger?.();
      return;
    }
    chronoTimerRef.current = window.setTimeout(() => {
      chronoClickCountRef.current = 0;
    }, 900);
  };

  useEffect(() => {
    if (!theaterParticipant) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTheaterParticipant(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [theaterParticipant]);

  useEffect(() => {
    let active = true;
    async function checkReceipts() {
      if (isPreviewDemo || groups.length === 0) return;
      const voterId = getDeviceVoterIdSync();
      const entries = await Promise.all(
        groups.map(async (g) => {
          const receipt = await fetchVoterReceipt(g.id, voterId);
          return [g.id, Boolean(receipt)] as const;
        }),
      );
      if (!active) return;
      const next: Record<string, boolean> = {};
      for (const [gid, ok] of entries) next[gid] = ok;
      setVotedGroupIds(next);
    }
    void checkReceipts();
    return () => {
      active = false;
    };
  }, [groups, isPreviewDemo]);

  const nowMs = useNowTick(1000);

  const countdown = useMemo(
    () => resolveActiveCountdown(config, groups, matchups, nowMs),
    [config, groups, matchups, nowMs],
  );

  const registrationMode = resolveRegistrationMode(config, nowMs);
  const knockoutUnlocked = isKnockoutStageUnlocked(
    config,
    groups,
    matchups,
    isPreviewDemo,
    nowMs,
  );
  const openGroups = groups.filter(
    (g) => getVotingStatusInfo(g, nowMs).effectiveStatus === 'open',
  );
  const publishedCount = groups.filter(
    (g) => getGroupPublicState(g, isPreviewDemo, nowMs).kind === 'published',
  ).length;
  const votedCount = Object.values(votedGroupIds).filter(Boolean).length;
  const confirmedEditorsCount = participants.filter((p) => !p.isDemo).length;
  const exampleSlotsCount = participants.filter((p) => p.isDemo).length;
  const activeParticipantCount = participants.length || config.totalParticipants;

  const finalMatchup = matchups.find((m) => m.stage === 'final');
  const champion = finalMatchup?.winnerId
    ? participants.find((p) => p.id === finalMatchup.winnerId)
    : undefined;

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

      {/* 2-Column Asymmetric Broadcast Hero + Live Countdown Deck */}
      <section className="relative overflow-hidden border-b border-zinc-800/60 pb-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 studio-grid-hairline opacity-35"
        />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-10 sm:pt-14 space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left Hero Copy */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-6 pr-0 lg:pr-4">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-zinc-400">
                <span className="text-amber-400 font-medium">{config.organizer}</span>
                <span aria-hidden="true" className="text-zinc-700">
                  ·
                </span>
                <span>{config.edition}</span>
                <span aria-hidden="true" className="text-zinc-700">
                  ·
                </span>
                <span className="text-zinc-200">{getChampionshipStatusLabel(config.status)}</span>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-extrabold tracking-tight text-white text-balance leading-[1.03]">
                {config.title} — Campeonato Oficial de Edição
              </h1>

              <p className="text-sm sm:text-base text-zinc-400 leading-relaxed max-w-xl">
                {config.description ||
                  'Escolha o grupo abaixo, assista às edições direto pelo player e registre seu voto em 1 clique — 1 voto por dispositivo em cada chave e confronto do mata-mata.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('/grupos')}
                className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm transition-colors duration-150 whitespace-nowrap"
              >
                <Vote className="w-4 h-4" />
                <span>Escolher Grupo para Votar</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {registrationMode === 'open' && (
                <button
                  type="button"
                  onClick={() => navigate('/inscricao')}
                  className="px-5 py-3 text-sm font-semibold text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-sm transition-colors whitespace-nowrap shrink-0"
                >
                  Inscrever meu Canal
                </button>
              )}

              {config.preRegistrationOpen && (
                <button
                  type="button"
                  onClick={() => navigate('/inscricao?anonovo=1')}
                  className="px-5 py-3 text-sm font-semibold text-amber-300 border border-amber-400/60 bg-amber-400/10 hover:bg-amber-400/20 rounded-sm transition-colors whitespace-nowrap shrink-0"
                >
                  Pré-Inscrição · Ano Novo
                </button>
              )}

              <button
                type="button"
                onClick={() => navigate('/chaveamento')}
                className="px-5 py-3 text-sm font-medium text-zinc-200 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 hover:text-white rounded-sm transition-colors whitespace-nowrap shrink-0"
              >
                {knockoutUnlocked ? 'Chaveamento (1º × 2º)' : 'Chaveamento (Após os Grupos)'}
              </button>

              <button
                type="button"
                onClick={() => navigate('/regulamento')}
                className="px-4 py-3 text-sm font-medium text-zinc-300 border border-zinc-800/80 bg-[#0b0b0e] hover:border-amber-400/50 hover:text-amber-300 rounded-sm transition-colors whitespace-nowrap shrink-0"
              >
                Regulamento
              </button>
            </div>
          </div>

          {/* Right Live Broadcast Countdown & Match Progress Deck */}
          <div className="lg:col-span-5">
            <div className="h-full border border-zinc-800/90 bg-[#0b0b0e] rounded-sm p-6 flex flex-col justify-between gap-6">
              <div className="space-y-1.5 border-b border-zinc-800/80 pb-4">
                <div className="flex items-center justify-between text-[11px] font-mono-tabular text-zinc-500">
                  <button
                    type="button"
                    onClick={handleChronoHeaderClick}
                    className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-amber-300 transition-colors cursor-default"
                  >
                    <Film className="w-3.5 h-3.5 text-amber-400" />
                    <span>CRONÔMETRO OFICIAL</span>
                  </button>
                  <span>@JPEdits00</span>
                </div>
                <p className="text-xs text-zinc-400">
                  {countdown.phase === 'until_start'
                    ? 'Contagem regressiva até o início oficial da votação'
                    : 'Tempo restante da rodada atual de votação'}
                </p>
              </div>

              <CountdownTimer
                targetIso={countdown.targetIso}
                label={countdown.label}
                phase={countdown.phase}
                variant="hero"
                subtitle={
                  countdown.isDefaultCycle
                    ? 'Contagem regressiva automática da rodada (ajustável no painel Admin).'
                    : undefined
                }
              />

              <div className="grid grid-cols-3 border-t border-zinc-800/80 pt-4 text-xs gap-3">
                <div>
                  <p className="text-zinc-500">Grupos abertos</p>
                  <p className="font-mono-tabular text-base font-semibold text-white mt-0.5">
                    {openGroups.length}/{groups.length}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Seus votos</p>
                  <p className="font-mono-tabular text-base font-semibold text-amber-400 mt-0.5">
                    {votedCount}/{groups.length}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Confirmados</p>
                  <p className="font-mono-tabular text-base font-semibold text-white mt-0.5">
                    {confirmedEditorsCount}/{activeParticipantCount}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {champion && (
          <div className="border border-amber-500/40 bg-[#0b0b0e] px-6 py-4 rounded-sm flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <p className="text-[11px] font-mono-tabular text-amber-400">
                  CAMPEÃO OFICIAL · {config.title}
                </p>
                <p className="font-display text-lg font-bold text-white">{champion.name}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/chaveamento')}
              className="px-4 py-2 text-xs font-medium text-zinc-100 border border-zinc-700 hover:border-zinc-500 rounded-sm"
            >
              Ver Chaveamento Completo →
            </button>
          </div>
        )}

        {/* Full-Width 3-Step Flow Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 border border-zinc-800/80 bg-[#0b0b0e] rounded-sm divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80 text-xs">
          <div className="p-5 space-y-1.5">
            <p className="font-mono-tabular text-amber-400/90">01. Inscrição do canal</p>
            <p className="font-display text-sm font-semibold text-white">Envie seu YouTube</p>
            <p className="text-zinc-400 leading-relaxed">
              Editores enviam o canal para verificação e entram substituindo vagas abertas nos grupos.
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <p className="font-mono-tabular text-amber-400/90">02. Sorteio & Votação</p>
            <p className="font-display text-sm font-semibold text-white">1 voto por dispositivo</p>
            <p className="text-zinc-400 leading-relaxed">
              Chaves sorteadas de forma justa. Assista às prévias e vote direto em cada grupo aberto.
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <p className="font-mono-tabular text-amber-400/90">03. Mata-mata cruzado</p>
            <p className="font-display text-sm font-semibold text-white">1º vs 2º até a Final</p>
            <p className="text-zinc-400 leading-relaxed">
              Os 2 primeiros de cada grupo avançam para Oitavas, Quartas, Semis e Grande Final.
            </p>
          </div>
        </div>
        </div>
      </section>

      {/* Partner YouTubers Showcase */}
      {config.partnerYoutubers && config.partnerYoutubers.length > 0 && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-800/80 pb-4">
            <div>
              <p className="text-xs font-mono-tabular uppercase tracking-wider text-amber-400 mb-1">
                Apoio Oficial · Criadores Parceiros
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                YouTubers Parceiros do Camp
              </h2>
            </div>
            <p className="text-xs text-zinc-400">
              Canais parceiros que ajudaram a divulgar e fortalecer esta edição do CAMP JP
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {config.partnerYoutubers.map((partner) => {
              const safeUrl = isSafeHttpUrl(partner.channelUrl) ? partner.channelUrl : '';
              return (
                <div
                  key={partner.id}
                  className="border border-zinc-800/90 bg-[#0b0b0e] hover:border-amber-400/50 rounded-sm p-4 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ParticipantAvatar
                      name={partner.name}
                      channelName={partner.name}
                      avatarUrl={partner.avatarUrl}
                      channelUrl={partner.channelUrl}
                      sizeClass="w-12 h-12"
                    />
                    <div className="min-w-0">
                      <p className="text-[10px] font-mono-tabular text-amber-400 uppercase truncate">
                        {partner.role || 'YouTuber Parceiro'}
                      </p>
                      <h3 className="font-display text-sm font-semibold text-white truncate">
                        {partner.name}
                      </h3>
                    </div>
                  </div>

                  {safeUrl ? (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Abrir canal de ${partner.name}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 border border-zinc-800 bg-[#08080a] hover:border-zinc-500 hover:text-white rounded-sm shrink-0 transition-colors"
                    >
                      <Youtube className="w-3.5 h-3.5 text-red-400" />
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Group Selection Grid with Competitor Previews & Vote Tracking */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div>
            <p className="text-xs font-mono-tabular text-zinc-500 mb-1">
              {openGroups.length} de {groups.length} grupos abertos · {confirmedEditorsCount} confirmados
              {exampleSlotsCount > 0 ? ` · ${exampleSlotsCount} espaços de exemplo` : ''}
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Escolha um grupo e veja quem participa
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => navigate('/chaveamento')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap"
            >
              <span>
                {publishedCount > 0
                  ? `Ver Chaveamento (${publishedCount}/${groups.length})`
                  : 'Ver Chaveamento'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/grupos')}
              className="inline-flex items-center gap-2 text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap"
            >
              <span>Votar em todos na mesma tela</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {groups.map((group, idx) => {
            const pubState = getGroupPublicState(group, isPreviewDemo, nowMs);
            const isOpen = pubState.kind === 'open';
            const isPublished = pubState.kind === 'published';
            const hasVoted = Boolean(votedGroupIds[group.id]);
            const groupMembers = participants
              .filter((p) => p.groupId === group.id)
              .sort((a, b) => a.slotOrder - b.slotOrder);
            const realCount = groupMembers.filter((m) => !m.isDemo).length;

            return (
              <motion.div
                key={group.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: Math.min(idx * 0.03, 0.2) }}
                className={`border bg-[#0b0b0e] rounded-sm flex flex-col justify-between transition-colors ${
                  hasVoted
                    ? 'border-amber-500/45 hover:border-amber-400/70'
                    : isOpen
                      ? 'border-zinc-700/90 hover:border-zinc-500'
                      : 'border-zinc-800/80 hover:border-zinc-600'
                }`}
              >
                <div className="p-5 space-y-4">
                  <div className="flex items-start justify-between border-b border-zinc-800/70 pb-3 gap-2">
                    <div>
                      <p className="text-[10px] font-mono-tabular text-zinc-500 uppercase">
                        Chave {group.letter} · {realCount > 0 ? `${realCount} reais` : 'Exemplo'}
                      </p>
                      <h3 className="font-display text-lg font-bold text-white mt-0.5">
                        {group.name}
                      </h3>
                    </div>
                    {hasVoted ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-400 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Votado</span>
                      </span>
                    ) : (
                      <span
                        className={`text-[11px] font-mono-tabular shrink-0 ${
                          isPublished
                            ? 'text-amber-400 font-medium'
                            : isOpen
                              ? 'text-emerald-400 font-medium'
                              : pubState.kind === 'scheduled'
                                ? 'text-zinc-300'
                                : 'text-zinc-500'
                        }`}
                      >
                        {pubState.label}
                      </span>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {groupMembers.length > 0 ? (
                      groupMembers.map((member) => {
                        const channelTitle = member.channelName?.trim() || member.name;
                        const isExample = member.isDemo;
                        return (
                          <div
                            key={member.id}
                            className={`flex items-center justify-between gap-2.5 text-xs ${
                              isExample ? 'opacity-65' : ''
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ParticipantAvatar
                                name={member.name}
                                channelName={channelTitle}
                                avatarUrl={member.avatarUrl}
                                channelUrl={member.channelUrl}
                                youtubeUrl={member.youtubeUrl}
                                sizeClass="w-8 h-8"
                              />
                              <div className="min-w-0">
                                <p
                                  className={`font-medium truncate ${
                                    isExample ? 'text-zinc-400' : 'text-zinc-100'
                                  }`}
                                >
                                  {member.name}
                                </p>
                                <p className="text-[11px] text-zinc-500 truncate">
                                  {isExample
                                    ? 'Espaço de exemplo'
                                    : channelTitle !== member.name
                                      ? channelTitle
                                      : member.editTitle}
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
                              <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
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
                  <span>
                    {hasVoted
                      ? `Ver ${group.name}`
                      : isOpen
                        ? `Entrar e votar no ${group.name}`
                        : `Abrir ${group.name}`}
                  </span>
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
                {publishedCount > 0
                  ? `${publishedCount}/${groups.length} grupos apurados`
                  : `${openGroups.length}/${groups.length} grupos abertos`}{' '}
                · Voto secreto (1 por dispositivo)
              </p>
              <h2 className="font-display text-xl font-bold text-white">
                Fases do Campeonato
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/chaveamento')}
              className="text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap"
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
                  <span className={stage.status === 'active' ? 'text-amber-400 font-medium' : ''}>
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
