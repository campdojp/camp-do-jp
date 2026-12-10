import { motion } from 'motion/react';
import type { ChampionshipConfig } from '../types/championship';

interface RegulationPageProps {
  config: ChampionshipConfig;
}

const SECTIONS: { key: keyof ChampionshipConfig['regulation']; title: string }[] = [
  { key: 'generalRules', title: '01. Regras Gerais' },
  { key: 'participationRules', title: '02. Regras de Participação' },
  { key: 'evaluationCriteria', title: '03. Critérios de Avaliação' },
  { key: 'groupFormat', title: '04. Funcionamento dos Grupos' },
  { key: 'votingFormat', title: '05. Funcionamento da Votação' },
  { key: 'tiebreakers', title: '06. Critérios de Desempate' },
  { key: 'schedule', title: '07. Cronograma Oficial' },
  { key: 'disqualificationRules', title: '08. Regras de Desclassificação' },
];

export function RegulationPage({ config }: RegulationPageProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-5xl mx-auto px-4 sm:px-6 pt-10 space-y-12"
    >
      <div className="space-y-3 border-b border-zinc-800/80 pb-8">
        <p className="text-xs text-zinc-500">
          Documento Oficial · {config.organizer} · {config.edition}
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
          Regulamento do Campeonato
        </h1>
        <p className="text-sm text-zinc-400 leading-relaxed max-w-2xl">
          Normas, formatos de chave, critérios de avaliação e regras de votação válidas para a
          edição vigente do CAMP JP. Conteúdo editável diretamente pela administração.
        </p>
      </div>

      <div className="divide-y divide-zinc-800/80 border-b border-zinc-800/80">
        {SECTIONS.map((sec) => (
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
          Nota técnica sobre integridade e identificação anônima
        </p>
        <p>
          A votação pública combina sessão anônima assinada no servidor, verificação humana
          obrigatória, limitação de requisições e chave única por grupo no banco de dados. Como
          toda votação aberta sem exigência de conta individual verificada por login, o
          identificador de navegador reduz abusos casuais e automação, mas não garante que um
          dispositivo ou rede equivalha estritamente a uma única pessoa física.
        </p>
      </div>
    </motion.div>
  );
}
