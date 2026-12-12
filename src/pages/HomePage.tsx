import {
  ArrowRight,
  CheckCircle2,
  Crown,
  ExternalLink,
  Film,
  Lock,
  Play,
  ShieldCheck,
  Sparkles,
  Trophy,
  Vote,
  X,
  Youtube,
} from 'lucide-react';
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
  resolvePreRegistrationSlots,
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
  const [groupFilterTab, setGroupFilterTab] = useState<'all' | 'open' | 'pending'>('all');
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
  const preRegSlots = resolvePreRegistrationSlots(config, nowMs);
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

  const organizerPartners = (config.partnerYoutubers || []).filter((p) => Boolean(p.isOrganizer));
  const regularPartners = (config.partnerYoutubers || []).filter((p) => !p.isOrganizer);

  const phaseHeadline = useMemo(() => {
    if (champion) {
      return {
        tag: 'Edição Concluída',
        summary: `${champion.name} conquistou o título oficial desta temporada.`,
      };
    }
    if (knockoutUnlocked) {
      return {
        tag: 'Mata-Mata em Andamento',
        summary: 'Os dois melhores de cada grupo agora duelam no cruzamento 1º × 2º.',
      };
    }
    if (openGroups.length > 0) {
      return {
        tag: `Votação Aberta · ${openGroups.length} ${openGroups.length === 1 ? 'grupo ativo' : 'grupos ativos'}`,
        summary: 'Assista às edições direto no player e vote no seu favorito de cada chave.',
      };
    }
    if (registrationMode === 'open') {
      return {
        tag: 'Inscrições Abertas',
        summary: 'Editores podem enviar o canal do YouTube para preencher as vagas nos grupos.',
      };
    }
    return {
      tag: getChampionshipStatusLabel(config.status),
      summary: 'Acompanhe o cronômetro oficial e explore os grupos desta edição.',
    };
  }, [champion, knockoutUnlocked, openGroups.length, registrationMode, config.status]);

  const displayedGroups = useMemo(() => {
    if (groupFilterTab === 'open') {
      return groups.filter((g) => getGroupPublicState(g, isPreviewDemo, nowMs).kind === 'open');
    }
    if (groupFilterTab === 'pending') {
      return groups.filter(
        (g) =>
          !votedGroupIds[g.id] && getGroupPublicState(g, isPreviewDemo, nowMs).kind === 'open',
      );
    }
    return groups;
  }, [groups, groupFilterTab, isPreviewDemo, nowMs, votedGroupIds]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-14 sm:space-y-20"
    >
      {isPreviewDemo && (
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
          <div className="border border-zinc-700 bg-[#0b0b0e] px-5 py-4 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-zinc-300">
            <p>
              Modo demonstração: acesse o <span className="text-white font-semibold">Admin</span> e
              clique em <span className="text-white font-semibold">Ativar Campeonato Agora</span>{' '}
              para liberar a votação pública.
            </p>
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="px-4 py-2.5 min-h-[44px] text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 rounded-sm whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              Ativar no Admin
            </button>
          </div>
        </div>
      )}

      {/* 1. Asymmetric Broadcast Hero + Live Status Deck */}
      <section className="relative overflow-hidden border-b border-zinc-800/70 pb-12 sm:pb-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 studio-grid-hairline opacity-35"
        />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
            {/* Left Broadcast Proposition */}
            <div className="lg:col-span-7 flex flex-col justify-between space-y-7">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  <span className="text-amber-400 font-semibold">{config.organizer}</span>
                  <span aria-hidden="true" className="text-zinc-700">
                    ·
                  </span>
                  <span>{config.edition}</span>
                  <span aria-hidden="true" className="text-zinc-700">
                    ·
                  </span>
                  <span className="text-zinc-200 font-medium">{phaseHeadline.tag}</span>
                </div>

                <h1 className="font-display text-3xl sm:text-5xl lg:text-[3.35rem] font-extrabold tracking-tight text-white text-balance leading-[1.04]">
                  {config.title} — Campeonato Oficial de Edição
                </h1>

                <p className="text-sm sm:text-base text-zinc-300 leading-relaxed max-w-xl">
                  {config.description ||
                    'Editores competem em 8 grupos eliminatórios com votações abertas ao público e transmissão oficial no YouTube.'}
                </p>

                {/* Plain-language Status + Secret Vote Explanation */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
                  <div className="border border-zinc-800/80 bg-[#0b0b0e]/90 px-4 py-3 rounded-sm space-y-1">
                    <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                      Fase Atual
                    </p>
                    <p className="text-zinc-200 leading-relaxed">{phaseHeadline.summary}</p>
                  </div>
                  <div className="border border-zinc-800/80 bg-[#0b0b0e]/90 px-4 py-3 rounded-sm space-y-1">
                    <p className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] uppercase tracking-wider text-zinc-300">
                      <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                      <span>Votação 100% Secreta</span>
                    </p>
                    <p className="text-zinc-400 leading-relaxed">
                      1 voto por dispositivo. Os totais não aparecem ao vivo e só abrem na apuração oficial.
                    </p>
                  </div>
                </div>
              </div>

              {/* Mobile-First + Desktop CTA Hierarchy */}
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => navigate('/grupos')}
                  className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 min-h-[48px] text-sm font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors duration-150 whitespace-nowrap shrink-0"
                >
                  <Vote className="w-4 h-4 shrink-0" />
                  <span>Votar nos Grupos (A–H)</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5">
                  {registrationMode === 'open' && (
                    <button
                      type="button"
                      onClick={() => navigate('/inscricao')}
                      className="col-span-2 sm:col-span-1 px-4 py-3 min-h-[46px] text-xs sm:text-sm font-semibold text-zinc-950 bg-zinc-100 hover:bg-white rounded-sm transition-colors whitespace-nowrap shrink-0"
                    >
                      Inscrever Canal
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => navigate('/chaveamento')}
                    className="px-4 py-3 min-h-[46px] text-xs sm:text-sm font-medium text-zinc-200 border border-zinc-800 bg-[#0b0b0e] hover:border-zinc-500 hover:text-white rounded-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    {knockoutUnlocked ? 'Mata-Mata (1º × 2º)' : 'Chaveamento'}
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/regulamento')}
                    className="px-4 py-3 min-h-[46px] text-xs sm:text-sm font-medium text-zinc-300 border border-zinc-800 bg-[#0b0b0e] hover:border-amber-400/50 hover:text-amber-300 rounded-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    Regulamento
                  </button>
                </div>
              </div>
            </div>

            {/* Right Live Official Countdown & Participation Telemetry */}
            <div className="lg:col-span-5">
              <div className="h-full studio-panel rounded-sm p-5 sm:p-6 flex flex-col justify-between gap-6">
                <div className="space-y-1.5 border-b border-zinc-800/80 pb-4">
                  <div className="flex items-center justify-between text-[11px] font-mono-tabular text-zinc-400">
                    <button
                      type="button"
                      onClick={handleChronoHeaderClick}
                      className="inline-flex items-center gap-1.5 text-zinc-200 hover:text-amber-300 transition-colors cursor-default"
                    >
                      <Film className="w-3.5 h-3.5 text-amber-400" />
                      <span>CRONÔMETRO OFICIAL</span>
                    </button>
                    <span>@JPEdits00</span>
                  </div>
                  <p className="text-xs text-zinc-400">
                    {countdown.phase === 'until_start'
                      ? 'Contagem regressiva para abertura da votação'
                      : 'Prazo restante da rodada em andamento'}
                  </p>
                </div>

                <CountdownTimer
                  targetIso={countdown.targetIso}
                  label={countdown.label}
                  phase={countdown.phase}
                  variant="hero"
                  subtitle={
                    countdown.isDefaultCycle
                      ? 'Sincronizado automaticamente com as datas da edição.'
                      : undefined
                  }
                />

                <div className="grid grid-cols-3 border-t border-zinc-800/80 pt-4 text-xs gap-3">
                  <div>
                    <p className="text-zinc-500">Grupos abertos</p>
                    <p className="font-mono-tabular text-base sm:text-lg font-bold text-white mt-0.5">
                      {openGroups.length}/{groups.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Seus votos</p>
                    <p className="font-mono-tabular text-base sm:text-lg font-bold text-amber-400 mt-0.5">
                      {votedCount}/{groups.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Editores</p>
                    <p className="font-mono-tabular text-base sm:text-lg font-bold text-white mt-0.5">
                      {confirmedEditorsCount}/{activeParticipantCount}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {champion && (
            <div className="studio-panel-accent px-6 py-4 rounded-sm flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <p className="text-[11px] font-mono-tabular text-amber-400 uppercase">
                    Campeão Oficial · {config.title}
                  </p>
                  <p className="font-display text-lg font-bold text-white">{champion.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/chaveamento')}
                className="px-4 py-2.5 min-h-[44px] text-xs font-semibold text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-sm whitespace-nowrap shrink-0"
              >
                Ver Chaveamento Completo →
              </button>
            </div>
          )}

          {/* Clear "Como Funciona" Interactive Step Strip */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono-tabular uppercase tracking-wider text-zinc-400">
                Como funciona o campeonato em 3 passos
              </span>
              <button
                type="button"
                onClick={() => navigate('/regulamento')}
                className="text-amber-400 hover:text-amber-300 font-medium whitespace-nowrap"
              >
                Ler regras completas →
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 border border-zinc-800/80 bg-[#0b0b0e] rounded-sm divide-y md:divide-y-0 md:divide-x divide-zinc-800/80 text-xs">
              <div className="p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular text-amber-400 font-semibold">01 · INSCRIÇÃO</span>
                  <ShieldCheck className="w-4 h-4 text-zinc-500" />
                </div>
                <h2 className="font-display text-sm font-bold text-white">
                  Envie seu canal do YouTube
                </h2>
                <p className="text-zinc-400 leading-relaxed">
                  Aprovamos os canais inscritos, puxamos o perfil oficial e sorteamos as vagas nos 8 grupos (A–H).
                </p>
              </div>
              <div className="p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular text-amber-400 font-semibold">02 · FASE DE GRUPOS</span>
                  <Vote className="w-4 h-4 text-zinc-500" />
                </div>
                <h2 className="font-display text-sm font-bold text-white">
                  Assista e dê 1 voto por chave
                </h2>
                <p className="text-zinc-400 leading-relaxed">
                  Os votos ficam em sigilo até o organizador encerrar e publicar a apuração oficial de cada grupo.
                </p>
              </div>
              <div className="p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular text-amber-400 font-semibold">03 · MATA-MATA 1º × 2º</span>
                  <Trophy className="w-4 h-4 text-zinc-500" />
                </div>
                <h2 className="font-display text-sm font-bold text-white">
                  Oitavas até a Grande Final
                </h2>
                <p className="text-zinc-400 leading-relaxed">
                  Os 2 melhores de cada grupo avançam cruzando 1º contra 2º (ex: 1º A × 2º B) até definir o campeão.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Optional Discreet Ano Novo Pre-Registration Spotlight (hidden when Admin enables Focus on Voting) */}
      {!config.preRegistrationHidden && (preRegSlots.open || preRegSlots.hasFutureSchedule) && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="studio-panel-accent rounded-sm p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-amber-300 font-semibold">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>Pré-Inscrição · Edição de Ano Novo</span>
              </p>
              <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                {config.preRegistrationTitle || 'Garanta prioridade na próxima edição'}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-300 max-w-2xl">
                {preRegSlots.open
                  ? preRegSlots.limit > 0
                    ? `${preRegSlots.count} de ${preRegSlots.limit} vagas confirmadas até agora. Quem ainda não participou desta edição entra na fila de prioridade.`
                    : 'Lista antecipada aberta com prioridade para novos editores.'
                  : 'Abertura automática agendada no calendário oficial. Acompanhe os horários na página de inscrição.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/inscricao?anonovo=1')}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap shrink-0 transition-colors"
            >
              <span>Ver Pré-Inscrição</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* 2. Organizer Spotlight (@JPEdits00) & Partner YouTubers Showcase */}
      {config.partnerYoutubers && config.partnerYoutubers.length > 0 && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-zinc-800/80 pb-4">
            <div>
              <p className="text-xs font-mono-tabular uppercase tracking-wider text-amber-400 mb-1">
                {organizerPartners.length > 0
                  ? 'Organização Oficial & Apoio'
                  : 'Apoio Oficial · Criadores Parceiros'}
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                {organizerPartners.length > 0
                  ? 'Quem organiza e fortalece o CAMP JP'
                  : 'YouTubers Parceiros do Camp'}
              </h2>
            </div>
            <p className="text-xs text-zinc-400">
              Visite o canal oficial do organizador e os canais parceiros
            </p>
          </div>

          {organizerPartners.length > 0 && (
            <div className="grid grid-cols-1 gap-4">
              {organizerPartners.map((org) => {
                const safeUrl = isSafeHttpUrl(org.channelUrl) ? org.channelUrl : '';
                return (
                  <div
                    key={org.id}
                    className="studio-panel-accent rounded-sm p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="ring-2 ring-amber-400/80 rounded-full shrink-0">
                        <ParticipantAvatar
                          name={org.name}
                          channelName={org.name}
                          avatarUrl={org.avatarUrl}
                          channelUrl={org.channelUrl}
                          sizeClass="w-16 h-16 sm:w-20 sm:h-20"
                        />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-amber-300 font-semibold">
                          <Crown className="w-3.5 h-3.5 shrink-0" />
                          <span>{org.role || 'Organizador Oficial · @JPEdits00'}</span>
                        </div>
                        <h3 className="font-display text-xl sm:text-2xl font-extrabold text-white truncate">
                          {org.name}
                        </h3>
                        <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed max-w-2xl">
                          {org.highlightNote ||
                            'Canal idealizador, apresentador e organizador oficial do campeonato de edição CAMP JP.'}
                        </p>
                      </div>
                    </div>

                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[46px] text-xs font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm shrink-0 transition-colors whitespace-nowrap"
                      >
                        <Youtube className="w-4 h-4" />
                        <span>Acessar Canal Oficial</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {regularPartners.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {regularPartners.map((partner) => {
                const safeUrl = isSafeHttpUrl(partner.channelUrl) ? partner.channelUrl : '';
                return (
                  <div
                    key={partner.id}
                    className="studio-panel hover:border-amber-400/50 rounded-sm p-4 flex items-center justify-between gap-3 transition-colors"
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
                        <h3 className="font-display text-sm font-bold text-white truncate">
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
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] min-w-[44px] text-xs font-medium text-zinc-200 border border-zinc-800 bg-[#08080a] hover:border-zinc-500 hover:text-white rounded-sm shrink-0 transition-colors"
                      >
                        <Youtube className="w-4 h-4 text-red-400" />
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 3. Interactive Group Selection Grid (Desktop 4-Col / Mobile Filterable Cards) */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div>
            <p className="text-xs font-mono-tabular text-zinc-400 mb-1">
              {openGroups.length} de {groups.length} abertos · {confirmedEditorsCount} confirmados
              {exampleSlotsCount > 0 ? ` · ${exampleSlotsCount} vagas de exemplo` : ''}
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Grupos da Temporada (A–H)
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1">
              Toque em qualquer grupo para assistir às edições dos 4 competidores e registrar seu voto.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="inline-flex items-center p-1 border border-zinc-800 bg-[#0b0b0e] rounded-sm">
              {[
                { id: 'all', label: `Todos (${groups.length})` },
                { id: 'open', label: `Abertos (${openGroups.length})` },
                {
                  id: 'pending',
                  label: `Faltam (${openGroups.filter((g) => !votedGroupIds[g.id]).length})`,
                },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setGroupFilterTab(tab.id as 'all' | 'open' | 'pending')}
                  className={`px-3 py-2 min-h-[38px] text-xs font-medium rounded-sm whitespace-nowrap transition-colors ${
                    groupFilterTab === tab.id
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => navigate('/grupos')}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] text-xs font-semibold text-amber-400 hover:text-amber-300 border border-amber-400/40 bg-amber-400/[0.06] rounded-sm transition-colors whitespace-nowrap"
            >
              <span>Abrir Tela Completa de Votação</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {displayedGroups.length === 0 ? (
          <div className="studio-panel p-8 rounded-sm text-center space-y-3">
            <p className="text-sm text-zinc-300">
              {groupFilterTab === 'pending'
                ? 'Você já votou em todos os grupos abertos neste dispositivo!'
                : 'Nenhum grupo aberto no momento para este filtro.'}
            </p>
            <button
              type="button"
              onClick={() => setGroupFilterTab('all')}
              className="px-4 py-2 min-h-[44px] text-xs font-semibold bg-zinc-100 text-zinc-950 rounded-sm"
            >
              Mostrar todos os 8 grupos
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {displayedGroups.map((group, idx) => {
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
                  className={`studio-panel rounded-sm flex flex-col justify-between transition-colors ${
                    hasVoted
                      ? 'border-amber-500/50 hover:border-amber-400/80'
                      : isOpen
                        ? 'border-emerald-500/35 hover:border-emerald-400/70'
                        : 'hover:border-zinc-600'
                  }`}
                >
                  <div className="p-5 space-y-4">
                    <div className="flex items-start justify-between border-b border-zinc-800/70 pb-3 gap-2">
                      <div>
                        <p className="text-[10px] font-mono-tabular text-zinc-400 uppercase">
                          Chave {group.letter} · {realCount > 0 ? `${realCount} editores` : 'Exemplo'}
                        </p>
                        <h3 className="font-display text-lg font-bold text-white mt-0.5">
                          {group.name}
                        </h3>
                      </div>
                      {hasVoted ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Votado</span>
                        </span>
                      ) : (
                        <span
                          className={`text-[11px] font-mono-tabular shrink-0 ${
                            isPublished
                              ? 'text-amber-400 font-semibold'
                              : isOpen
                                ? 'text-emerald-400 font-semibold'
                                : pubState.kind === 'scheduled'
                                  ? 'text-zinc-200'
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
                                    className={`font-semibold truncate ${
                                      isExample ? 'text-zinc-400' : 'text-zinc-100'
                                    }`}
                                  >
                                    {member.name}
                                  </p>
                                  <p className="text-[11px] text-zinc-500 truncate">
                                    {isExample
                                      ? 'Espaço disponível'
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
                                  className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-zinc-300 hover:text-amber-300 border border-zinc-800/90 hover:border-amber-400/50 rounded-sm shrink-0 transition-colors"
                                >
                                  <Play className="w-3.5 h-3.5" />
                                </button>
                              ) : member.qualified ? (
                                <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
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
                    className={`w-full px-5 py-3 min-h-[46px] border-t border-zinc-800/80 text-xs font-semibold flex items-center justify-between transition-colors ${
                      isOpen && !hasVoted
                        ? 'bg-emerald-500/[0.08] hover:bg-emerald-500/[0.14] text-emerald-200'
                        : 'bg-[#08080a] hover:bg-[#14141a] text-zinc-100'
                    }`}
                  >
                    <span>
                      {hasVoted
                        ? `Conferir ${group.name}`
                        : isOpen
                          ? `Entrar e votar no ${group.name}`
                          : `Abrir ${group.name}`}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </motion.div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Tournament Progression Timeline */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="studio-panel rounded-sm p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-800/80 pb-5">
            <div>
              <p className="text-xs text-zinc-400 mb-1">
                {publishedCount > 0
                  ? `${publishedCount}/${groups.length} grupos apurados`
                  : `${openGroups.length}/${groups.length} grupos abertos`}{' '}
                · Voto secreto oficial
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                Linha do Tempo das Etapas
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/chaveamento')}
              className="text-xs font-semibold text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap self-start sm:self-auto"
            >
              Ver Mapa do Mata-Mata →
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
                  <span
                    className={
                      stage.status === 'active'
                        ? 'text-amber-400 font-semibold'
                        : stage.status === 'completed'
                          ? 'text-emerald-400'
                          : ''
                    }
                  >
                    {stage.status === 'active'
                      ? 'Ativa'
                      : stage.status === 'completed'
                        ? 'Concluída'
                        : 'Em breve'}
                  </span>
                </div>
                <h3 className="font-display text-sm font-bold text-white">{stage.name}</h3>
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
                className="p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-zinc-400 hover:text-white rounded-sm"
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
