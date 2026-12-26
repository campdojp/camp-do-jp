import {
  CalendarClock,
  Clapperboard,
  Eye,
  PartyPopper,
  Plus,
  PowerOff,
  Radio,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { STAGE_CUE_PRESETS } from '../../config/constants';
import {
  clearLiveStageCue,
  saveChampionshipConfig,
  triggerLiveStageCue,
} from '../../services/championshipService';
import type {
  ChampionshipConfig,
  LiveStageCue,
  ScheduledStageCue,
  StageCuePreset,
  StageCueTheme,
} from '../../types/championship';
import { resolveActiveSeasonalGreeting } from '../../utils/seasonalGreetings';
import { formatDateTimeBR } from '../../utils/votingRules';
import { LiveBroadcastStageOverlay } from '../LiveBroadcastStageOverlay';
import { AdminHolidayGreetingsCard } from './AdminHolidayGreetingsCard';
import type { AdminActionRunner } from './adminUtils';

interface AdminStageCueControlProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  busyAction: string | null;
  runAction: AdminActionRunner;
  compact?: boolean;
  nowMs?: number;
}

function isoToLocalInput(iso: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputToIso(value: string): { iso: string; ms: number } {
  if (!value) return { iso: '', ms: 0 };
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) return { iso: '', ms: 0 };
  return { iso: new Date(ms).toISOString(), ms };
}

function formatTimeDelta(targetMs: number, nowMs: number): string {
  if (!targetMs) return 'Sem horário';
  const diff = targetMs - nowMs;
  if (diff <= 0) return 'Horário já atingido';
  const totalSec = Math.floor(diff / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return d > 0 ? `Faltam ${d}d ${pad(h)}h ${pad(m)}m` : `Faltam ${pad(h)}:${pad(m)}:${pad(s)}`;
}

function createScheduledFromPreset(presetId: StageCuePreset, hoursFromNow = 24): ScheduledStageCue {
  const found = STAGE_CUE_PRESETS.find((p) => p.preset === presetId) || STAGE_CUE_PRESETS[0];
  const targetMs = Date.now() + hoursFromNow * 3_600_000;
  const rounded = new Date(targetMs);
  rounded.setMinutes(0, 0, 0);
  return {
    id: `sched_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    enabled: true,
    preset: found.preset,
    label: found.shortLabel,
    badge: found.badge,
    title: found.title,
    subtitle: found.subtitle,
    theme: found.theme,
    ctaLabel: found.ctaLabel,
    ctaRoute: found.ctaRoute,
    scheduledAtIso: rounded.toISOString(),
    scheduledAtMs: rounded.getTime(),
    durationSec: found.durationSec,
    pinned: false,
    showCountdownBanner: true,
    autoLaunchAtTime: true,
    showPreAlertMinutes: 0,
  };
}

export function AdminStageCueControl({
  configDraft,
  setConfigDraft,
  busyAction,
  runAction,
  compact = false,
  nowMs: propNowMs,
}: AdminStageCueControlProps) {
  const currentCue = configDraft.liveStageCue;
  const [mode, setMode] = useState<'schedule' | 'live' | 'holidays'>(
    compact ? 'live' : 'schedule',
  );
  const [localNowMs, setLocalNowMs] = useState(() => Date.now());
  const effectiveNowMs = typeof propNowMs === 'number' ? propNowMs : localNowMs;
  const [scheduledList, setScheduledList] = useState<ScheduledStageCue[]>(
    () => configDraft.scheduledStageCues || [],
  );
  const [dirtySchedule, setDirtySchedule] = useState(false);

  // Instant live cue state
  const [selectedPreset, setSelectedPreset] = useState<StageCuePreset>(
    currentCue?.preset || 'oitavas_start',
  );
  const [badge, setBadge] = useState(currentCue?.badge || STAGE_CUE_PRESETS[0].badge);
  const [title, setTitle] = useState(currentCue?.title || STAGE_CUE_PRESETS[0].title);
  const [subtitle, setSubtitle] = useState(currentCue?.subtitle || STAGE_CUE_PRESETS[0].subtitle);
  const [theme, setTheme] = useState<StageCueTheme>(currentCue?.theme || 'gold');
  const [ctaLabel, setCtaLabel] = useState(currentCue?.ctaLabel || STAGE_CUE_PRESETS[0].ctaLabel);
  const [ctaRoute, setCtaRoute] = useState(currentCue?.ctaRoute || STAGE_CUE_PRESETS[0].ctaRoute);
  const [durationSec, setDurationSec] = useState<number>(currentCue?.durationSec || 12);
  const [pinned, setPinned] = useState<boolean>(Boolean(currentCue?.pinned));
  const [localPreviewCue, setLocalPreviewCue] = useState<LiveStageCue | null>(null);

  useEffect(() => {
    if (!dirtySchedule) {
      setScheduledList(configDraft.scheduledStageCues || []);
    }
  }, [configDraft.scheduledStageCues, dirtySchedule]);

  useEffect(() => {
    if (typeof propNowMs === 'number') return;
    const id = window.setInterval(() => setLocalNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [propNowMs]);

  const applyPreset = (presetId: StageCuePreset) => {
    setSelectedPreset(presetId);
    const found = STAGE_CUE_PRESETS.find((p) => p.preset === presetId);
    if (!found) return;
    setBadge(found.badge);
    setTitle(found.title);
    setSubtitle(found.subtitle);
    setTheme(found.theme);
    setCtaLabel(found.ctaLabel);
    setCtaRoute(found.ctaRoute);
    setDurationSec(found.durationSec);
  };

  const buildCuePayload = (): LiveStageCue => ({
    id: `preview_${Date.now()}`,
    active: true,
    preset: selectedPreset,
    badge: badge.trim() || 'COMUNICADO AO VIVO',
    title: title.trim() || 'Momento Especial · CAMP JP',
    subtitle: subtitle.trim(),
    theme,
    ctaLabel: ctaLabel.trim(),
    ctaRoute: ctaRoute.trim() || '/chaveamento',
    durationSec: Math.max(4, Math.min(60, Number(durationSec) || 12)),
    pinned,
    triggeredAtMs: Date.now(),
  });

  const handleTriggerLive = async (overrideCue?: LiveStageCue) => {
    const payload = overrideCue || buildCuePayload();
    await runAction(
      'trigger-stage-cue',
      async () => {
        const res = await triggerLiveStageCue(payload);
        if (res.config) {
          setConfigDraft(res.config);
        }
      },
      `Telão ao vivo disparado para todos: "${payload.title}"`,
    );
  };

  const handleClearLive = async () => {
    await runAction(
      'clear-stage-cue',
      async () => {
        const res = await clearLiveStageCue();
        if (res.config) {
          setConfigDraft(res.config);
        }
      },
      'Telão ao vivo encerrado manualmente.',
    );
  };

  const addScheduledCue = (preset: StageCuePreset, hoursAhead = 24) => {
    setScheduledList((prev) => [...prev, createScheduledFromPreset(preset, hoursAhead)]);
    setDirtySchedule(true);
  };

  const updateScheduledCue = (id: string, patch: Partial<ScheduledStageCue>) => {
    setScheduledList((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    setDirtySchedule(true);
  };

  const removeScheduledCue = (id: string) => {
    setScheduledList((prev) => prev.filter((item) => item.id !== id));
    setDirtySchedule(true);
  };

  const handleSaveSchedule = async () => {
    await runAction(
      'save-scheduled-cues',
      async () => {
        const saved = await saveChampionshipConfig({
          ...configDraft,
          scheduledStageCues: scheduledList,
        });
        setConfigDraft(saved);
        setScheduledList(saved.scheduledStageCues || []);
        setDirtySchedule(false);
      },
      'Agenda de anúncios com contagem regressiva salva com sucesso.',
    );
  };

  const sortedSchedule = [...scheduledList].sort(
    (a, b) => (a.scheduledAtMs || Infinity) - (b.scheduledAtMs || Infinity),
  );
  const activeScheduledCount = scheduledList.filter(
    (c) => c.enabled && c.scheduledAtMs > effectiveNowMs,
  ).length;
  const isLiveNow = Boolean(currentCue?.active);
  const activeHoliday = resolveActiveSeasonalGreeting(configDraft, effectiveNowMs);

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-4 sm:p-5 space-y-4 text-xs">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-white/[0.07] pb-3.5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-amber-400 font-semibold text-sm">
            <Radio className="w-4 h-4 shrink-0" />
            <span>Telão, Anúncios &amp; Natal / Ano Novo</span>
          </div>
          <p className="text-zinc-400 leading-relaxed">
            Programe contagens regressivas, solte animações ao vivo ou agende mensagens de Feliz Natal e Ano Novo por data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isLiveNow && (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void handleClearLive()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 font-semibold bg-red-600 hover:bg-red-500 text-white rounded-lg whitespace-nowrap disabled:opacity-45"
            >
              <PowerOff className="w-3.5 h-3.5" />
              <span>Encerrar No Ar</span>
            </button>
          )}
          <div className="inline-flex flex-wrap rounded-xl border border-white/[0.08] bg-[#07090d] p-1 gap-1">
            <button
              type="button"
              onClick={() => setMode('schedule')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                mode === 'schedule'
                  ? 'bg-amber-400 text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Programar ({activeScheduledCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('live')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                mode === 'live'
                  ? 'bg-amber-400 text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Clapperboard className="w-3.5 h-3.5" />
              <span>Disparar Agora</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('holidays')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                mode === 'holidays'
                  ? 'bg-emerald-400 text-zinc-950'
                  : activeHoliday
                    ? 'text-emerald-300 hover:text-white'
                    : 'text-zinc-300 hover:text-white'
              }`}
            >
              <PartyPopper className="w-3.5 h-3.5" />
              <span>Natal &amp; Ano Novo{activeHoliday ? ' · No ar' : ''}</span>
            </button>
          </div>
        </div>
      </div>

      {mode === 'holidays' ? (
        <AdminHolidayGreetingsCard
          configDraft={configDraft}
          setConfigDraft={setConfigDraft}
          busyAction={busyAction}
          runAction={runAction}
          nowMs={effectiveNowMs}
        />
      ) : mode === 'schedule' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => addScheduledCue('oitavas_start', 24)}
                className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-zinc-700 bg-[#121216] hover:border-amber-400/60 text-zinc-100 font-medium"
              >
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                <span>Oitavas</span>
              </button>
              <button
                type="button"
                onClick={() => addScheduledCue('quartas_start', 72)}
                className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-zinc-700 bg-[#121216] hover:border-amber-400/60 text-zinc-100 font-medium"
              >
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                <span>Quartas</span>
              </button>
              <button
                type="button"
                onClick={() => addScheduledCue('semis_start', 120)}
                className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-zinc-700 bg-[#121216] hover:border-amber-400/60 text-zinc-100 font-medium"
              >
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                <span>Semifinais</span>
              </button>
              <button
                type="button"
                onClick={() => addScheduledCue('final_start', 168)}
                className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-zinc-700 bg-[#121216] hover:border-amber-400/60 text-zinc-100 font-medium"
              >
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                <span>Final</span>
              </button>
              <button
                type="button"
                onClick={() => addScheduledCue('custom', 12)}
                className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-zinc-700 bg-[#121216] hover:border-zinc-500 text-zinc-200 font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Personalizado</span>
              </button>
            </div>

            <button
              type="button"
              disabled={Boolean(busyAction) || !dirtySchedule}
              onClick={() => void handleSaveSchedule()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold whitespace-nowrap disabled:opacity-45"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {busyAction === 'save-scheduled-cues'
                  ? 'Salvando...'
                  : dirtySchedule
                    ? 'Salvar Agenda*'
                    : 'Agenda Salva'}
              </span>
            </button>
          </div>

          {sortedSchedule.length === 0 ? (
            <div className="border border-dashed border-zinc-800 rounded-sm p-6 text-center space-y-2 bg-[#09090b]">
              <CalendarClock className="w-6 h-6 text-zinc-500 mx-auto" />
              <p className="text-zinc-200 font-medium">Nenhum anúncio programado ainda</p>
              <p className="text-zinc-400 max-w-md mx-auto">
                Clique em &quot;+ Oitavas&quot; acima para criar uma contagem regressiva editável que aparece automaticamente no site e dispara o telão na hora marcada.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {sortedSchedule.map((item) => {
                const isPast = item.scheduledAtMs > 0 && item.scheduledAtMs <= effectiveNowMs;
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-3.5 sm:p-4 space-y-3 ${
                      item.enabled
                        ? 'border-white/[0.08] bg-[#07090d]'
                        : 'border-white/[0.05] bg-[#050609] opacity-75'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.enabled}
                            onChange={(e) => updateScheduledCue(item.id, { enabled: e.target.checked })}
                            className="accent-amber-400 w-4 h-4"
                          />
                          <span className="font-semibold text-white">{item.label || 'Anúncio'}</span>
                        </label>
                        <span className="font-mono-tabular text-[11px] text-zinc-400">
                          {item.scheduledAtIso ? formatDateTimeBR(item.scheduledAtIso) : 'Defina data'}
                        </span>
                        <span
                          className={`font-mono-tabular text-[11px] font-semibold ${
                            !item.enabled
                              ? 'text-zinc-500'
                              : isPast
                                ? 'text-emerald-400'
                                : 'text-amber-300'
                          }`}
                        >
                          · {!item.enabled ? 'Pausado' : formatTimeDelta(item.scheduledAtMs, effectiveNowMs)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setLocalPreviewCue({
                              id: `preview_${item.id}`,
                              active: true,
                              preset: item.preset,
                              badge: item.badge,
                              title: item.title,
                              subtitle: item.subtitle,
                              theme: item.theme,
                              ctaLabel: item.ctaLabel,
                              ctaRoute: item.ctaRoute,
                              durationSec: item.durationSec,
                              pinned: Boolean(item.pinned),
                              triggeredAtMs: Date.now(),
                            })
                          }
                          className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-zinc-700 bg-[#121216] hover:border-amber-400/60 text-zinc-200"
                        >
                          <Eye className="w-3.5 h-3.5 text-amber-400" />
                          <span>Prévia</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void handleTriggerLive({
                              id: `cue_${Date.now()}`,
                              active: true,
                              preset: item.preset,
                              badge: item.badge,
                              title: item.title,
                              subtitle: item.subtitle,
                              theme: item.theme,
                              ctaLabel: item.ctaLabel,
                              ctaRoute: item.ctaRoute,
                              durationSec: item.durationSec,
                              pinned: Boolean(item.pinned),
                              triggeredAtMs: Date.now(),
                            })
                          }
                          className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-amber-400/15 border border-amber-400/50 hover:bg-amber-400/25 text-amber-200 font-semibold"
                        >
                          <Clapperboard className="w-3.5 h-3.5" />
                          <span>Soltar Agora</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeScheduledCue(item.id)}
                          aria-label={`Remover ${item.title}`}
                          className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-sm border border-zinc-800 hover:border-red-500/60 text-zinc-400 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-zinc-400 mb-1">Data e Hora</label>
                        <input
                          type="datetime-local"
                          value={isoToLocalInput(item.scheduledAtIso)}
                          onChange={(e) => {
                            const next = localInputToIso(e.target.value);
                            updateScheduledCue(item.id, {
                              scheduledAtIso: next.iso,
                              scheduledAtMs: next.ms,
                            });
                          }}
                          className="w-full min-h-[40px] px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">Nome na Agenda</label>
                        <input
                          type="text"
                          maxLength={48}
                          value={item.label}
                          onChange={(e) => updateScheduledCue(item.id, { label: e.target.value })}
                          className="w-full min-h-[40px] px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">Visual</label>
                        <select
                          value={item.theme}
                          onChange={(e) =>
                            updateScheduledCue(item.id, { theme: e.target.value as StageCueTheme })
                          }
                          className="w-full min-h-[40px] px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        >
                          <option value="gold">Ouro Imperial</option>
                          <option value="emerald">Verde Ao Vivo</option>
                          <option value="crimson">Carmesim Decisivo</option>
                          <option value="cinema">Película Cinema</option>
                          <option value="newyear">Ano Novo Misterioso</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">Exibir aviso (min antes)</label>
                        <input
                          type="number"
                          min={0}
                          max={10080}
                          value={item.showPreAlertMinutes ?? 0}
                          onChange={(e) =>
                            updateScheduledCue(item.id, {
                              showPreAlertMinutes: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          placeholder="0 = sempre"
                          className="w-full min-h-[40px] px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-zinc-400 mb-1">Título Principal</label>
                        <input
                          type="text"
                          maxLength={96}
                          value={item.title}
                          onChange={(e) => updateScheduledCue(item.id, { title: e.target.value })}
                          className="w-full min-h-[40px] px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-zinc-400 mb-1">Mensagem / Descrição</label>
                        <input
                          type="text"
                          maxLength={220}
                          value={item.subtitle}
                          onChange={(e) => updateScheduledCue(item.id, { subtitle: e.target.value })}
                          className="w-full min-h-[40px] px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">Selo Superior</label>
                        <input
                          type="text"
                          maxLength={64}
                          value={item.badge}
                          onChange={(e) => updateScheduledCue(item.id, { badge: e.target.value })}
                          className="w-full min-h-[40px] px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">Botão (opcional)</label>
                        <input
                          type="text"
                          maxLength={48}
                          value={item.ctaLabel || ''}
                          onChange={(e) => updateScheduledCue(item.id, { ctaLabel: e.target.value })}
                          className="w-full min-h-[40px] px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">Destino</label>
                        <select
                          value={item.ctaRoute || '/chaveamento'}
                          onChange={(e) => updateScheduledCue(item.id, { ctaRoute: e.target.value })}
                          className="w-full min-h-[40px] px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                        >
                          <option value="/chaveamento">Chaveamento / Oitavas</option>
                          <option value="/grupos">Grupos / Votar</option>
                          <option value="/resultados">Resultados</option>
                          <option value="/inscricao">Inscrição</option>
                          <option value="/">Página Inicial</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-zinc-400 mb-1">Duração Telão (s)</label>
                        <input
                          type="number"
                          min={4}
                          max={60}
                          value={item.durationSec}
                          onChange={(e) =>
                            updateScheduledCue(item.id, {
                              durationSec: Math.max(4, Math.min(60, Number(e.target.value) || 12)),
                            })
                          }
                          className="w-full min-h-[40px] px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-zinc-300">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.showCountdownBanner !== false}
                          onChange={(e) =>
                            updateScheduledCue(item.id, { showCountdownBanner: e.target.checked })
                          }
                          className="accent-amber-400 w-4 h-4"
                        />
                        <span>Mostrar barra de contagem regressiva no site</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(item.autoLaunchAtTime)}
                          onChange={(e) =>
                            updateScheduledCue(item.id, { autoLaunchAtTime: e.target.checked })
                          }
                          className="accent-amber-400 w-4 h-4"
                        />
                        <span>Abrir telão automaticamente na hora marcada</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(item.pinned)}
                          onChange={(e) => updateScheduledCue(item.id, { pinned: e.target.checked })}
                          className="accent-amber-400 w-4 h-4"
                        />
                        <span>Fixar até a pessoa fechar</span>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-zinc-400">
              Atalhos Rápidos
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {STAGE_CUE_PRESETS.map((item) => {
                const active = selectedPreset === item.preset;
                return (
                  <button
                    key={item.preset}
                    type="button"
                    onClick={() => applyPreset(item.preset)}
                    className={`min-h-[42px] px-3 py-2 rounded-sm border text-left transition-colors flex items-center justify-between gap-2 ${
                      active
                        ? 'border-amber-400/80 bg-amber-400/15 text-amber-200 font-semibold'
                        : 'border-zinc-800 bg-[#0b0b0e] hover:border-zinc-600 text-zinc-300'
                    }`}
                  >
                    <span className="truncate">{item.shortLabel}</span>
                    {active && <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-zinc-400 mb-1">Título Principal da Tela</label>
              <input
                type="text"
                maxLength={96}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-zinc-400 mb-1">Estilo Visual</label>
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value as StageCueTheme)}
                  className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                >
                  <option value="gold">Ouro Imperial</option>
                  <option value="emerald">Verde Ao Vivo</option>
                  <option value="crimson">Carmesim Decisivo</option>
                  <option value="cinema">Película Cinema</option>
                  <option value="newyear">Ano Novo Misterioso</option>
                </select>
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Duração (segundos)</label>
                <input
                  type="number"
                  min={4}
                  max={60}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value) || 12)}
                  className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white font-mono-tabular"
                />
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-zinc-400 mb-1">Mensagem / Descrição</label>
              <input
                type="text"
                maxLength={220}
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>

            <div>
              <label className="block text-zinc-400 mb-1">Selo Superior</label>
              <input
                type="text"
                maxLength={64}
                value={badge}
                onChange={(e) => setBadge(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-zinc-400 mb-1">Texto do Botão</label>
                <input
                  type="text"
                  maxLength={48}
                  value={ctaLabel}
                  onChange={(e) => setCtaLabel(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Destino</label>
                <select
                  value={ctaRoute}
                  onChange={(e) => setCtaRoute(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
                >
                  <option value="/chaveamento">Chaveamento / Oitavas</option>
                  <option value="/grupos">Grupos / Votar</option>
                  <option value="/resultados">Resultados</option>
                  <option value="/inscricao">Inscrição</option>
                  <option value="/">Página Inicial</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer min-h-[40px]">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
                className="accent-amber-400 w-4 h-4"
              />
              <span>Manter fixado até a pessoa fechar</span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setLocalPreviewCue(buildCuePayload())}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 font-medium border border-zinc-700 hover:border-amber-400/60 bg-[#121216] text-zinc-100 rounded-sm whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5 text-amber-400" />
                <span>Prévia</span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleTriggerLive()}
                className="min-h-[42px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2 font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap disabled:opacity-45"
              >
                <Clapperboard className="w-4 h-4 shrink-0" />
                <span>
                  {busyAction === 'trigger-stage-cue' ? 'Disparando...' : 'Soltar Ao Vivo'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      <LiveBroadcastStageOverlay
        cue={undefined}
        localPreviewCue={localPreviewCue}
        onDismissLocalPreview={() => setLocalPreviewCue(null)}
      />
    </div>
  );
}
