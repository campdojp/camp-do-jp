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
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 space-y-12"
    >
      <div className="space-y-2 border-b border-zinc-800/80 pb-6">
        <p className="text-xs font-mono-tabular text-amber-400">Apuração Oficial · {config.edition}</p>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
          Resultados e Classificação
        </h1>
        <p className="text-sm text-zinc-300 max-w-2xl leading-relaxed">
          Contagem oficial apurada no servidor e liberada ao público apenas quando o organizador publica cada grupo ou confronto do mata-mata.
        </p>
      </div>

      {/* Studio KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 studio-panel rounded-sm divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80">
        <div className="p-5 sm:p-6">
          <p className="text-xs text-zinc-400 mb-1">Grupos Liberados</p>
          <p className="font-mono-tabular text-3xl font-bold text-white">
            {publishedGroups.length} / {groups.length}
          </p>
        </div>
        <div className="p-5 sm:p-6">
          <p className="text-xs text-zinc-400 mb-1">Votos Publicados</p>
          <p className="font-mono-tabular text-3xl font-bold text-amber-400">
            {totalPublishedVotes}
          </p>
        </div>
        <div className="p-5 sm:p-6">
          <p className="text-xs text-zinc-400 mb-1">Classificados Confirmados</p>
          <p className="font-mono-tabular text-3xl font-bold text-white">
            {totalQualified}
          </p>
        </div>
      </div>

      {loading ? (
        <SkeletonGrid count={4} />
      ) : (
        <div className="space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {groups.map((group) => {
              const result = publishedResults.find((r) => r.groupId === group.id && r.published);
              const pubState = getGroupPublicState(group, false, nowMs);
              const isPublic = pubState.kind === 'published' && Boolean(result);

              return (
                <section
                  key={group.id}
                  className="studio-panel rounded-sm overflow-hidden flex flex-col justify-between"
                >
                  <div className="px-6 py-4 border-b border-zinc-800/80 flex items-center justify-between gap-4">
                    <div>
                      <h2 className="font-display text-lg font-bold text-white">
                        {group.name}
                      </h2>
                      <p className="text-xs text-zinc-400">
                        {isPublic
                          ? `${result!.totalVotes} votos válidos apurados`
                          : 'Resultados ocultos até publicação oficial'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/grupos/${group.id}`)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap"
                    >
                      <span>Ver chave</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {isPublic && result ? (
                    <div className="p-6 space-y-4">
                      {result.standings.map((row) => (
                        <div key={row.participantId} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-3 text-sm">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="font-mono-tabular text-xs text-zinc-500 w-5">
                                {row.rank}º
                              </span>
                              <span className="font-medium text-zinc-100 truncate">
                                {row.participantName}
                              </span>
                              {row.qualified && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-400 shrink-0">
                                  <Award className="w-3 h-3" />
                                  <span>Classificado</span>
                                </span>
                              )}
                            </div>
                            <span className="font-mono-tabular text-xs text-zinc-300 whitespace-nowrap shrink-0">
                              {row.votes} ({row.percentage.toFixed(1)}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-zinc-900 rounded-sm overflow-hidden">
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
                  ) : (
                    <div className="p-10 text-center space-y-2">
                      <Lock className="w-5 h-5 text-zinc-600 mx-auto" />
                      <p className="text-sm text-zinc-300">Em sigilo</p>
                      <p className="text-xs text-zinc-500 max-w-xs mx-auto">
                        A contagem deste grupo será revelada somente quando a organização autorizar a
                        publicação.
                      </p>
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          {publishedMatchups.length > 0 && (
            <div className="space-y-5 pt-4 border-t border-zinc-800/80">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-zinc-500">Mata-Mata</p>
                  <h2 className="font-display text-2xl font-semibold text-white">
                    Confrontos Eliminatórios Publicados
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/chaveamento')}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white"
                >
                  <span>Abrir Chaveamento</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {publishedMatchups.map((matchup) => {
                  const res = publishedResults.find((r) => r.groupId === matchup.id && r.published);
                  if (!res) return null;
                  return (
                    <section
                      key={matchup.id}
                      className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm p-6 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-3 border-b border-zinc-800/70 pb-3">
                        <div>
                          <p className="text-[11px] font-mono-tabular text-zinc-500">
                            {getKnockoutStageLabel(matchup.stage)}
                          </p>
                          <h3 className="font-display text-base font-semibold text-white">
                            {matchup.label}
                          </h3>
                        </div>
                        <span className="font-mono-tabular text-xs text-zinc-400">
                          {res.totalVotes} votos
                        </span>
                      </div>

                      <div className="space-y-3">
                        {res.standings.map((row) => (
                          <div key={row.participantId} className="space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-zinc-100 truncate">
                                {row.participantName}
                                {row.qualified ? ' · Avança' : ''}
                              </span>
                              <span className="font-mono-tabular text-zinc-300 shrink-0">
                                {row.votes} ({row.percentage.toFixed(1)}%)
                              </span>
                            </div>
                            <div className="h-1.5 w-full bg-zinc-900 rounded-sm overflow-hidden">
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

      {/* Stage History */}
      <section className="space-y-5 pt-4 border-t border-zinc-800/80">
        <div>
          <p className="text-xs text-zinc-500">Linha do tempo</p>
          <h2 className="font-display text-2xl font-semibold text-white">
            Histórico das Etapas
          </h2>
        </div>

        <div
          className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${
            config.stageHistory.length >= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-3'
          }`}
        >
          {config.stageHistory.map((stage, idx) => (
            <div
              key={stage.id}
              className="border border-zinc-800/80 bg-[#0b0b0e] p-5 rounded-sm space-y-2.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono-tabular text-zinc-500">
                  0{idx + 1}. {stage.dateLabel}
                </span>
                <span
                  className={
                    stage.status === 'active'
                      ? 'text-zinc-100 font-medium'
                      : stage.status === 'completed'
                        ? 'text-zinc-300'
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
              <h3 className="font-display text-base font-semibold text-white">
                {stage.name}
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">{stage.summary}</p>
            </div>
          ))}
        </div>
      </section>
    </motion.div>
  );
}
