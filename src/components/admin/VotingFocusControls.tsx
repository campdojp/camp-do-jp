import { Clock, Eye, EyeOff, Pause, Play, RefreshCw, Sparkles, Vote } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getMatchupSeedLabels } from '../../config/constants';
import { resolveFocusScope } from '../../server/votingFocusRotation';
import {
  ensureChampionshipInitialized,
  updateVotingFocusConfig,
} from '../../services/championshipService';
import type {
  ChampionshipConfig,
  Group,
  Matchup,
  VotingFocusScope,
} from '../../types/championship';
import type { AdminActionRunner } from './adminUtils';

interface VotingFocusControlsProps {
  config: ChampionshipConfig;
  groups: Group[];
  matchups?: Matchup[];
  isPreviewDemo: boolean;
  busyAction: string | null;
  nowMs: number;
  runAction: AdminActionRunner;
  onConfigConfirmed?: (saved: ChampionshipConfig) => void;
  onRefreshDue?: () => void;
  variant?: 'bar' | 'panel';
  extraActions?: React.ReactNode;
}

function formatRemainingDuration(ms: number): string {
  const safeSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(safeSeconds / 3600);
  const mins = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

function statusLabel(st?: string): string {
  if (st === 'open') return 'Aberta';
  if (st === 'closed') return 'Encerrada';
  return 'Agendada';
}

export function VotingFocusControls({
  config,
  groups,
  matchups = [],
  isPreviewDemo,
  busyAction,
  nowMs,
  runAction,
  onConfigConfirmed,
  onRefreshDue,
  variant = 'bar',
  extraActions,
}: VotingFocusControlsProps) {
  const votingFocusActive = Boolean(
    config.votingFocusEnabled ?? config.votingFocusMode ?? config.preRegistrationHidden,
  );
  const focusScope = resolveFocusScope(config);
  const hasRoundOf32 =
    config.tournamentFormat === '64_8x8' || matchups.some((m) => m.stage === 'round_of_32');

  const scopeOptions: Array<{ id: VotingFocusScope; label: string }> = useMemo(() => {
    const base: Array<{ id: VotingFocusScope; label: string }> = [
      { id: 'groups', label: 'Grupos (A–H)' },
    ];
    if (hasRoundOf32) {
      base.push({ id: 'round_of_32', label: '16-avos (T1–T16)' });
    }
    base.push(
      { id: 'round_of_16', label: 'Oitavas (O1–O8)' },
      { id: 'quarterfinals', label: 'Quartas' },
      { id: 'semifinals', label: 'Semis' },
      { id: 'final', label: 'Final' },
    );
    return base;
  }, [hasRoundOf32]);

  const targetOptions = useMemo(() => {
    if (focusScope === 'groups') {
      return [...groups]
        .sort((a, b) => a.order - b.order)
        .map((g) => ({
          id: g.id.toLowerCase(),
          label: g.name,
          status: statusLabel(g.votingStatus),
        }));
    }

    const sortedMatchups = [...matchups].sort((a, b) => a.matchOrder - b.matchOrder);
    const matchingStage =
      focusScope === 'knockout'
        ? sortedMatchups
        : sortedMatchups.filter((m) => m.stage === focusScope);

    if (matchingStage.length > 0) {
      return matchingStage.map((m) => {
        const seeds = getMatchupSeedLabels(m.id, hasRoundOf32);
        return {
          id: m.id.toLowerCase(),
          label: `${m.label} (${seeds.seedA} × ${seeds.seedB})`,
          status: statusLabel(m.votingStatus),
        };
      });
    }

    if (focusScope === 'round_of_32') {
      return Array.from({ length: 16 }, (_, i) => {
        const id = `t${i + 1}`;
        const seeds = getMatchupSeedLabels(id, true);
        return {
          id,
          label: `16-avos · Confronto ${String(i + 1).padStart(2, '0')} (${seeds.seedA} × ${seeds.seedB})`,
          status: 'Agendada',
        };
      });
    }
    if (focusScope === 'quarterfinals') {
      return Array.from({ length: 4 }, (_, i) => ({
        id: `q${i + 1}`,
        label: `Quartas · Confronto 0${i + 1}`,
        status: 'Agendada',
      }));
    }
    if (focusScope === 'semifinals') {
      return Array.from({ length: 2 }, (_, i) => ({
        id: `s${i + 1}`,
        label: `Semifinal 0${i + 1}`,
        status: 'Agendada',
      }));
    }
    if (focusScope === 'final') {
      return [{ id: 'f1', label: 'Grande Final', status: 'Agendada' }];
    }
    return Array.from({ length: 8 }, (_, i) => {
      const id = `o${i + 1}`;
      const seeds = getMatchupSeedLabels(id, hasRoundOf32);
      return {
        id,
        label: `Oitavas · Confronto 0${i + 1} (${seeds.seedA} × ${seeds.seedB})`,
        status: 'Agendada',
      };
    });
  }, [focusScope, groups, hasRoundOf32, matchups]);

  const rawTargetId = (config.votingFocusGroupId || '').trim().toLowerCase();
  const focusTargetId = targetOptions.some((t) => t.id === rawTargetId)
    ? rawTargetId
    : targetOptions[0]?.id || 'a';

  const autoRotate = Boolean(config.votingFocusAutoRotate);
  const autoPaused = Boolean(config.votingFocusAutoPaused);
  const intervalMinutes =
    typeof config.votingFocusIntervalMinutes === 'number' &&
    Number.isFinite(config.votingFocusIntervalMinutes)
      ? Math.max(1, Math.min(1440, Math.round(config.votingFocusIntervalMinutes)))
      : 10;

  const [customMinutesInput, setCustomMinutesInput] = useState<string>(String(intervalMinutes));
  const triggeredRefreshForSwitchMsRef = useRef<number>(0);

  useEffect(() => {
    setCustomMinutesInput(String(intervalMinutes));
  }, [intervalMinutes]);

  const nextSwitchAtMs =
    typeof config.votingFocusNextSwitchAtMs === 'number' ? config.votingFocusNextSwitchAtMs : 0;
  const remainingPausedMs =
    typeof config.votingFocusRemainingMs === 'number' ? config.votingFocusRemainingMs : 0;

  const activeRemainingMs =
    votingFocusActive && autoRotate && !autoPaused && nextSwitchAtMs > 0
      ? Math.max(0, nextSwitchAtMs - nowMs)
      : 0;

  useEffect(() => {
    if (!votingFocusActive || !autoRotate || autoPaused || nextSwitchAtMs <= 0) return;
    if (nowMs >= nextSwitchAtMs && triggeredRefreshForSwitchMsRef.current !== nextSwitchAtMs) {
      triggeredRefreshForSwitchMsRef.current = nextSwitchAtMs;
      onRefreshDue?.();
    }
  }, [votingFocusActive, autoRotate, autoPaused, nextSwitchAtMs, nowMs, onRefreshDue]);

  const applyPatch = (
    actionKey: string,
    patch: Partial<ChampionshipConfig>,
    successMsg: string,
  ) => {
    void runAction(
      actionKey,
      async () => {
        if (isPreviewDemo) {
          await ensureChampionshipInitialized(false);
        }
        const saved = await updateVotingFocusConfig(patch);
        onConfigConfirmed?.(saved);
      },
      successMsg,
    );
  };

  const handleApplyCustomInterval = () => {
    const parsed = Number(customMinutesInput);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 1440) {
      setCustomMinutesInput(String(intervalMinutes));
      return;
    }
    const rounded = Math.round(parsed);
    setCustomMinutesInput(String(rounded));
    applyPatch(
      'voting-focus-interval',
      { votingFocusIntervalMinutes: rounded },
      `Intervalo da alternância automática definido para ${rounded} minuto(s).`,
    );
  };

  const activeTarget = targetOptions.find((t) => t.id === focusTargetId);
  const activeTargetLabel = activeTarget?.label || focusTargetId.toUpperCase();

  const containerClass =
    variant === 'panel'
      ? 'studio-panel p-5 rounded-sm space-y-4'
      : `rounded-sm border p-4 sm:p-5 space-y-4 transition-colors ${
          votingFocusActive
            ? 'border-amber-400/60 bg-[#13110b]'
            : 'border-zinc-800/80 bg-[#0b0b0e]'
        }`;

  return (
    <div className={containerClass}>
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-amber-300">
            <Vote className="w-4 h-4 shrink-0" />
            <span>
              Foco da Votação na Home:{' '}
              {votingFocusActive ? 'ATIVO' : 'DESATIVADO'}
            </span>
            {votingFocusActive && autoRotate && (
              <span className="font-mono-tabular text-[11px] text-emerald-300">
                ·{' '}
                {autoPaused
                  ? `Pausada (${formatRemainingDuration(remainingPausedMs || intervalMinutes * 60_000)})`
                  : nextSwitchAtMs > 0
                    ? `Troca em ${formatRemainingDuration(activeRemainingMs)} (${intervalMinutes}m)`
                    : `Auto ${intervalMinutes}m`}
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-300 max-w-2xl leading-relaxed">
            Em destaque para todos os visitantes:{' '}
            <strong className="text-white">{activeTargetLabel}</strong>. Você pode focar um grupo ou
            uma chave das Oitavas / Mata-Mata mesmo antes da abertura oficial.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!(votingFocusActive && focusScope === 'round_of_16') && (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                const firstR16 =
                  matchups.find((m) => m.stage === 'round_of_16')?.id || 'o1';
                applyPatch(
                  'voting-focus-oitavas-quick',
                  {
                    votingFocusEnabled: true,
                    votingFocusMode: true,
                    votingFocusScope: 'round_of_16',
                    votingFocusGroupId: firstR16,
                  },
                  'Foco da Home atualizado para as Oitavas de Final!',
                );
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/50 text-amber-200 rounded-sm whitespace-nowrap transition-colors disabled:opacity-45"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Focar Oitavas Agora</span>
            </button>
          )}

          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => {
              const nextFocus = !votingFocusActive;
              applyPatch(
                'voting-focus-toggle',
                {
                  votingFocusEnabled: nextFocus,
                  votingFocusMode: nextFocus,
                  votingFocusScope: focusScope,
                  votingFocusGroupId: focusTargetId,
                },
                nextFocus
                  ? `Foco da Votação ATIVADO! ${activeTargetLabel} em destaque no topo.`
                  : 'Foco da Votação desativado.',
              );
            }}
            className={`min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-sm border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 ${
              votingFocusActive
                ? 'bg-amber-400 hover:bg-amber-300 border-amber-300 text-zinc-950'
                : 'bg-[#121216] hover:border-amber-400/70 border-zinc-700 text-zinc-100'
            }`}
          >
            {votingFocusActive ? (
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Eye className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {busyAction === 'voting-focus-toggle'
                ? 'Salvando...'
                : votingFocusActive
                  ? 'Desativar Foco'
                  : 'Ativar Foco na Home'}
            </span>
          </button>

          {extraActions}
        </div>
      </div>

      {/* Scope & Target Selection Row */}
      <div className="pt-3 border-t border-zinc-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Fase em foco"
          className="inline-flex flex-wrap items-center gap-1 p-1 border border-zinc-800 bg-[#08080a] rounded-sm text-xs"
        >
          {scopeOptions.map((opt) => {
            const active = focusScope === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  const defaultTarget =
                    opt.id === 'groups'
                      ? groups[0]?.id || 'a'
                      : opt.id === 'round_of_32'
                        ? 't1'
                        : opt.id === 'round_of_16'
                          ? 'o1'
                          : opt.id === 'quarterfinals'
                            ? 'q1'
                            : opt.id === 'semifinals'
                              ? 's1'
                              : 'f1';
                  applyPatch(
                    `voting-focus-scope-${opt.id}`,
                    {
                      votingFocusScope: opt.id,
                      votingFocusGroupId: defaultTarget,
                    },
                    `Escopo do Foco alterado para ${opt.label}.`,
                  );
                }}
                className={`min-h-[34px] px-3 py-1 rounded-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-45 ${
                  active
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <select
          aria-label="Grupo ou confronto em destaque no Foco da Votação"
          disabled={Boolean(busyAction)}
          value={focusTargetId}
          onChange={(e) => {
            const nextId = e.target.value;
            const nextName =
              targetOptions.find((t) => t.id === nextId)?.label || nextId.toUpperCase();
            applyPatch(
              'voting-focus-target',
              {
                votingFocusScope: focusScope,
                votingFocusGroupId: nextId,
              },
              autoRotate && votingFocusActive && !autoPaused
                ? `Destaque alterado para ${nextName}. Novo ciclo de ${intervalMinutes} min iniciado.`
                : `Destaque atualizado para ${nextName}.`,
            );
          }}
          className="min-h-[38px] px-3 py-1.5 text-xs bg-[#121216] border border-zinc-700 rounded-sm text-white min-w-[240px]"
        >
          {targetOptions.map((opt) => (
            <option key={opt.id} value={opt.id}>
              Destacar: {opt.label} ({opt.status})
            </option>
          ))}
        </select>
      </div>

      {/* Automatic Server-Synced Rotation Controls */}
      <div className="pt-3 border-t border-zinc-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => {
              const nextAuto = !autoRotate;
              applyPatch(
                'voting-focus-auto-toggle',
                nextAuto
                  ? {
                      votingFocusEnabled: true,
                      votingFocusMode: true,
                      votingFocusScope: focusScope,
                      votingFocusGroupId: focusTargetId,
                      votingFocusAutoRotate: true,
                      votingFocusAutoPaused: false,
                      votingFocusIntervalMinutes: intervalMinutes,
                    }
                  : {
                      votingFocusAutoRotate: false,
                      votingFocusAutoPaused: false,
                    },
                nextAuto
                  ? `Alternância automática ativada (${intervalMinutes} min por item).`
                  : 'Alternância automática desativada. O destaque permanecerá fixo.',
              );
            }}
            className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border font-semibold transition-colors whitespace-nowrap disabled:opacity-45 ${
              autoRotate && votingFocusActive
                ? 'border-emerald-500/60 bg-emerald-950/35 text-emerald-200 hover:bg-emerald-950/55'
                : 'border-zinc-700 bg-[#121216] text-zinc-200 hover:border-amber-400/60'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>
              {autoRotate
                ? 'Desativar Alternância Automática'
                : 'Alternar Entre Chaves Automaticamente'}
            </span>
          </button>

          {autoRotate && votingFocusActive && (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                const nextPaused = !autoPaused;
                applyPatch(
                  'voting-focus-pause',
                  { votingFocusAutoPaused: nextPaused },
                  nextPaused
                    ? 'Alternância automática pausada.'
                    : 'Alternância automática retomada.',
                );
              }}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border font-semibold transition-colors whitespace-nowrap disabled:opacity-45 ${
                autoPaused
                  ? 'border-amber-400/70 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                  : 'border-zinc-700 bg-[#121216] text-zinc-200 hover:border-zinc-500'
              }`}
            >
              {autoPaused ? (
                <Play className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Pause className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{autoPaused ? 'Retomar Troca' : 'Pausar Troca'}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          <span className="text-zinc-400">Ciclo:</span>

          {[10, 20].map((presetMin) => {
            const active = intervalMinutes === presetMin;
            return (
              <button
                key={presetMin}
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() =>
                  applyPatch(
                    `voting-focus-preset-${presetMin}`,
                    { votingFocusIntervalMinutes: presetMin },
                    `Intervalo de alternância atualizado para ${presetMin} minutos.`,
                  )
                }
                className={`min-h-[34px] px-2.5 py-1 rounded-sm border font-mono-tabular font-semibold transition-colors disabled:opacity-45 ${
                  active
                    ? 'border-amber-400 bg-amber-400 text-zinc-950'
                    : 'border-zinc-700 bg-[#121216] text-zinc-200 hover:border-amber-400/60'
                }`}
              >
                {presetMin}m
              </button>
            );
          })}

          <div className="inline-flex items-center gap-1.5">
            <input
              type="number"
              min={1}
              max={1440}
              step={1}
              aria-label="Intervalo personalizado em minutos"
              disabled={Boolean(busyAction)}
              value={customMinutesInput}
              onChange={(e) => setCustomMinutesInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyCustomInterval();
                }
              }}
              className="w-16 min-h-[34px] px-2 py-1 bg-[#121216] border border-zinc-700 rounded-sm text-white font-mono-tabular text-xs"
            />
            <span className="text-zinc-400">min</span>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={handleApplyCustomInterval}
              className="min-h-[34px] px-2.5 py-1 rounded-sm border border-zinc-700 bg-[#121216] hover:border-amber-400/60 text-zinc-100 font-semibold transition-colors disabled:opacity-45"
            >
              OK
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
