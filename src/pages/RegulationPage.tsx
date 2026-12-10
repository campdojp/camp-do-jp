import { motion } from 'motion/react';
import { useState } from 'react';
import type { ChampionshipConfig } from '../types/championship';

interface RegulationPageProps {
  config: ChampionshipConfig;
}

const SECTIONS: { key: keyof ChampionshipConfig['regulation']; shortLabel: string; title: string }[] = [
  { key: 'generalRules', shortLabel: '01. Gerais', title: '01. Regras Gerais' },
  { key: 'participationRules', shortLabel: '02. Participação', title: '02. Regras de Participação' },
  { key: 'evaluationCriteria', shortLabel: '03. Avaliação', title: '03. Critérios de Avaliação' },
  { key: 'groupFormat', shortLabel: '04. Grupos', title: '04. Funcionamento dos Grupos' },
  { key: 'votingFormat', shortLabel: '05. Votação', title: '05. Funcionamento da Votação' },
  { key: 'tiebreakers', shortLabel: '06. Desempate', title: '06. Critérios de Desempate' },
  { key: 'schedule', shortLabel: '07. Cronograma', title: '07. Cronograma Oficial' },
  { key: 'disqualificationRules', shortLabel: '08. Desclassificação', title: '08. Regras de Desclassificação' },
];

export function RegulationPage({ config }: RegulationPageProps) {
  const [selectedSection, setSelectedSection] = useState<'all' | keyof ChampionshipConfig['regulation']>('all');

  const visibleSections =
    selectedSection === 'all'
      ? SECTIONS
      : SECTIONS.filter((sec) => sec.key === selectedSection);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-5xl mx-auto px-4 sm:px-6 pt-10 space-y-8"
    >
      <div className="space-y-3 border-b border-zinc-800/80 pb-6">
        <p className="text-xs font-mono-tabular text-amber-400">
          Documento Oficial · {config.title} · {config.organizer} · {config.edition}
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
          Regulamento do Campeonato
        </h1>
        <p className="text-sm text-zinc-400 leading-relaxed max-w-2xl">
          Selecione um tópico no menu acima para ir direto ao ponto desejado ou visualize todas as
          normas oficiais válidas para esta edição.
        </p>
      </div>

      {/* Top Section Selector */}
      <nav
        aria-label="Selecionar tópico do regulamento"
        className="border border-zinc-800/90 bg-[#0b0b0e] p-2 rounded-sm flex flex-wrap items-center gap-1.5"
      >
        <button
          type="button"
          onClick={() => setSelectedSection('all')}
          className={`px-3 py-1.5 text-xs font-medium rounded-sm whitespace-nowrap transition-colors ${
            selectedSection === 'all'
              ? 'bg-amber-400 text-zinc-950 font-semibold'
              : 'text-zinc-400 hover:text-white hover:bg-[#121216]'
          }`}
        >
          Ver Tudo (01–08)
        </button>

        {SECTIONS.map((sec) => {
          const active = selectedSection === sec.key;
          return (
            <button
              key={sec.key}
              type="button"
              onClick={() => setSelectedSection(sec.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm whitespace-nowrap transition-colors ${
                active
                  ? 'bg-zinc-100 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-white hover:bg-[#121216]'
              }`}
            >
              {sec.shortLabel}
            </button>
          );
        })}
      </nav>

      <div className="divide-y divide-zinc-800/80 border-b border-zinc-800/80">
        {visibleSections.map((sec) => (
          <section key={sec.key} className="py-8 grid grid-cols-1 md:grid-cols-12 gap-4">
            <h2 className="md:col-span-4 font-display text-lg font-semibold text-white">
              {sec.title}
            </h2>
            <p className="md:col-span-8 text-sm text-zinc-300 leading-relaxed whitespace-pre-line">
              {config.regulation[sec.key]}
            </p>
          </section>
        ))}
      </div>

      <div className="border border-zinc-800/80 bg-[#0b0b0e] p-6 rounded-sm space-y-2 text-xs text-zinc-400 leading-relaxed">
        <p className="font-medium text-zinc-200">
          Registro oficial e 1 voto por dispositivo
        </p>
        <p>
          Cada dispositivo recebe um identificador único e registra no máximo 1 voto por grupo ou
          confronto eliminatório diretamente no banco de dados oficial do campeonato, mantendo as
          parciais protegidas até a publicação pela organização.
        </p>
      </div>
    </motion.div>
  );
}
