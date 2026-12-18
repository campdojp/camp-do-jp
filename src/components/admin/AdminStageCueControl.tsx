import {
  Clapperboard,
  Eye,
  PowerOff,
  Radio,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import { STAGE_CUE_PRESETS } from '../../config/constants';
import { triggerLiveStageCue, clearLiveStageCue } from '../../services/championshipService';
import type {
  ChampionshipConfig,
  LiveStageCue,
  StageCuePreset,
  StageCueTheme,
} from '../../types/championship';
import { LiveBroadcastStageOverlay } from '../LiveBroadcastStageOverlay';
import type { AdminActionRunner } from './adminUtils';

interface AdminStageCueControlProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  busyAction: string | null;
  runAction: AdminActionRunner;
  compact?: boolean;
}

export function AdminStageCueControl({
  configDraft,
  setConfigDraft,
  busyAction,
  runAction,
  compact = false,
}: AdminStageCueControlProps) {
  const currentCue = configDraft.liveStageCue;
  const [selectedPreset, setSelectedPreset] = useState<StageCuePreset>(
    currentCue?.preset || 'oitavas_start',
  );
  const [badge, setBadge] = useState(
    currentCue?.badge || STAGE_CUE_PRESETS[0].badge,
  );
  const [title, setTitle] = useState(
    currentCue?.title || STAGE_CUE_PRESETS[0].title,
  );
  const [subtitle, setSubtitle] = useState(
    currentCue?.subtitle || STAGE_CUE_PRESETS[0].subtitle,
  );
  const [theme, setTheme] = useState<StageCueTheme>(
    currentCue?.theme || 'gold',
  );
  const [ctaLabel, setCtaLabel] = useState(
    currentCue?.ctaLabel || STAGE_CUE_PRESETS[0].ctaLabel,
  );
  const [ctaRoute, setCtaRoute] = useState(
    currentCue?.ctaRoute || STAGE_CUE_PRESETS[0].ctaRoute,
  );
  const [durationSec, setDurationSec] = useState<number>(
    currentCue?.durationSec || 12,
  );
  const [pinned, setPinned] = useState<boolean>(Boolean(currentCue?.pinned));
  const [localPreviewCue, setLocalPreviewCue] = useState<LiveStageCue | null>(null);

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

  const handleTriggerLive = async (overridePreset?: StageCuePreset) => {
    let payload: LiveStageCue;
    if (overridePreset) {
      const found = STAGE_CUE_PRESETS.find((p) => p.preset === overridePreset);
      if (found) {
        applyPreset(overridePreset);
        payload = {
          id: `cue_${Date.now()}`,
          active: true,
          preset: found.preset,
          badge: found.badge,
          title: found.title,
          subtitle: found.subtitle,
          theme: found.theme,
          ctaLabel: found.ctaLabel,
          ctaRoute: found.ctaRoute,
          durationSec: found.durationSec,
          pinned: false,
          triggeredAtMs: Date.now(),
        };
      } else {
        payload = buildCuePayload();
      }
    } else {
      payload = buildCuePayload();
    }

    await runAction(
      'trigger-stage-cue',
      async () => {
        const res = await triggerLiveStageCue(payload);
        if (res.config) {
          setConfigDraft(res.config);
        }
      },
      `Telão ao vivo disparado para todos os celulares e PCs: "${payload.title}"`,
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

  const isLiveNow = Boolean(currentCue?.active);

  return (
    <div className="studio-panel-accent rounded-sm p-5 space-y-4 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3.5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-amber-400 font-semibold">
            <Radio className="w-4 h-4 shrink-0" />
            <span>Controle de Telão &amp; Animação Ao Vivo (PC &amp; Celular)</span>
          </div>
          <p className="text-zinc-400 leading-relaxed">
            Dispare em tela cheia uma animação cinematográfica para todo mundo que está no site
            (início das Oitavas, fim de fase, abertura de votação ou mensagem sua).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isLiveNow && (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void handleClearLive()}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-red-600 hover:bg-red-500 text-white rounded-sm whitespace-nowrap disabled:opacity-45"
            >
              <PowerOff className="w-3.5 h-3.5" />
              <span>Encerrar Telão Agora</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setLocalPreviewCue(buildCuePayload())}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 font-medium border border-zinc-700 hover:border-amber-400/60 bg-[#121216] text-zinc-100 rounded-sm whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5 text-amber-400" />
            <span>Prévia no Meu Aparelho</span>
          </button>
        </div>
      </div>

      {/* 1-Tap Quick Stage Presets (Mobile & Desktop Friendly) */}
      <div className="space-y-2">
        <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-zinc-400">
          Atalhos Rápidos (selecione ou dispare direto)
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {STAGE_CUE_PRESETS.map((item) => {
            const active = selectedPreset === item.preset;
            return (
              <button
                key={item.preset}
                type="button"
                onClick={() => applyPreset(item.preset)}
                className={`min-h-[44px] px-3 py-2.5 rounded-sm border text-left transition-colors flex items-center justify-between gap-2 ${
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

      {/* Customizable Fields */}
      {(!compact || selectedPreset === 'custom' || true) && (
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
            <label className="block text-zinc-400 mb-1">Selo Superior (Badge)</label>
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
                placeholder="Ex: Ir para as Oitavas"
                className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Destino do Botão</label>
              <select
                value={ctaRoute}
                onChange={(e) => setCtaRoute(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-[#121216] border border-zinc-800 rounded-sm text-white"
              >
                <option value="/chaveamento">Chaveamento / Oitavas</option>
                <option value="/grupos">Grupos / Votar</option>
                <option value="/resultados">Resultados</option>
                <option value="/inscricao">Inscrição / Pré-Lista</option>
                <option value="/">Página Inicial</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Footer Launch Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
        <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer min-h-[40px]">
          <input
            type="checkbox"
            checked={pinned}
            onChange={(e) => setPinned(e.target.checked)}
            className="accent-amber-400 w-4 h-4"
          />
          <span>Manter fixado até a pessoa clicar em &quot;Continuar no Site&quot;</span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          {isLiveNow && (
            <span className="font-mono-tabular text-[11px] text-emerald-300 px-2.5 py-1.5 border border-emerald-500/40 bg-emerald-500/10 rounded-sm">
              NO AR: {currentCue?.title}
            </span>
          )}
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => void handleTriggerLive()}
            className="min-h-[46px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm whitespace-nowrap disabled:opacity-45"
          >
            <Clapperboard className="w-4 h-4 shrink-0" />
            <span>
              {busyAction === 'trigger-stage-cue'
                ? 'Disparando ao vivo...'
                : 'Soltar Animação Ao Vivo para Todos'}
            </span>
          </button>
        </div>
      </div>

      {/* Instant Local Preview Modal */}
      <LiveBroadcastStageOverlay
        cue={undefined}
        localPreviewCue={localPreviewCue}
        onDismissLocalPreview={() => setLocalPreviewCue(null)}
      />
    </div>
  );
}
