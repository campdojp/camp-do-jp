import { Clock, Eye, EyeOff, Pause, Play, RefreshCw, Vote } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  ensureChampionshipInitialized,
  updateVotingFocusConfig,
} from '../../services/championshipService';
import type { ChampionshipConfig, Group } from '../../types/championship';
import type { AdminActionRunner } from './adminUtils';

interface VotingFocusControlsProps {
  config: ChampionshipConfig;
  groups: Group[];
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

export function VotingFocusControls({
  config,
  groups,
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
  const focusGroupId = (config.votingFocusGroupId || groups[0]?.id || 'a').trim().toLowerCase();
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

  const activeGroupName =
    groups.find((g) => (g.id || '').toLowerCase() === focusGroupId)?.name ||
    focusGroupId.toUpperCase();

  const containerClass =
    variant === 'panel'
      ? 'studio-panel p-5 rounded-sm space-y-4'
      : `rounded-sm border p-4 sm:p-5 space-y-4 transition-colors ${
          votingFocusActive
            ? 'border-amber-400/70 bg-[#14120c]'
            : 'border-zinc-800/80 bg-[#0b0b0e]'
        }`;

  return (
    <div className={containerClass}>
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-amber-300">
            <Vote className="w-4 h-4 shrink-0" />
            <span>
              Foco da Votação Independente:{' '}
              {votingFocusActive ? 'ATIVO NA TELA INICIAL' : 'DESATIVADO'}
            </span>
            {votingFocusActive && autoRotate && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-sm font-mono-tabular text-[11px] border ${
                  autoPaused
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    : 'border-emerald-600/50 bg-emerald-950/35 text-emerald-300'
                }`}
              >
                <Clock className="w-3 h-3 shrink-0" />
                {autoPaused
                  ? `Pausada · resta ${formatRemainingDuration(remainingPausedMs || intervalMinutes * 60_000)}`
                  : nextSwitchAtMs > 0
                    ? `Troca em ${formatRemainingDuration(activeRemainingMs)} (${intervalMinutes}m)`
                    : `Auto ${intervalMinutes}m`}
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-300 max-w-2xl leading-relaxed">
            Destaca <strong className="text-white">{activeGroupName}</strong> no topo da tela
            inicial para todos os visitantes, com alternância automática opcional sincronizada no
            servidor.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            aria-label="Grupo em destaque no Foco da Votação"
            disabled={Boolean(busyAction)}
            value={focusGroupId}
            onChange={(e) => {
              const nextGroupId = e.target.value;
              const nextName =
                groups.find((g) => g.id === nextGroupId)?.name || nextGroupId.toUpperCase();
              applyPatch(
                'voting-focus-group',
                { votingFocusGroupId: nextGroupId },
                autoRotate && votingFocusActive && !autoPaused
                  ? `Grupo em destaque alterado manualmente para ${nextName}. Novo ciclo de ${intervalMinutes} min iniciado.`
                  : `Grupo em destaque atualizado para ${nextName}.`,
              );
            }}
            className="min-h-[42px] px-3 py-2 text-xs bg-[#121216] border border-zinc-700 rounded-sm text-white"
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                Destacar: {g.name} (
                {g.votingStatus === 'open'
                  ? 'Aberta'
                  : g.votingStatus === 'closed'
                    ? 'Encerrada'
                    : 'Agendada'}
                )
              </option>
            ))}
          </select>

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
                  votingFocusGroupId: focusGroupId,
                },
                nextFocus
                  ? `Foco da Votação ATIVADO! ${activeGroupName} em destaque no topo.`
                  : 'Foco da Votação desativado.',
              );
            }}
            className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-sm border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 ${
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
                  ? 'Foco ATIVO (Desativar)'
                  : 'Ativar Foco na Votação'}
            </span>
          </button>

          {extraActions}
        </div>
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
                      votingFocusAutoRotate: true,
                      votingFocusAutoPaused: false,
                      votingFocusIntervalMinutes: intervalMinutes,
                    }
                  : {
                      votingFocusAutoRotate: false,
                      votingFocusAutoPaused: false,
                    },
                nextAuto
                  ? `Alternância automática ativada (${intervalMinutes} min por grupo).`
                  : 'Alternância automática desativada. O grupo selecionado permanecerá fixo.',
              );
            }}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border font-semibold transition-colors whitespace-nowrap disabled:opacity-45 ${
              autoRotate && votingFocusActive
                ? 'border-emerald-500/60 bg-emerald-950/35 text-emerald-200 hover:bg-emerald-950/55'
                : 'border-zinc-700 bg-[#121216] text-zinc-200 hover:border-amber-400/60'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>
              {autoRotate
                ? 'Desativar Alternância Automática'
                : 'Ativar Alternância Automática'}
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
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border font-semibold transition-colors whitespace-nowrap disabled:opacity-45 ${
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
          <span className="text-zinc-400 mr-1">Intervalo:</span>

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
                className={`min-h-[36px] px-3 py-1.5 rounded-sm border font-mono-tabular font-semibold transition-colors disabled:opacity-45 ${
                  active
                    ? 'border-amber-400 bg-amber-400 text-zinc-950'
                    : 'border-zinc-700 bg-[#121216] text-zinc-200 hover:border-amber-400/60'
                }`}
              >
                {presetMin} min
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
              className="w-20 min-h-[36px] px-2.5 py-1.5 bg-[#121216] border border-zinc-700 rounded-sm text-white font-mono-tabular text-xs"
            />
            <span className="text-zinc-400">min</span>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={handleApplyCustomInterval}
              className="min-h-[36px] px-3 py-1.5 rounded-sm border border-zinc-700 bg-[#121216] hover:border-amber-400/60 text-zinc-100 font-semibold transition-colors disabled:opacity-45"
            >
              Aplicar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
