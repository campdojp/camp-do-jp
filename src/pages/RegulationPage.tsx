import { ArrowRight, BookOpen, Check, Link2, Search, X } from 'lucide-react';
import { motion } from 'motion/react';
import { Fragment, useMemo, useState } from 'react';
import { useRouter } from '../context/RouterContext';
import type { ChampionshipConfig } from '../types/championship';

interface RegulationPageProps {
  config: ChampionshipConfig;
}

const SECTIONS: {
  key: keyof ChampionshipConfig['regulation'];
  num: string;
  shortLabel: string;
  title: string;
}[] = [
  { key: 'generalRules', num: '01', shortLabel: 'Gerais', title: 'Regras Gerais' },
  {
    key: 'participationRules',
    num: '02',
    shortLabel: 'Participação',
    title: 'Regras de Participação',
  },
  {
    key: 'evaluationCriteria',
    num: '03',
    shortLabel: 'Avaliação',
    title: 'Critérios de Avaliação',
  },
  { key: 'groupFormat', num: '04', shortLabel: 'Grupos', title: 'Funcionamento dos Grupos' },
  { key: 'votingFormat', num: '05', shortLabel: 'Votação', title: 'Funcionamento da Votação' },
  { key: 'tiebreakers', num: '06', shortLabel: 'Desempate', title: 'Critérios de Desempate' },
  { key: 'schedule', num: '07', shortLabel: 'Cronograma', title: 'Cronograma Oficial' },
  {
    key: 'disqualificationRules',
    num: '08',
    shortLabel: 'Desclassificação',
    title: 'Regras de Desclassificação',
  },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const clean = query.trim();
  if (!clean) return <>{text}</>;
  const regex = new RegExp(`(${escapeRegExp(clean)})`, 'gi');
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, idx) =>
        part.toLowerCase() === clean.toLowerCase() ? (
          <mark
            key={idx}
            className="bg-amber-400/30 text-amber-100 px-0.5 rounded-[3px]"
          >
            {part}
          </mark>
        ) : (
          <Fragment key={idx}>{part}</Fragment>
        ),
      )}
    </>
  );
}

export function RegulationPage({ config }: RegulationPageProps) {
  const { navigate } = useRouter();
  const [selectedSection, setSelectedSection] = useState<
    'all' | keyof ChampionshipConfig['regulation']
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const visibleSections = useMemo(() => {
    const byTopic =
      selectedSection === 'all'
        ? SECTIONS
        : SECTIONS.filter((sec) => sec.key === selectedSection);

    if (!normalizedQuery) return byTopic;
    return byTopic.filter((sec) => {
      const body = (config.regulation[sec.key] || '').toLowerCase();
      return (
        sec.title.toLowerCase().includes(normalizedQuery) ||
        sec.num.includes(normalizedQuery) ||
        body.includes(normalizedQuery)
      );
    });
  }, [selectedSection, normalizedQuery, config.regulation]);

  const handleCopyChapterLink = async (key: string) => {
    try {
      const url = `${window.location.origin}/regulamento#${key}`;
      await navigator.clipboard.writeText(url);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const is64 = config.tournamentFormat === '64_8x8';

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-20 space-y-8"
    >
      {/* Editorial Cover Header */}
      <header className="rounded-2xl border border-zinc-800/85 bg-[#0b0b0f] p-6 sm:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent('campjp:theme-secret', {
                    detail: { theme: 'claro', source: 'regulation-header' },
                  }),
                )
              }
              className="text-left text-xs font-mono-tabular text-amber-400 hover:text-amber-300 transition-colors cursor-default"
            >
              Documento Oficial · {config.title} · {config.edition}
            </button>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white [text-wrap:balance]">
              Regulamento do Campeonato
            </h1>
            <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
              Todas as regras oficiais de inscrição, formato, votação, critérios de avaliação e
              desempate do CAMP JP reunidas em um só lugar.
            </p>
          </div>

          {/* Search Box */}
          <div className="w-full lg:w-[320px] shrink-0">
            <label htmlFor="regulation-search" className="sr-only">
              Buscar no regulamento
            </label>
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 pointer-events-none" />
              <input
                id="regulation-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar regra, prazo, critério..."
                className="w-full min-h-[44px] pl-10 pr-10 rounded-xl border border-zinc-700/80 bg-[#121218] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpar busca"
                  className="absolute right-2.5 p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Clean Format At-a-Glance Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-zinc-800/80">
          <div className="space-y-0.5">
            <p className="text-[11px] text-zinc-500">Formato</p>
            <p className="font-mono-tabular text-sm font-bold text-white">
              {is64 ? '64 Editores (8x8)' : '32 Editores (8x4)'}
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[11px] text-zinc-500">Classificação</p>
            <p className="font-mono-tabular text-sm font-bold text-amber-400">
              Top {config.qualifiedPerGroup || (is64 ? 4 : 2)} por grupo
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[11px] text-zinc-500">Espera de voto</p>
            <p className="font-mono-tabular text-sm font-bold text-white">
              {config.minWatchSecondsBeforeVote ?? 15}s mínimos
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[11px] text-zinc-500">Capítulos</p>
            <p className="font-mono-tabular text-sm font-bold text-white">
              {SECTIONS.length} seções oficiais
            </p>
          </div>
        </div>
      </header>

      {/* Main Reader Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sticky Chapter Index */}
        <aside className="lg:col-span-4 lg:sticky lg:top-20 rounded-2xl border border-zinc-800/85 bg-[#0b0b0f] p-3.5 space-y-1.5">
          <div className="flex items-center justify-between px-2.5 pb-2 border-b border-zinc-800/75">
            <span className="text-xs font-semibold text-zinc-300 flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 text-amber-400" />
              <span>Capítulos</span>
            </span>
            {selectedSection !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedSection('all')}
                className="text-[11px] font-medium text-amber-400 hover:text-amber-300"
              >
                Ver todos
              </button>
            )}
          </div>

          <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
            <button
              type="button"
              onClick={() => setSelectedSection('all')}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-medium flex items-center justify-between gap-2 whitespace-nowrap transition-colors shrink-0 ${
                selectedSection === 'all'
                  ? 'bg-zinc-100 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:bg-zinc-900 hover:text-white'
              }`}
            >
              <span>Documento completo</span>
              <span className="font-mono-tabular text-[11px] opacity-75">{SECTIONS.length}</span>
            </button>

            {SECTIONS.map((sec) => {
              const active = selectedSection === sec.key;
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => setSelectedSection(sec.key)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-medium flex items-center gap-2.5 whitespace-nowrap transition-colors shrink-0 text-left ${
                    active
                      ? 'bg-amber-400 text-zinc-950 font-semibold'
                      : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  <span
                    className={`font-mono-tabular text-[11px] font-bold ${
                      active ? 'text-zinc-900' : 'text-amber-400'
                    }`}
                  >
                    {sec.num}
                  </span>
                  <span>{sec.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Chapter Articles */}
        <div className="lg:col-span-8 space-y-5 min-w-0">
          {visibleSections.length === 0 ? (
            <div className="rounded-2xl border border-zinc-800/85 bg-[#0b0b0f] p-10 text-center space-y-3">
              <p className="text-sm font-semibold text-white">
                Nenhum trecho encontrado para &ldquo;{searchQuery}&rdquo;
              </p>
              <p className="text-xs text-zinc-400">
                Tente buscar por outra palavra ou visualize o documento completo.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedSection('all');
                }}
                className="min-h-[40px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold"
              >
                Mostrar tudo
              </button>
            </div>
          ) : (
            visibleSections.map((sec) => {
              const rawText = config.regulation[sec.key] || 'Em atualização pela organização.';
              const paragraphs = rawText
                .split(/\n+/)
                .map((p) => p.trim())
                .filter(Boolean);

              return (
                <article
                  key={sec.key}
                  id={sec.key}
                  className="rounded-2xl border border-zinc-800/85 bg-[#0b0b0f] p-5 sm:p-7 space-y-4 scroll-mt-24"
                >
                  <div className="flex items-start justify-between gap-3 border-b border-zinc-800/75 pb-3.5">
                    <div className="flex items-baseline gap-3 min-w-0">
                      <span className="font-mono-tabular text-sm font-bold text-amber-400 shrink-0">
                        {sec.num}
                      </span>
                      <h2 className="font-display text-lg sm:text-xl font-bold text-white leading-snug">
                        <HighlightText text={sec.title} query={searchQuery} />
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCopyChapterLink(sec.key)}
                      title="Copiar link desta seção"
                      aria-label={`Copiar link da seção ${sec.title}`}
                      className="min-h-[34px] px-2.5 rounded-lg border border-zinc-800 hover:border-amber-400/50 text-zinc-400 hover:text-white text-[11px] font-medium inline-flex items-center gap-1 shrink-0 transition-colors"
                    >
                      {copiedId === sec.key ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="hidden sm:inline text-emerald-400">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Link</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="space-y-3 text-sm text-zinc-300 leading-[1.72]">
                    {paragraphs.map((line, i) => {
                      const isBullet = /^[•\-*]\s+/.test(line);
                      const clean = isBullet ? line.replace(/^[•\-*]\s+/, '') : line;
                      if (isBullet) {
                        return (
                          <div key={i} className="flex items-start gap-2.5 pl-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400/80 mt-2.5 shrink-0" />
                            <p className="min-w-0 flex-1">
                              <HighlightText text={clean} query={searchQuery} />
                            </p>
                          </div>
                        );
                      }
                      return (
                        <p key={i}>
                          <HighlightText text={clean} query={searchQuery} />
                        </p>
                      );
                    })}
                  </div>
                </article>
              );
            })
          )}

          {/* Clean Crossover / CTA Footer */}
          <section className="rounded-2xl border border-amber-400/30 bg-[#0f0d0a] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-mono-tabular text-amber-400">Pronto para votar?</p>
              <p className="font-display text-lg font-bold text-white">
                Acompanhe os grupos e o chaveamento oficial
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigate('/grupos')}
                className="min-h-[42px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <span>Ver grupos</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/chaveamento')}
                className="min-h-[42px] px-4 rounded-xl border border-zinc-700 hover:border-amber-400/50 text-zinc-100 text-xs font-semibold transition-colors"
              >
                Chaveamento
              </button>
            </div>
          </section>
        </div>
      </div>
    </motion.div>
  );
}
