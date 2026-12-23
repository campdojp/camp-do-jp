import {
  ArrowRight,
  BookOpen,
  Check,
  Columns2,
  Compass,
  Copy,
  EyeOff,
  GitBranch,
  Radar,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ROUND_OF_16_SEEDS, ROUND_OF_32_SEEDS } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import { playStudioTone, useTheme, type SiteThemeId } from '../context/ThemeContext';
import type { ChampionshipConfig, Group, Matchup, Participant } from '../types/championship';
import { getGroupPublicState, getKnockoutStageLabel, getVotingStatusInfo } from '../utils/votingRules';
import { ParticipantAvatar } from './ParticipantAvatar';
import { YouTubePlayer } from './YouTubePlayer';

export interface ThemeSecretEventDetail {
  theme: SiteThemeId;
  matchupId?: string;
  matchupLabel?: string;
  source?: string;
}

interface ThemeSecretFeaturesProps {
  config: ChampionshipConfig;
  groups: Group[];
  matchups: Matchup[];
  participants: Participant[];
  isPreviewDemo: boolean;
}

export function ThemeSecretFeatures({
  config,
  groups,
  matchups,
  participants,
  isPreviewDemo,
}: ThemeSecretFeaturesProps) {
  const { navigate } = useRouter();
  const { theme, soundEnabled } = useTheme();
  const [activeSecret, setActiveSecret] = useState<ThemeSecretEventDetail | null>(null);
  const [cinemaDim, setCinemaDim] = useState(false);

  // Split 35mm comparator state (pb theme)
  const realParticipants = useMemo(
    () => participants.filter((p) => !p.isDemo),
    [participants],
  );
  const poolParticipants = realParticipants.length >= 2 ? realParticipants : participants;
  const [splitAId, setSplitAId] = useState<string>('');
  const [splitBId, setSplitBId] = useState<string>('');
  const [copiedSummary, setCopiedSummary] = useState(false);

  useEffect(() => {
    if (!splitAId && poolParticipants[0]) setSplitAId(poolParticipants[0].id);
    if (!splitBId && poolParticipants[1]) setSplitBId(poolParticipants[1].id);
  }, [poolParticipants, splitAId, splitBId]);

  useEffect(() => {
    if (theme !== 'escuro' && cinemaDim) {
      setCinemaDim(false);
    }
  }, [theme, cinemaDim]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<ThemeSecretEventDetail>).detail;
      if (!detail || detail.theme !== theme) return;
      playStudioTone('click', soundEnabled);
      if (detail.theme === 'escuro') {
        setCinemaDim((prev) => !prev);
      } else if (detail.theme === 'anonovo') {
        window.dispatchEvent(new CustomEvent('campjp:fireworks-burst', { detail: { count: 4 } }));
      } else if (detail.theme !== 'natal') {
        setActiveSecret(detail);
      }
    };
    window.addEventListener('campjp:theme-secret', handler);
    return () => window.removeEventListener('campjp:theme-secret', handler);
  }, [theme, soundEnabled]);

  useEffect(() => {
    if (!activeSecret) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveSecret(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeSecret]);

  const nowMs = Date.now();
  const openGroups = groups.filter((g) => getGroupPublicState(g, isPreviewDemo, nowMs).kind === 'open');
  const openMatchups = matchups.filter((m) => getVotingStatusInfo(m, nowMs).effectiveStatus === 'open');

  const partA = poolParticipants.find((p) => p.id === splitAId) || poolParticipants[0];
  const partB = poolParticipants.find((p) => p.id === splitBId) || poolParticipants[1];

  const handleCopyCheatSheet = async () => {
    const summaryText = [
      `${config.title} · Resumo Oficial`,
      `• Geral: ${config.regulation.generalRules.slice(0, 140)}`,
      `• Avaliação: ${config.regulation.evaluationCriteria.slice(0, 140)}`,
      `• Grupos: ${config.regulation.groupFormat.slice(0, 140)}`,
      `• Desempate: ${config.regulation.tiebreakers.slice(0, 140)}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <>
      {/* Secret #3 (Escuro): Cinema Lights-Out Dimmer Veil */}
      {cinemaDim && theme === 'escuro' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-30 bg-black/55 backdrop-brightness-75 transition-opacity"
          />
          <button
            type="button"
            onClick={() => setCinemaDim(false)}
            className="fixed bottom-20 md:bottom-6 left-4 z-50 min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 border border-amber-400/60 bg-[#09090d] text-xs font-semibold text-amber-300 rounded-sm shadow-2xl"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>Luz Apagada ON · Acender</span>
          </button>
        </>
      )}

      {activeSecret && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[78] bg-black/85 sm:backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
        >
          <div
            data-preserve-dark="true"
            className="w-full max-w-3xl border border-amber-400/40 bg-[#0b0b0f] text-zinc-100 rounded-2xl overflow-hidden shadow-2xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col"
          >
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <div>
                  <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-amber-400">
                    RECURSO SECRETO DO TEMA
                  </p>
                  <h2 className="font-display text-base sm:text-lg font-bold text-white">
                    {activeSecret.theme === 'dourado' && 'Projeção Imperial · Líderes & Panorama'}
                    {activeSecret.theme === 'claro' && 'Guia Rápido · Resumo do Regulamento'}
                    {activeSecret.theme === 'pb' && 'Comparador Split 35mm (Edição A × Edição B)'}
                    {activeSecret.theme === 'esmeralda' && 'Radar Ao Vivo · Votações Abertas'}
                    {activeSecret.theme === 'carmesim' && 'Simulador de Chave & Caminho até a Final'}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveSecret(null)}
                aria-label="Fechar recurso secreto"
                className="w-9 h-9 inline-flex items-center justify-center text-zinc-400 hover:text-white rounded-full hover:bg-zinc-800/80"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 p-5 overflow-y-auto overscroll-contain space-y-5 text-xs">
              {/* 1. DOURADO: Live Standings & Projection Overview */}
              {activeSecret.theme === 'dourado' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono-tabular">
                    <div className="border border-zinc-800 bg-[#08080a] p-3 rounded-sm">
                      <p className="text-[10px] text-zinc-500">FORMATO</p>
                      <p className="text-sm font-bold text-amber-400">
                        {config.tournamentFormat === '64_8x8' ? '64 Vagas (8×8)' : '32 Vagas (8×4)'}
                      </p>
                    </div>
                    <div className="border border-zinc-800 bg-[#08080a] p-3 rounded-sm">
                      <p className="text-[10px] text-zinc-500">GRUPOS ABERTOS</p>
                      <p className="text-sm font-bold text-white">
                        {openGroups.length}/{groups.length}
                      </p>
                    </div>
                    <div className="border border-zinc-800 bg-[#08080a] p-3 rounded-sm">
                      <p className="text-[10px] text-zinc-500">DUELOS ABERTOS</p>
                      <p className="text-sm font-bold text-emerald-400">{openMatchups.length}</p>
                    </div>
                    <div className="border border-zinc-800 bg-[#08080a] p-3 rounded-sm">
                      <p className="text-[10px] text-zinc-500">EDITORES ATIVOS</p>
                      <p className="text-sm font-bold text-white">{realParticipants.length}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {groups.map((g) => {
                      const pub = getGroupPublicState(g, isPreviewDemo, nowMs);
                      const qualified = participants.filter((p) => p.groupId === g.id && p.qualified);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => {
                            setActiveSecret(null);
                            navigate(`/grupos/${g.id}`);
                          }}
                          className="p-3 border border-zinc-800 hover:border-amber-400/60 bg-[#08080a] rounded-sm text-left flex items-center justify-between gap-2 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-white">
                              {g.name}{' '}
                              <span className="font-normal text-zinc-400">· {pub.label}</span>
                            </p>
                            <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                              {qualified.length > 0
                                ? `Classificados: ${qualified.map((q) => q.name).join(', ')}`
                                : 'Em disputa / sigilo'}
                            </p>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2. CLARO: Executive Cheat-Sheet Summary */}
              {activeSecret.theme === 'claro' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-zinc-300">
                      Resumo prático dos pontos decisivos para competidores e votantes.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyCheatSheet()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-zinc-700 hover:border-amber-400 rounded-sm text-zinc-200"
                    >
                      {copiedSummary ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedSummary ? 'Resumo copiado' : 'Copiar cola rápida'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        { title: '01 · Gerais', text: config.regulation.generalRules },
                        { title: '03 · Avaliação', text: config.regulation.evaluationCriteria },
                        { title: '04 · Formato dos Grupos', text: config.regulation.groupFormat },
                        { title: '05 · Votação & Sigilo', text: config.regulation.votingFormat },
                        { title: '06 · Desempates', text: config.regulation.tiebreakers },
                        { title: '08 · Desclassificação', text: config.regulation.disqualificationRules },
                      ] as const
                    ).map((item) => (
                      <div
                        key={item.title}
                        className="border border-zinc-800 bg-[#08080a] p-3.5 rounded-sm space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5 text-amber-400 font-semibold">
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>{item.title}</span>
                        </div>
                        <p className="text-zinc-300 leading-relaxed line-clamp-4">{item.text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. P&B: Side-by-Side Split Edit Comparator */}
              {activeSecret.theme === 'pb' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1 block">
                      <span className="text-[11px] font-mono-tabular text-zinc-400">
                        EDIÇÃO A (LADO ESQUERDO)
                      </span>
                      <select
                        value={partA?.id || ''}
                        onChange={(e) => setSplitAId(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 bg-[#08080a] border border-zinc-700 rounded-sm text-white"
                      >
                        {poolParticipants.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.groupId.toUpperCase()})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-[11px] font-mono-tabular text-zinc-400">
                        EDIÇÃO B (LADO DIREITO)
                      </span>
                      <select
                        value={partB?.id || ''}
                        onChange={(e) => setSplitBId(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 bg-[#08080a] border border-zinc-700 rounded-sm text-white"
                      >
                        {poolParticipants.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.groupId.toUpperCase()})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[partA, partB].map((item, idx) =>
                      item ? (
                        <div
                          key={`${item.id}-${idx}`}
                          className="border border-zinc-800 bg-[#08080a] rounded-sm overflow-hidden space-y-3"
                        >
                          <YouTubePlayer
                            youtubeUrl={item.youtubeUrl}
                            title={item.editTitle}
                            participantName={item.name}
                          />
                          <div className="p-3.5 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ParticipantAvatar
                                name={item.name}
                                channelName={item.channelName}
                                avatarUrl={item.avatarUrl}
                                sizeClass="w-9 h-9"
                              />
                              <div className="min-w-0">
                                <p className="font-semibold text-white truncate">{item.name}</p>
                                <p className="text-[11px] text-zinc-400 truncate">
                                  {item.editTitle}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveSecret(null);
                                navigate(`/grupos/${item.groupId}`);
                              }}
                              className="min-h-[38px] px-3 py-1.5 text-[11px] font-semibold bg-zinc-100 text-zinc-950 rounded-sm shrink-0"
                            >
                              Ir ao Grupo
                            </button>
                          </div>
                        </div>
                      ) : null,
                    )}
                  </div>
                  <p className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                    <Columns2 className="w-3.5 h-3.5" />
                    <span>Compare ritmo, transições e sound design antes de votar.</span>
                  </p>
                </div>
              )}

              {/* 5. ESMERALDA: Live Open Voting Radar */}
              {activeSecret.theme === 'esmeralda' && (
                <div className="space-y-4">
                  <div className="border border-emerald-500/40 bg-emerald-950/15 p-3.5 rounded-sm flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-emerald-300 font-semibold">
                      <Radar className="w-4 h-4 animate-pulse" />
                      <span>
                        {openGroups.length + openMatchups.length} votações abertas ao vivo agora
                      </span>
                    </div>
                    <span className="font-mono-tabular text-[11px] text-zinc-400">Ao vivo</span>
                  </div>

                  {openGroups.length === 0 && openMatchups.length === 0 ? (
                    <p className="text-center py-6 text-zinc-400">
                      Nenhuma votação aberta neste exato momento.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {openGroups.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => {
                            setActiveSecret(null);
                            navigate(`/grupos/${g.id}`);
                          }}
                          className="w-full min-h-[46px] px-4 py-2.5 border border-zinc-800 hover:border-emerald-400/60 bg-[#08080a] rounded-sm flex items-center justify-between gap-2 text-left"
                        >
                          <span className="font-semibold text-white">{g.name} · Fase de Grupos</span>
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                            <span>Votar</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        </button>
                      ))}
                      {openMatchups.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setActiveSecret(null);
                            navigate(`/chaveamento?duelo=${m.id}`);
                          }}
                          className="w-full min-h-[46px] px-4 py-2.5 border border-zinc-800 hover:border-emerald-400/60 bg-[#08080a] rounded-sm flex items-center justify-between gap-2 text-left"
                        >
                          <span className="font-semibold text-white">
                            {m.label} · {getKnockoutStageLabel(m.stage)}
                          </span>
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                            <span>Votar no Duelo</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 6. CARMESIM: Knockout Seed Path Calculator */}
              {activeSecret.theme === 'carmesim' && (() => {
                const startId = activeSecret.matchupId || matchups[0]?.id || 'o1';
                const chain: Array<{ id: string; label: string; nextLabel?: string }> = [];
                const r32Map = ROUND_OF_32_SEEDS as Record<string, { nextId?: string } | undefined>;
                const r16Map = ROUND_OF_16_SEEDS as Record<string, { nextId?: string } | undefined>;
                const getNextMatchupId = (id: string): string | undefined => {
                  const r32 = r32Map[id];
                  if (r32?.nextId) return r32.nextId;
                  const r16 = r16Map[id];
                  if (r16?.nextId) return r16.nextId;
                  if (id === 'q1' || id === 'q2') return 's1';
                  if (id === 'q3' || id === 'q4') return 's2';
                  if (id === 's1' || id === 's2') return 'f1';
                  return undefined;
                };
                let cursor: string | undefined = startId;
                const safety = new Set<string>();
                while (cursor && !safety.has(cursor)) {
                  const curId: string = cursor;
                  safety.add(curId);
                  const found = matchups.find((m) => m.id === curId);
                  const nextId = getNextMatchupId(curId);
                  chain.push({
                    id: curId,
                    label: found?.label || curId.toUpperCase(),
                    nextLabel: nextId ? nextId.toUpperCase() : 'Campeão',
                  });
                  cursor = nextId;
                }
                return (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 text-zinc-300">
                      <GitBranch className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        Rota direta do confronto{' '}
                        <strong className="text-white">
                          {activeSecret.matchupLabel || startId.toUpperCase()}
                        </strong>{' '}
                        até a Grande Final:
                      </span>
                    </div>
                    <div className="space-y-2">
                      {chain.map((step, i) => (
                        <div
                          key={step.id}
                          className="border border-zinc-800 bg-[#08080a] px-4 py-3 rounded-sm flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono-tabular text-amber-400 font-bold">
                              0{i + 1}
                            </span>
                            <span className="font-semibold text-white">{step.label}</span>
                          </div>
                          <span className="font-mono-tabular text-zinc-400">
                            Avança → {step.nextLabel}
                          </span>
                        </div>
                      ))}
                    </div>
                    <p className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <Compass className="w-3.5 h-3.5 text-amber-400" />
                      <span>
                        Líderes e segundos colocados do mesmo grupo só se reencontram na Grande Final.
                      </span>
                    </p>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
