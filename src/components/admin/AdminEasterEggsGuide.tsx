import {
  ChevronDown,
  Clapperboard,
  Keyboard,
  Palette,
  Sparkles,
  Zap,
} from 'lucide-react';
import { SITE_THEMES, type SiteThemeId, useTheme } from '../../context/ThemeContext';

interface GlobalEggDoc {
  title: string;
  trigger: string;
  effect: string;
}

interface ThemeSecretDoc {
  themeId: SiteThemeId;
  whereToClick: string;
  secretName: string;
  utility: string;
}

const GLOBAL_EASTER_EGGS: GlobalEggDoc[] = [
  {
    title: 'Estúdio Secreto @JPEdits00 (Claquete + Beat-Sync Pro + Ranking Top 15)',
    trigger:
      'Dê 5 cliques rápidos na logo "CAMP JP" no topo OU clique no relógio "00:24:00" no rodapé OU digite "jp00" / "jpedits" fora de caixas de texto.',
    effect:
      'Abre a janela secreta dos bastidores com Claquete interativa, minigame Beat-Sync Pro, Ranking Global Top 15 e atalhos rápidos de filtro.',
  },
  {
    title: 'Código Konami (Direto no Beat-Sync Pro)',
    trigger: 'Pressione no teclado: ↑ ↑ ↓ ↓ ← → ← → B A (em qualquer página pública).',
    effect: 'Abre diretamente na aba do minigame Beat-Sync Pro pronto para jogar.',
  },
  {
    title: 'Atalhos Secretos de Teclado',
    trigger:
      'Digite "ouro" (Ouro Imperial), "cinema" ou "pb" (Película 35mm P&B) ou "2026" / "anonovo" (Ativa brilho dourado especial).',
    effect:
      'Alterna instantaneamente os visuais do estúdio sem precisar abrir a tela de Configurações.',
  },
];

const THEME_SECRET_DOCS: ThemeSecretDoc[] = [
  {
    themeId: 'dourado',
    whereToClick: 'Na Home (/), clique no texto "@JPEdits00" ao lado do cronômetro no card principal.',
    secretName: 'Projeção Imperial · Líderes & Panorama',
    utility:
      'Painel executivo rápido mostrando formato ativo, grupos/duelos abertos, editores classificados e acesso direto por grupo.',
  },
  {
    themeId: 'claro',
    whereToClick:
      'Na página Regulamento (/regulamento), clique no selo superior "Documento Oficial · ...".',
    secretName: 'Guia Rápido · Resumo do Regulamento',
    utility:
      'Gera uma cola condensada dos capítulos principais (01, 03, 04, 05, 06 e 08) com botão para copiar tudo com 1 clique.',
  },
  {
    themeId: 'escuro',
    whereToClick:
      'Dentro de qualquer Grupo (/grupos/a etc.), clique no título dourado "Chave A" (ou Chave B–H).',
    secretName: 'Modo Luz Apagada ON',
    utility:
      'Ativa/desativa um véu de sala escura que reduz o brilho da página ao redor para assistir às edições sem distrações.',
  },
  {
    themeId: 'pb',
    whereToClick:
      'Na barra superior de qualquer página, clique em "· @JPEdits00" ao lado da logo CAMP JP.',
    secretName: 'Comparador Split 35mm (Edição A × Edição B)',
    utility:
      'Abre dois players lado a lado para escolher quaisquer 2 editores do campeonato e comparar ritmo, cuts e sound design.',
  },
  {
    themeId: 'esmeralda',
    whereToClick:
      'No painel de Comunidade & Chat ao Vivo (Home ou páginas públicas), clique no ponto verde pulsante ao lado de "Ao Vivo".',
    secretName: 'Radar Ao Vivo · Votações Abertas',
    utility:
      'Lista em tempo real todas as chaves e confrontos do mata-mata que estão abertos neste exato segundo com botão direto "Votar".',
  },
  {
    themeId: 'carmesim',
    whereToClick: 'No Chaveamento (/chaveamento), clique em qualquer placa "VS" entre dois editores.',
    secretName: 'Simulador de Chave & Caminho até a Final',
    utility:
      'Traça automaticamente passo a passo toda a rota daquele confronto até a Grande Final (Oitavas/16-avos → Quartas → Semi → Final).',
  },
];

export function AdminEasterEggsGuide({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { theme, setTheme } = useTheme();

  return (
    <details
      open={defaultOpen}
      className="studio-panel rounded-sm group overflow-hidden text-xs"
    >
      <summary className="px-5 py-4 flex items-center justify-between gap-3 cursor-pointer select-none hover:bg-[#111116] transition-colors">
        <div className="flex items-center gap-2.5 min-w-0">
          <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <span className="font-display text-sm font-semibold text-white">
              Guia Privado · Todos os Easter Eggs &amp; Modos Secretos (Somente Admin)
            </span>
            <p className="text-[11px] text-zinc-400 truncate">
              Lista completa dos gatilhos ocultos, Beat-Sync e das 6 utilidades exclusivas por tema.
            </p>
          </div>
        </div>
        <ChevronDown className="w-4 h-4 text-zinc-400 transition-transform group-open:rotate-180 shrink-0" />
      </summary>

      <div className="p-5 border-t border-zinc-800/80 space-y-6">
        {/* 1. Global Easter Eggs */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-amber-400 font-semibold">
            <Clapperboard className="w-4 h-4 shrink-0" />
            <span>Easter Eggs Globais (funcionam em qualquer tema)</span>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {GLOBAL_EASTER_EGGS.map((egg) => (
              <div
                key={egg.title}
                className="border border-zinc-800 bg-[#08080a] p-3.5 rounded-sm space-y-1.5"
              >
                <div className="flex items-center gap-2 font-semibold text-white">
                  {egg.title.includes('Konami') ? (
                    <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : egg.title.includes('Teclado') ? (
                    <Keyboard className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <Clapperboard className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                  <span>{egg.title}</span>
                </div>
                <p className="text-zinc-300">
                  <strong className="text-amber-300">Como ativar:</strong> {egg.trigger}
                </p>
                <p className="text-zinc-400">
                  <strong className="text-zinc-300">O que faz:</strong> {egg.effect}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* 2. Per-Theme Exclusive Secret Modes */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-amber-400 font-semibold">
              <Palette className="w-4 h-4 shrink-0" />
              <span>6 Segredos Exclusivos por Tema (só ativam com o respectivo tema ativo)</span>
            </div>
            <span className="font-mono-tabular text-[11px] text-zinc-400">
              Tema atual: <strong className="text-white">{theme}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {THEME_SECRET_DOCS.map((doc) => {
              const meta = SITE_THEMES.find((t) => t.id === doc.themeId);
              const isCurrent = theme === doc.themeId;
              return (
                <div
                  key={doc.themeId}
                  className={`border rounded-sm p-3.5 space-y-2 ${
                    isCurrent
                      ? 'border-amber-400/60 bg-amber-400/5'
                      : 'border-zinc-800 bg-[#08080a]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        style={{ backgroundColor: meta?.swatches[2] || '#fbbf24' }}
                        className="w-3 h-3 rounded-sm shrink-0 border border-white/20"
                      />
                      <span className="font-semibold text-white truncate">
                        {meta?.name || doc.themeId}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTheme(doc.themeId)}
                      className={`px-2 py-1 text-[10px] font-mono-tabular font-semibold rounded-sm shrink-0 transition-colors ${
                        isCurrent
                          ? 'bg-amber-400 text-zinc-950'
                          : 'border border-zinc-700 text-zinc-300 hover:border-amber-400 hover:text-amber-300'
                      }`}
                    >
                      {isCurrent ? 'TEMA ATIVO' : 'Testar Tema'}
                    </button>
                  </div>

                  <p className="text-amber-300 font-medium">{doc.secretName}</p>
                  <p className="text-zinc-300 leading-relaxed">
                    <strong className="text-zinc-100">Gatilho:</strong> {doc.whereToClick}
                  </p>
                  <p className="text-zinc-400 leading-relaxed">
                    <strong className="text-zinc-300">Utilidade:</strong> {doc.utility}
                  </p>
                  {meta && (
                    <p className="text-[11px] text-zinc-500 pt-1 border-t border-zinc-800/70">
                      Efeito passivo do tema: {meta.featureDescription}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </details>
  );
}
