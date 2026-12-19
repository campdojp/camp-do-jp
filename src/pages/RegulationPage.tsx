import { ArrowRight, BookOpen, Search, X } from 'lucide-react';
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
            className="bg-amber-400/25 text-amber-200 px-0.5 rounded-[2px]"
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

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-20 space-y-10"
    >
      {/* Editorial Document Header */}
      <header className="space-y-6 border-b border-zinc-800/80 pb-8">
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
              Documento Oficial · {config.title} · {config.organizer} · {config.edition}
            </button>
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white [text-wrap:balance]">
              Regulamento do Campeonato
            </h1>
            <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
              Normas oficiais válidas para a fase de grupos, apuração, desempate e cruzamento do
              mata-mata. Use o índice lateral para navegar por capítulo ou busque por termo.
            </p>
          </div>

          {/* Live Rulebook Search */}
          <div className="w-full lg:w-80 shrink-0">
            <label htmlFor="reg-search" className="sr-only">
              Buscar no regulamento
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="reg-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar regra, desempate, prazo..."
                className="w-full pl-9 pr-9 py-2.5 min-h-[44px] text-base sm:text-xs bg-[#0b0b0e] border border-zinc-800 focus:border-amber-400/70 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpar busca"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Operational Spec Strip */}
        <dl className="grid grid-cols-2 sm:grid-cols-4 border border-zinc-800/90 bg-[#0b0b0e] divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80 rounded-xl overflow-hidden">
          <div className="px-4 py-4 space-y-0.5">
            <dt className="text-[11px] font-medium text-zinc-500">Fase de grupos</dt>
            <dd className="font-mono-tabular text-sm font-bold text-white">
              {config.totalGroups} chaves
            </dd>
          </div>
          <div className="px-4 py-4 space-y-0.5">
            <dt className="text-[11px] font-medium text-zinc-500">Vagas oficiais</dt>
            <dd className="font-mono-tabular text-sm font-bold text-white">
              {config.totalParticipants} editores
            </dd>
          </div>
          <div className="px-4 py-4 space-y-0.5">
            <dt className="text-[11px] font-medium text-zinc-500">Mata-mata</dt>
            <dd className="font-mono-tabular text-sm font-bold text-amber-400">
              {config.tournamentFormat === '64_8x8' ? 'Top 4 · 16-avos' : 'Cruzamento 1º × 2º'}
            </dd>
          </div>
          <div className="px-4 py-4 space-y-0.5">
            <dt className="text-[11px] font-medium text-zinc-500">Integridade</dt>
            <dd className="font-mono-tabular text-sm font-bold text-white">
              1 voto / aparelho
            </dd>
          </div>
        </dl>
      </header>

      {/* Mobile Horizontal Quick-Jump Chapter Strip */}
      <div className="lg:hidden space-y-2">
        <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-zinc-400">
          Ir para capítulo
        </p>
        <div className="flex flex-nowrap overflow-x-auto no-scrollbar snap-x pb-1 gap-2">
          <button
            type="button"
            onClick={() => setSelectedSection('all')}
            className={`px-3.5 py-2 min-h-[42px] snap-start text-xs font-semibold border rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              selectedSection === 'all'
                ? 'bg-amber-400 border-amber-400 text-zinc-950'
                : 'bg-[#0b0b0e] border-zinc-800 text-zinc-300'
            }`}
          >
            Todos (01–08)
          </button>
          {SECTIONS.map((sec) => {
            const active = selectedSection === sec.key;
            return (
              <button
                key={sec.key}
                type="button"
                onClick={() => setSelectedSection(sec.key)}
                className={`px-3.5 py-2 min-h-[42px] snap-start text-xs font-medium border rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-semibold'
                    : 'bg-[#0b0b0e] border-zinc-800 text-zinc-300'
                }`}
              >
                {sec.num}. {sec.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Asymmetric 2-Column Editorial Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Sticky Chapter Index & Knockout Key */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24 space-y-6">
          <nav
            aria-label="Índice dos capítulos do regulamento"
            className="hidden lg:block studio-panel rounded-xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-zinc-800/80 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <BookOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Índice de Capítulos</span>
              </span>
              <span className="font-mono-tabular text-[11px] text-zinc-500">
                {visibleSections.length}/08
              </span>
            </div>

            <div className="p-2 space-y-1">
              <button
                type="button"
                onClick={() => setSelectedSection('all')}
                className={`w-full flex items-center justify-between px-3 py-2.5 min-h-[40px] text-xs rounded-sm transition-colors text-left whitespace-nowrap ${
                  selectedSection === 'all'
                    ? 'bg-amber-400 text-zinc-950 font-semibold'
                    : 'text-zinc-300 hover:bg-[#121216] hover:text-white'
                }`}
              >
                <span>Visualizar Documento Completo</span>
                <span className="font-mono-tabular text-[11px] opacity-80">01–08</span>
              </button>

              {SECTIONS.map((sec) => {
                const active = selectedSection === sec.key;
                const matchesSearch =
                  !normalizedQuery ||
                  sec.title.toLowerCase().includes(normalizedQuery) ||
                  (config.regulation[sec.key] || '').toLowerCase().includes(normalizedQuery);
                return (
                  <button
                    key={sec.key}
                    type="button"
                    onClick={() => setSelectedSection(sec.key)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 min-h-[40px] text-xs rounded-sm transition-colors text-left ${
                      active
                        ? 'bg-zinc-100 text-zinc-950 font-semibold'
                        : matchesSearch
                          ? 'text-zinc-300 hover:bg-[#121216] hover:text-white'
                          : 'text-zinc-600 hover:bg-[#121216] hover:text-zinc-400'
                    }`}
                  >
                    <span
                      className={`font-mono-tabular text-[11px] shrink-0 ${
                        active ? 'text-zinc-700' : 'text-amber-400/90'
                      }`}
                    >
                      {sec.num}
                    </span>
                    <span className="truncate">{sec.title}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Standard 1st vs 2nd Crossover Reference */}
          <div className="border border-zinc-800/80 bg-[#0b0b0e] p-5 rounded-sm space-y-3">
            <div className="space-y-1">
              <p className="font-mono-tabular text-[11px] text-amber-400">
                Padrão de Cruzamento · Oitavas
              </p>
              <h2 className="font-display text-sm font-semibold text-white">
                Como funciona o Mata-Mata (1º × 2º)
              </h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Os dois melhores de cada grupo avançam no modelo olímpico de chaves espelhadas:
                líderes enfrentam segundos colocados do grupo par.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1 text-[11px] font-mono-tabular">
              <div className="space-y-1 text-zinc-300">
                <p className="text-zinc-500">Chave Esquerda</p>
                <p>1º A × 2º B</p>
                <p>1º C × 2º D</p>
                <p>1º E × 2º F</p>
                <p>1º G × 2º H</p>
              </div>
              <div className="space-y-1 text-zinc-300">
                <p className="text-zinc-500">Chave Direita</p>
                <p>1º B × 2º A</p>
                <p>1º D × 2º C</p>
                <p>1º F × 2º E</p>
                <p>1º H × 2º G</p>
              </div>
            </div>

            <div className="pt-2 border-t border-zinc-800/80 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => navigate('/chaveamento')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 hover:text-amber-300 whitespace-nowrap shrink-0"
              >
                <span>Ver chaveamento</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/grupos')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white whitespace-nowrap shrink-0"
              >
                <span>Explorar grupos</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </aside>

        {/* Main Reading Column */}
        <div className="lg:col-span-8 space-y-8">
          {visibleSections.length === 0 ? (
            <div className="border border-zinc-800 bg-[#0b0b0e] p-8 rounded-sm text-center space-y-3">
              <p className="font-display text-lg font-semibold text-white">
                Nenhum trecho encontrado para &ldquo;{searchQuery}&rdquo;
              </p>
              <p className="text-xs text-zinc-400">
                Tente buscar por outra palavra ou visualize todos os capítulos do regulamento.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedSection('all');
                }}
                className="px-4 py-2 text-xs font-semibold bg-zinc-100 text-zinc-950 rounded-sm hover:bg-white transition-colors"
              >
                Limpar filtros
              </button>
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/80 border-t border-b border-zinc-800/80">
              {visibleSections.map((sec) => {
                const body = config.regulation[sec.key] || 'Normas em atualização pela organização.';
                return (
                  <article key={sec.key} className="py-8 first:pt-6 space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                        <span className="font-mono-tabular text-amber-400 mr-2.5 text-base sm:text-lg">
                          {sec.num}.
                        </span>
                        <HighlightText text={sec.title} query={searchQuery} />
                      </h2>
                      {selectedSection !== 'all' && (
                        <button
                          type="button"
                          onClick={() => setSelectedSection('all')}
                          className="text-xs text-zinc-400 hover:text-white underline underline-offset-4 whitespace-nowrap shrink-0"
                        >
                          Ver todos os capítulos
                        </button>
                      )}
                    </div>
                    <p className="text-sm sm:text-[15px] text-zinc-300 leading-[1.78] whitespace-pre-line max-w-prose">
                      <HighlightText text={body} query={searchQuery} />
                    </p>
                  </article>
                );
              })}
            </div>
          )}

          {/* Institutional Integrity Note */}
          <footer className="border border-zinc-800/80 bg-[#0b0b0e] p-6 rounded-sm space-y-2 text-xs text-zinc-400 leading-relaxed">
            <p className="font-semibold text-zinc-200">
              Registro oficial e sigilo durante a votação
            </p>
            <p>
              Cada dispositivo recebe um identificador próprio e registra no máximo 1 voto por grupo
              ou confronto eliminatório diretamente no banco de dados oficial do campeonato. As
              parciais permanecem ocultas ao público até o encerramento e publicação oficial pela
              organização ({config.organizer}).
            </p>
          </footer>
        </div>
      </div>
    </motion.div>
  );
}
