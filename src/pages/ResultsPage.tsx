import { ArrowRight, Award, Camera, Flame, Lock, Sparkles, Trophy, Zap } from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { SkeletonGrid } from '../components/SkeletonGrid';
import { useRouter } from '../context/RouterContext';
import type {
  ChampionshipConfig,
  Group,
  Matchup,
  Participant,
  PublishedResult,
} from '../types/championship';
import {
  computeTournamentHighlights,
  exportEditionHighlightsPosterPng,
} from '../utils/tournamentInsights';
import { getGroupPublicState, getKnockoutStageLabel, useNowTick } from '../utils/votingRules';

const KNOCKOUT_RESULTS_ORDER: Record<string, number> = {
  final: 0,
  semifinals: 1,
  quarterfinals: 2,
  round_of_16: 3,
  round_of_32: 4,
};

interface ResultsPageProps {
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  participants?: Participant[];
  publishedResults: PublishedResult[];
  loading: boolean;
}

export function ResultsPage({
  config,
  groups,
  matchups,
  participants = [],
  publishedResults,
  loading,
}: ResultsPageProps) {
  const { navigate } = useRouter();
  const nowMs = useNowTick(1000);
  const [viewFilter, setViewFilter] = useState<'all' | 'knockout' | 'groups'>('all');
  const [exportingPoster, setExportingPoster] = useState(false);

  const highlights = useMemo(
    () =>
      computeTournamentHighlights({
        groups,
        matchups,
        participants,
        publishedResults,
        nowMs,
      }),
    [groups, matchups, participants, publishedResults, nowMs],
  );

  const handleExportPoster = async () => {
    setExportingPoster(true);
    try {
      await exportEditionHighlightsPosterPng({
        title: config.title || 'CAMP JP',
        edition: config.edition || 'Edição Oficial',
        highlights,
      });
    } catch (err) {
      console.error('Erro ao gerar poster da edição:', err);
    } finally {
      setExportingPoster(false);
    }
  };

  const publishedGroups = groups.filter((g) => {
    const res = publishedResults.find((r) => r.groupId === g.id);
    return getGroupPublicState(g, false, nowMs).kind === 'published' && Boolean(res?.published);
  });

  const publishedMatchups = matchups
    .filter((m) => {
      if (m.stage === 'tiebreaker') return false;
      const res = publishedResults.find((r) => r.groupId === m.id);
      return m.resultsPublished && Boolean(res?.published);
    })
    .sort((a, b) => {
      const rankA = KNOCKOUT_RESULTS_ORDER[a.stage] ?? 9;
      const rankB = KNOCKOUT_RESULTS_ORDER[b.stage] ?? 9;
      if (rankA !== rankB) return rankA - rankB;
      return a.id.localeCompare(b.id, undefined, { numeric: true });
    });

  const publishedTiebreakers = matchups
    .filter((m) => {
      if (m.stage !== 'tiebreaker') return false;
      const res = publishedResults.find((r) => r.groupId === m.id);
      return m.resultsPublished && Boolean(res?.published);
    })
    .sort((a, b) => (b.votingOpensAtMs || 0) - (a.votingOpensAtMs || 0));

  const mainMatchupsCount = matchups.filter((m) => m.stage !== 'tiebreaker').length;

  const totalQualified = publishedResults
    .filter((r) => r.published)
    .reduce((acc, item) => acc + item.standings.filter((s) => s.qualified).length, 0);

  const finalMatchup = matchups.find((m) => m.stage === 'final' && m.resultsPublished);
  const championResult = finalMatchup
    ? publishedResults.find((r) => r.groupId === finalMatchup.id && r.published)
    : undefined;
  const championEntry = championResult?.standings.find((s) => s.qualified) || championResult?.standings[0];

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-16 space-y-10"
    >
      {/* Editorial Header */}
      <header className="space-y-4 border-b border-zinc-800/80 pb-7">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
          <span className="text-amber-400">Apuração Oficial · {config.edition}</span>
          <span className="text-zinc-500">Exibição pública em porcentagem (%)</span>
        </div>

        <div className="space-y-2">
          <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white [text-wrap:balance]">
            Resultados e Classificação
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 max-w-2xl leading-relaxed">
            Para valorizar cada participante da competição, os resultados públicos mostram apenas a
            porcentagem oficial de cada disputa assim que a organização libera.
          </p>
        </div>

        {/* Minimal Hairline Summary Strip (No raw vote counts) */}
        <div className="grid grid-cols-3 pt-2 divide-x divide-zinc-800/80 border border-zinc-800/85 rounded-2xl bg-[#0b0b0f]">
          <div className="p-4 sm:px-6 sm:py-5">
            <p className="text-[11px] sm:text-xs text-zinc-400">Grupos liberados</p>
            <p className="font-mono-tabular text-xl sm:text-3xl font-extrabold text-white mt-1">
              {publishedGroups.length}
              <span className="text-zinc-500 text-base sm:text-xl font-semibold">
                /{groups.length}
              </span>
            </p>
          </div>
          <div className="p-4 sm:px-6 sm:py-5">
            <p className="text-[11px] sm:text-xs text-zinc-400">Duelos liberados</p>
            <p className="font-mono-tabular text-xl sm:text-3xl font-extrabold text-amber-400 mt-1">
              {publishedMatchups.length}
              <span className="text-zinc-500 text-base sm:text-xl font-semibold">
                /{mainMatchupsCount}
              </span>
            </p>
          </div>
          <div className="p-4 sm:px-6 sm:py-5">
            <p className="text-[11px] sm:text-xs text-zinc-400">Classificados</p>
            <p className="font-mono-tabular text-xl sm:text-3xl font-extrabold text-white mt-1">
              {totalQualified}
            </p>
          </div>
        </div>
      </header>

      {/* Champion Spotlight when Final is officially published */}
      {championEntry && (
        <section className="rounded-2xl border border-amber-400/40 bg-[#0f0d0a] p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <span className="w-12 h-12 rounded-2xl border border-amber-400/40 bg-amber-400/12 text-amber-300 inline-flex items-center justify-center shrink-0">
              <Trophy className="w-6 h-6" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-mono-tabular text-amber-400">Campeão Oficial</p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white truncate">
                {championEntry.participantName}
              </h2>
            </div>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <p className="text-xs text-zinc-400">Aproveitamento na Final</p>
            <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-amber-300">
              {championEntry.percentage.toFixed(1)}%
            </p>
          </div>
        </section>
      )}

      {/* Destaques da Apuração (real published % data only — zero raw vote counts) */}
      {highlights.hasAnyPublishedData && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-mono-tabular text-amber-400 inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Pulso da Edição</span>
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                Destaques da Apuração
              </h2>
            </div>

            <button
              type="button"
              disabled={exportingPoster}
              onClick={() => void handleExportPoster()}
              className="min-h-[40px] px-3.5 rounded-xl border border-amber-400/50 bg-amber-400/12 hover:bg-amber-400/20 text-amber-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{exportingPoster ? 'Gerando PNG...' : 'Baixar Poster da Edição'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {highlights.closestDuel && (
              <button
                type="button"
                onClick={() =>
                  navigate(`/chaveamento?duelo=${encodeURIComponent(highlights.closestDuel!.matchupId)}`)
                }
                className="text-left rounded-2xl border border-amber-400/30 bg-[#100d0a] hover:border-amber-400/60 p-4 space-y-2 transition-colors"
              >
                <p className="text-[11px] font-mono-tabular text-amber-400 inline-flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5" />
                  <span>Duelo mais acirrado</span>
                </p>
                <p className="font-display text-base font-bold text-white truncate">
                  {highlights.closestDuel.winnerName} × {highlights.closestDuel.runnerUpName}
                </p>
                <div className="flex items-center justify-between text-xs font-mono-tabular text-zinc-300">
                  <span>
                    {highlights.closestDuel.winnerPct.toFixed(1)}% vs{' '}
                    {highlights.closestDuel.runnerUpPct.toFixed(1)}%
                  </span>
                  <span className="text-amber-300 font-bold">
                    Δ {highlights.closestDuel.marginPct.toFixed(1)}%
                  </span>
                </div>
              </button>
            )}

            {highlights.biggestVictory && (
              <button
                type="button"
                onClick={() =>
                  navigate(`/chaveamento?duelo=${encodeURIComponent(highlights.biggestVictory!.matchupId)}`)
                }
                className="text-left rounded-2xl border border-zinc-800/90 bg-[#0b0b0f] hover:border-amber-400/50 p-4 space-y-2 transition-colors"
              >
                <p className="text-[11px] font-mono-tabular text-amber-400 inline-flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5" />
                  <span>Maior domínio no mata-mata</span>
                </p>
                <p className="font-display text-base font-bold text-white truncate">
                  {highlights.biggestVictory.winnerName}
                </p>
                <div className="flex items-center justify-between text-xs font-mono-tabular text-zinc-300">
                  <span className="truncate">{highlights.biggestVictory.stageLabel}</span>
                  <span className="text-amber-300 font-bold shrink-0">
                    {highlights.biggestVictory.winnerPct.toFixed(1)}%
                  </span>
                </div>
              </button>
            )}

            {highlights.strongestGroupLeader && (
              <button
                type="button"
                onClick={() => navigate(`/grupos/${highlights.strongestGroupLeader!.groupId}`)}
                className="text-left rounded-2xl border border-zinc-800/90 bg-[#0b0b0f] hover:border-amber-400/50 p-4 space-y-2 transition-colors"
              >
                <p className="text-[11px] font-mono-tabular text-amber-400 inline-flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5" />
                  <span>Melhor líder de grupo</span>
                </p>
                <p className="font-display text-base font-bold text-white truncate">
                  {highlights.strongestGroupLeader.leaderName}
                </p>
                <div className="flex items-center justify-between text-xs font-mono-tabular text-zinc-300">
                  <span>{highlights.strongestGroupLeader.groupName}</span>
                  <span className="text-amber-300 font-bold">
                    {highlights.strongestGroupLeader.leaderPct.toFixed(1)}%
                  </span>
                </div>
              </button>
            )}
          </div>
        </section>
      )}

      {loading ? (
        <SkeletonGrid count={4} />
      ) : (
        <div className="space-y-10">
          {/* Clean Filter Switcher */}
          <div className="inline-flex items-center p-1 rounded-xl border border-zinc-800/90 bg-[#0b0b0f] text-xs">
            {(
              [
                ['all', 'Todos'],
                ['knockout', `Mata-Mata (${publishedMatchups.length})`],
                ['groups', `Grupos (${publishedGroups.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setViewFilter(key)}
                className={`min-h-[34px] px-3.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                  viewFilter === key
                    ? 'bg-amber-400 text-zinc-950'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Empty state when filtering Knockout before any match is published */}
          {viewFilter === 'knockout' &&
            publishedMatchups.length === 0 &&
            publishedTiebreakers.length === 0 && (
              <div className="rounded-2xl border border-zinc-800/85 bg-[#0b0b0f] p-10 text-center space-y-3">
                <span className="w-11 h-11 rounded-xl bg-zinc-900 border border-zinc-800 inline-flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5 text-zinc-500" />
                </span>
                <p className="font-display text-lg font-bold text-white">
                  Nenhum confronto do mata-mata publicado ainda
                </p>
                <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
                  Os resultados em porcentagem oficial aparecem aqui assim que a organização liberar
                  cada duelo eliminatório.
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setViewFilter('all')}
                    className="min-h-[38px] px-4 rounded-xl border border-zinc-700 hover:border-amber-400/50 text-xs font-semibold text-zinc-200 hover:text-white transition-colors"
                  >
                    Ver todos os resultados
                  </button>
                </div>
              </div>
            )}

          {/* Knockout Published Matchups (Prioritized when available) */}
          {publishedMatchups.length > 0 && viewFilter !== 'groups' && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-mono-tabular text-amber-400">Mata-Mata</p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                    Confrontos Publicados
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/chaveamento')}
                  className="min-h-[40px] px-3.5 rounded-xl border border-zinc-800 hover:border-amber-400/50 text-xs font-semibold text-zinc-200 hover:text-amber-300 inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Abrir chaveamento</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
                {publishedMatchups.map((matchup) => {
                  const res = publishedResults.find(
                    (r) => r.groupId === matchup.id && r.published,
                  );
                  if (!res) return null;
                  return (
                    <article
                      key={matchup.id}
                      className="rounded-2xl border border-zinc-800/85 bg-[#0b0b0f] p-5 sm:p-6 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-3 border-b border-zinc-800/75 pb-3.5">
                        <div className="min-w-0">
                          <p className="text-[11px] font-mono-tabular text-amber-400">
                            {getKnockoutStageLabel(matchup.stage)}
                          </p>
                          <h3 className="font-display text-lg font-bold text-white truncate">
                            {matchup.label}
                          </h3>
                        </div>
                        <span className="text-[11px] font-mono-tabular text-zinc-500 shrink-0 pt-0.5">
                          Finalizado (%)
                        </span>
                      </div>

                      <div className="space-y-3.5">
                        {res.standings.map((row) => (
                          <div key={row.participantId} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-3 text-sm">
                              <div className="flex items-center gap-2 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/participantes/${row.participantId}`)}
                                  className={`truncate text-left hover:text-amber-300 transition-colors ${
                                    row.qualified
                                      ? 'font-bold text-white'
                                      : 'font-medium text-zinc-300'
                                  }`}
                                >
                                  {row.participantName}
                                </button>
                                {row.qualified && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 shrink-0">
                                    <Award className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">Avança</span>
                                  </span>
                                )}
                              </div>
                              <span
                                className={`font-mono-tabular text-sm font-bold shrink-0 ${
                                  row.qualified ? 'text-amber-300' : 'text-zinc-300'
                                }`}
                              >
                                {row.percentage.toFixed(1)}%
                              </span>
                            </div>
                            <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                              <motion.div
                                initial={{ scaleX: 0 }}
                                animate={{ scaleX: Math.max(0.02, row.percentage / 100) }}
                                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                                style={{ transformOrigin: 'left' }}
                                className={`h-full w-full ${
                                  row.qualified ? 'bg-amber-400' : 'bg-zinc-600'
                                }`}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Published Flash Tiebreakers (%-only) */}
          {publishedTiebreakers.length > 0 && viewFilter !== 'groups' && (
            <section className="space-y-5">
              <div>
                <p className="text-xs font-mono-tabular text-amber-400 inline-flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5" />
                  <span>Desempates Relâmpago</span>
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Desempates Decididos
                </h2>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
                {publishedTiebreakers.map((tb) => {
                  const res = publishedResults.find((r) => r.groupId === tb.id && r.published);
                  if (!res) return null;
                  return (
                    <article
                      key={tb.id}
                      className="rounded-2xl border border-amber-400/25 bg-[#0e0c0a] p-5 sm:p-6 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-3 border-b border-amber-400/15 pb-3.5">
                        <div className="min-w-0">
                          <p className="text-[11px] font-mono-tabular text-amber-400">
                            Desempate Oficial
                          </p>
                          <h3 className="font-display text-lg font-bold text-white truncate">
                            {tb.label}
                          </h3>
                        </div>
                        <span className="text-[11px] font-mono-tabular text-zinc-500 shrink-0 pt-0.5">
                          Encerrado (%)
                        </span>
                      </div>

                      <div className="space-y-3.5">
                        {res.standings.map((row) => (
                          <div key={row.participantId} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-3 text-sm">
                              <div className="flex items-center gap-2 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/participantes/${row.participantId}`)}
                                  className={`truncate text-left hover:text-amber-300 transition-colors ${
                                    row.qualified
                                      ? 'font-bold text-white'
                                      : 'font-medium text-zinc-300'
                                  }`}
                                >
                                  {row.participantName}
                                </button>
                                {row.qualified && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 shrink-0">
                                    <Award className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">Venceu</span>
                                  </span>
                                )}
                              </div>
                              <span
                                className={`font-mono-tabular text-sm font-bold shrink-0 ${
                                  row.qualified ? 'text-amber-300' : 'text-zinc-300'
                                }`}
                              >
                                {row.percentage.toFixed(1)}%
                              </span>
                            </div>
                            <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                              <motion.div
                                initial={{ scaleX: 0 }}
                                animate={{ scaleX: Math.max(0.02, row.percentage / 100) }}
                                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                                style={{ transformOrigin: 'left' }}
                                className={`h-full w-full ${
                                  row.qualified ? 'bg-amber-400' : 'bg-zinc-600'
                                }`}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Group Phase Standings */}
          {viewFilter !== 'knockout' && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-mono-tabular text-zinc-400">Fase de Grupos</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Desempenho por Grupo
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate('/grupos')}
                className="min-h-[40px] px-3.5 rounded-xl border border-zinc-800 hover:border-amber-400/50 text-xs font-semibold text-zinc-200 hover:text-amber-300 inline-flex items-center gap-1.5 transition-colors"
              >
                <span>Ver todos os grupos</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
              {groups.map((group) => {
                const result = publishedResults.find(
                  (r) => r.groupId === group.id && r.published,
                );
                const pubState = getGroupPublicState(group, false, nowMs);
                const isPublic = pubState.kind === 'published' && Boolean(result);

                return (
                  <article
                    key={group.id}
                    className="rounded-2xl border border-zinc-800/85 bg-[#0b0b0f] overflow-hidden flex flex-col justify-between"
                  >
                    <div className="px-5 py-4 border-b border-zinc-800/75 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <h3 className="font-display text-lg font-bold text-white truncate">
                          {group.name}
                        </h3>
                        <p className="text-xs text-zinc-400 font-mono-tabular">
                          {isPublic ? 'Resultado oficial (%)' : 'Aguardando publicação'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(`/grupos/${group.id}`)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-zinc-800 hover:border-amber-400/50 text-xs font-medium text-zinc-200 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0"
                      >
                        <span>Abrir</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {isPublic && result ? (
                      <div className="p-5 space-y-4">
                        {result.standings.map((row) => (
                          <div key={row.participantId} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-3 text-sm">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`font-mono-tabular text-xs font-bold w-6 shrink-0 ${
                                    row.rank === 1
                                      ? 'text-amber-400'
                                      : row.qualified
                                        ? 'text-zinc-200'
                                        : 'text-zinc-500'
                                  }`}
                                >
                                  {row.rank}º
                                </span>
                                <button
                                  type="button"
                                  onClick={() => navigate(`/participantes/${row.participantId}`)}
                                  className={`truncate text-left hover:text-amber-300 transition-colors ${
                                    row.qualified
                                      ? 'font-semibold text-white'
                                      : 'font-medium text-zinc-300'
                                  }`}
                                >
                                  {row.participantName}
                                </button>
                                {row.qualified && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 shrink-0">
                                    <Award className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">Classificado</span>
                                  </span>
                                )}
                              </div>
                              <span
                                className={`font-mono-tabular text-xs font-bold whitespace-nowrap shrink-0 ${
                                  row.rank === 1
                                    ? 'text-amber-300'
                                    : row.qualified
                                      ? 'text-white'
                                      : 'text-zinc-400'
                                }`}
                              >
                                {row.percentage.toFixed(1)}%
                              </span>
                            </div>
                            <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                              <motion.div
                                initial={{ scaleX: 0 }}
                                animate={{ scaleX: Math.max(0.02, row.percentage / 100) }}
                                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                                style={{ transformOrigin: 'left' }}
                                className={`h-full w-full ${
                                  row.rank === 1
                                    ? 'bg-amber-400'
                                    : row.qualified
                                      ? 'bg-amber-400/75'
                                      : 'bg-zinc-600'
                                }`}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-10 px-6 text-center space-y-2">
                        <span className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 inline-flex items-center justify-center mx-auto">
                          <Lock className="w-4 h-4 text-zinc-500" />
                        </span>
                        <p className="text-sm font-medium text-zinc-200">Sigilo até a publicação</p>
                        <p className="text-xs text-zinc-500 max-w-xs mx-auto leading-relaxed">
                          O percentual oficial aparece aqui assim que a organização liberar o grupo.
                        </p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
          )}
        </div>
      )}

      {/* Stage Timeline */}
      <section className="space-y-5 pt-6 border-t border-zinc-800/80">
        <div>
          <p className="text-xs font-mono-tabular text-zinc-400">Linha do tempo</p>
          <h2 className="font-display text-2xl font-bold text-white">Histórico das Etapas</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1 border-t border-zinc-800/75">
          {config.stageHistory.map((stage, idx) => (
            <div key={stage.id} className="py-5 border-b border-zinc-800/75 space-y-1.5">
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="font-mono-tabular text-zinc-500">
                  {String(idx + 1).padStart(2, '0')} · {stage.dateLabel}
                </span>
                <span
                  className={
                    stage.status === 'active'
                      ? 'text-amber-400 font-semibold'
                      : stage.status === 'completed'
                        ? 'text-emerald-400 font-medium'
                        : 'text-zinc-500'
                  }
                >
                  {stage.status === 'active'
                    ? 'Em andamento'
                    : stage.status === 'completed'
                      ? 'Concluída'
                      : 'Prevista'}
                </span>
              </div>
              <h3 className="font-display text-base font-bold text-white">{stage.name}</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">{stage.summary}</p>
            </div>
          ))}
        </div>
      </section>
    </motion.div>
  );
}
