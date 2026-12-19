import { ArrowRight, Award, Lock } from 'lucide-react';
import { motion } from 'motion/react';
import { SkeletonGrid } from '../components/SkeletonGrid';
import { useRouter } from '../context/RouterContext';
import type { ChampionshipConfig, Group, Matchup, PublishedResult } from '../types/championship';
import { getGroupPublicState, getKnockoutStageLabel, useNowTick } from '../utils/votingRules';

interface ResultsPageProps {
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  publishedResults: PublishedResult[];
  loading: boolean;
}

export function ResultsPage({
  config,
  groups,
  matchups,
  publishedResults,
  loading,
}: ResultsPageProps) {
  const { navigate } = useRouter();
  const nowMs = useNowTick(1000);

  const publishedGroups = groups.filter((g) => {
    const res = publishedResults.find((r) => r.groupId === g.id);
    return getGroupPublicState(g, false, nowMs).kind === 'published' && Boolean(res?.published);
  });

  const publishedMatchups = matchups.filter((m) => {
    const res = publishedResults.find((r) => r.groupId === m.id);
    return m.resultsPublished && Boolean(res?.published);
  });

  const totalPublishedVotes = publishedResults
    .filter((r) => r.published)
    .reduce((acc, item) => acc + item.totalVotes, 0);

  const totalQualified = publishedResults
    .filter((r) => r.published)
    .reduce((acc, item) => acc + item.standings.filter((s) => s.qualified).length, 0);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-16 space-y-12"
    >
      {/* Clean Header */}
      <header className="space-y-2 border-b border-zinc-800/80 pb-6">
        <p className="text-xs font-mono-tabular text-amber-400">
          Apuração Oficial · {config.edition}
        </p>
        <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white [text-wrap:balance]">
          Resultados e Classificação
        </h1>
        <p className="text-sm sm:text-base text-zinc-400 max-w-2xl leading-relaxed">
          Os números oficiais são apurados no servidor e liberados aqui assim que a organização
          publica cada grupo ou confronto.
        </p>
      </header>

      {/* Clean KPI Summary Bar */}
      <div className="grid grid-cols-3 border border-zinc-800/90 bg-[#0b0b0f] rounded-xl divide-x divide-zinc-800/80 overflow-hidden">
        <div className="p-4 sm:p-6">
          <p className="text-[11px] sm:text-xs text-zinc-400">Grupos liberados</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-white mt-1">
            {publishedGroups.length}
            <span className="text-zinc-500 text-lg sm:text-xl font-semibold">/{groups.length}</span>
          </p>
        </div>
        <div className="p-4 sm:p-6">
          <p className="text-[11px] sm:text-xs text-zinc-400">Votos publicados</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-amber-400 mt-1">
            {totalPublishedVotes.toLocaleString('pt-BR')}
          </p>
        </div>
        <div className="p-4 sm:p-6">
          <p className="text-[11px] sm:text-xs text-zinc-400">Classificados</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-white mt-1">
            {totalQualified}
          </p>
        </div>
      </div>

      {loading ? (
        <SkeletonGrid count={4} />
      ) : (
        <div className="space-y-12">
          {/* Group Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {groups.map((group) => {
              const result = publishedResults.find((r) => r.groupId === group.id && r.published);
              const pubState = getGroupPublicState(group, false, nowMs);
              const isPublic = pubState.kind === 'published' && Boolean(result);

              return (
                <section
                  key={group.id}
                  className="rounded-xl border border-zinc-800/85 bg-[#0b0b0f] overflow-hidden flex flex-col justify-between"
                >
                  <div className="px-5 py-4 border-b border-zinc-800/75 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="font-display text-lg font-bold text-white truncate">
                        {group.name}
                      </h2>
                      <p className="text-xs text-zinc-400 font-mono-tabular">
                        {isPublic
                          ? `${result!.totalVotes.toLocaleString('pt-BR')} votos válidos`
                          : 'Aguardando publicação oficial'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/grupos/${group.id}`)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-zinc-800 hover:border-amber-400/50 text-xs font-medium text-zinc-200 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Ver chave</span>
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
                              <span
                                className={`truncate ${
                                  row.qualified
                                    ? 'font-semibold text-white'
                                    : 'font-medium text-zinc-300'
                                }`}
                              >
                                {row.participantName}
                              </span>
                              {row.qualified && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 shrink-0">
                                  <Award className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">Classificado</span>
                                </span>
                              )}
                            </div>
                            <span className="font-mono-tabular text-xs text-zinc-200 whitespace-nowrap shrink-0">
                              {row.votes.toLocaleString('pt-BR')} · {row.percentage.toFixed(1)}%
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
                      <span className="w-10 h-10 rounded-full bg-zinc-900 border border-zinc-800 inline-flex items-center justify-center mx-auto">
                        <Lock className="w-4 h-4 text-zinc-500" />
                      </span>
                      <p className="text-sm font-medium text-zinc-200">Contagem em sigilo</p>
                      <p className="text-xs text-zinc-500 max-w-xs mx-auto leading-relaxed">
                        Será liberada aqui assim que a organização encerrar e publicar o grupo.
                      </p>
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          {/* Knockout Matchups */}
          {publishedMatchups.length > 0 && (
            <div className="space-y-5 pt-6 border-t border-zinc-800/80">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-mono-tabular text-amber-400">Mata-Mata</p>
                  <h2 className="font-display text-2xl font-bold text-white">
                    Confrontos Publicados
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/chaveamento')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:text-amber-300"
                >
                  <span>Abrir chaveamento</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {publishedMatchups.map((matchup) => {
                  const res = publishedResults.find(
                    (r) => r.groupId === matchup.id && r.published,
                  );
                  if (!res) return null;
                  return (
                    <section
                      key={matchup.id}
                      className="rounded-xl border border-zinc-800/85 bg-[#0b0b0f] p-5 sm:p-6 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-3 border-b border-zinc-800/75 pb-3">
                        <div>
                          <p className="text-[11px] font-mono-tabular text-amber-400">
                            {getKnockoutStageLabel(matchup.stage)}
                          </p>
                          <h3 className="font-display text-base font-bold text-white">
                            {matchup.label}
                          </h3>
                        </div>
                        <span className="font-mono-tabular text-xs text-zinc-400">
                          {res.totalVotes.toLocaleString('pt-BR')} votos
                        </span>
                      </div>

                      <div className="space-y-3.5">
                        {res.standings.map((row) => (
                          <div key={row.participantId} className="space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`truncate ${
                                  row.qualified
                                    ? 'font-semibold text-white'
                                    : 'font-medium text-zinc-300'
                                }`}
                              >
                                {row.participantName}
                                {row.qualified ? ' · Avança' : ''}
                              </span>
                              <span className="font-mono-tabular text-zinc-200 shrink-0">
                                {row.votes.toLocaleString('pt-BR')} · {row.percentage.toFixed(1)}%
                              </span>
                            </div>
                            <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                              <div
                                style={{ width: `${Math.max(2, row.percentage)}%` }}
                                className={`h-full ${row.qualified ? 'bg-amber-400' : 'bg-zinc-600'}`}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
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
