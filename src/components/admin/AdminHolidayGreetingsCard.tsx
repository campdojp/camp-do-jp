import { CalendarClock, PartyPopper, Save, Sparkles, TreePine } from 'lucide-react';
import { useEffect, useState } from 'react';
import { saveChampionshipConfig } from '../../services/championshipService';
import type {
  ChampionshipConfig,
  SeasonalGreetingSlot,
  SeasonalGreetingsConfig,
} from '../../types/championship';
import {
  buildPresetGreetingWindow,
  evaluateSeasonalSlotSchedule,
  mergeSeasonalGreetingsConfig,
  type SeasonalGreetingKind,
} from '../../utils/seasonalGreetings';
import { formatDateTimeBR } from '../../utils/votingRules';
import { SeasonalHolidayBanner } from '../SeasonalHolidayBanner';
import {
  type AdminActionRunner,
  parseDatetimeLocalInput,
  toDatetimeLocalValue,
} from './adminUtils';

interface AdminHolidayGreetingsCardProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  busyAction: string | null;
  runAction: AdminActionRunner;
  nowMs?: number;
}

export function AdminHolidayGreetingsCard({
  configDraft,
  setConfigDraft,
  busyAction,
  runAction,
  nowMs = Date.now(),
}: AdminHolidayGreetingsCardProps) {
  const [selectedKind, setSelectedKind] = useState<SeasonalGreetingKind>('christmas');
  const greetings: SeasonalGreetingsConfig = mergeSeasonalGreetingsConfig(
    configDraft.seasonalGreetings,
  );
  const [localGreetings, setLocalGreetings] = useState<SeasonalGreetingsConfig>(greetings);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setLocalGreetings(mergeSeasonalGreetingsConfig(configDraft.seasonalGreetings));
    }
  }, [configDraft.seasonalGreetings, dirty]);

  const activeSlot = localGreetings[selectedKind];
  const xmasState = evaluateSeasonalSlotSchedule(localGreetings.christmas, nowMs);
  const nyState = evaluateSeasonalSlotSchedule(localGreetings.newYear, nowMs);

  const updateSlot = (patch: Partial<SeasonalGreetingSlot>) => {
    setLocalGreetings((prev) => ({
      ...prev,
      [selectedKind]: {
        ...prev[selectedKind],
        ...patch,
      },
    }));
    setDirty(true);
  };

  const applyWindowPreset = (preset: 'christmas' | 'newYear' | 'test_now') => {
    const win = buildPresetGreetingWindow(preset, nowMs);
    updateSlot({
      enabled: true,
      startsAtIso: win.startsAtIso,
      endsAtIso: win.endsAtIso,
    });
  };

  const handleSave = async () => {
    await runAction(
      'save-seasonal-greetings',
      async () => {
        const saved = await saveChampionshipConfig({
          ...configDraft,
          seasonalGreetings: localGreetings,
        });
        setConfigDraft(saved);
        setLocalGreetings(mergeSeasonalGreetingsConfig(saved.seasonalGreetings));
        setDirty(false);
      },
      'Mensagens programadas de Natal e Ano Novo salvas!',
    );
  };

  const formatStateLabel = (state: ReturnType<typeof evaluateSeasonalSlotSchedule>) => {
    if (state === 'active') return 'No ar agora';
    if (state === 'scheduled') return 'Agendado';
    if (state === 'expired') return 'Encerrado';
    return 'Desativado';
  };

  const formatStateClass = (state: ReturnType<typeof evaluateSeasonalSlotSchedule>) => {
    if (state === 'active') return 'text-emerald-400';
    if (state === 'scheduled') return 'text-amber-300';
    if (state === 'expired') return 'text-rose-300';
    return 'text-zinc-500';
  };

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#0c0e13] p-5 space-y-5 text-xs">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-amber-400 font-semibold text-sm">
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>Mensagens Especiais · Natal &amp; Ano Novo por Data</span>
          </div>
          <p className="text-zinc-400 leading-relaxed max-w-2xl">
            Configure banners festivos exclusivos para Natal e Virada de Ano com data e hora de
            início/término automáticas — sem precisar ficar online para ligar ou desligar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => void handleSave()}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold whitespace-nowrap transition-colors disabled:opacity-45 ${
              dirty
                ? 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
                : 'bg-zinc-100 hover:bg-white text-zinc-950'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>
              {busyAction === 'save-seasonal-greetings'
                ? 'Salvando...'
                : dirty
                  ? 'Salvar Festas*'
                  : 'Salvar Alterações'}
            </span>
          </button>
        </div>
      </div>

      {/* Holiday Selector Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setSelectedKind('christmas')}
          className={`rounded-xl border p-4 text-left transition-colors flex items-center justify-between gap-3 ${
            selectedKind === 'christmas'
              ? 'border-emerald-400/50 bg-emerald-400/[0.06]'
              : 'border-white/[0.08] bg-[#07090d] hover:border-white/20'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-lg border border-emerald-400/30 bg-emerald-400/10 text-emerald-300 inline-flex items-center justify-center shrink-0">
              <TreePine className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-white">Feliz Natal</p>
              <p className="text-[11px] text-zinc-400 truncate">
                {localGreetings.christmas.startsAtIso
                  ? `Início ${formatDateTimeBR(localGreetings.christmas.startsAtIso)}`
                  : 'Sem janela de data definida'}
              </p>
            </div>
          </div>
          <span className={`font-mono-tabular text-[11px] font-semibold ${formatStateClass(xmasState)}`}>
            {formatStateLabel(xmasState)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSelectedKind('newYear')}
          className={`rounded-xl border p-4 text-left transition-colors flex items-center justify-between gap-3 ${
            selectedKind === 'newYear'
              ? 'border-amber-400/50 bg-amber-400/[0.06]'
              : 'border-white/[0.08] bg-[#07090d] hover:border-white/20'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-lg border border-amber-400/30 bg-amber-400/10 text-amber-300 inline-flex items-center justify-center shrink-0">
              <PartyPopper className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-white">Feliz Ano Novo</p>
              <p className="text-[11px] text-zinc-400 truncate">
                {localGreetings.newYear.startsAtIso
                  ? `Início ${formatDateTimeBR(localGreetings.newYear.startsAtIso)}`
                  : 'Sem janela de data definida'}
              </p>
            </div>
          </div>
          <span className={`font-mono-tabular text-[11px] font-semibold ${formatStateClass(nyState)}`}>
            {formatStateLabel(nyState)}
          </span>
        </button>
      </div>

      {/* Editor for Active Selected Holiday */}
      <div className="rounded-xl border border-white/[0.08] bg-[#07090d] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
          <label className="inline-flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={activeSlot.enabled}
              onChange={(e) => updateSlot({ enabled: e.target.checked })}
              className="accent-amber-400 w-4 h-4"
            />
            <span className="font-semibold text-white">
              Ativar mensagem de {selectedKind === 'christmas' ? 'Feliz Natal' : 'Feliz Ano Novo'}
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                applyWindowPreset(selectedKind === 'christmas' ? 'christmas' : 'newYear')
              }
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] text-zinc-200 hover:border-amber-400/50 transition-colors"
            >
              <CalendarClock className="w-3.5 h-3.5 text-amber-400" />
              <span>
                {selectedKind === 'christmas'
                  ? 'Sugerir 24–26 Dez'
                  : 'Sugerir 31 Dez–02 Jan'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => applyWindowPreset('test_now')}
              className="min-h-[34px] px-3 py-1.5 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-white hover:border-white/25 transition-colors"
            >
              Ativar Teste (2h)
            </button>
            {(activeSlot.startsAtIso || activeSlot.endsAtIso) && (
              <button
                type="button"
                onClick={() => updateSlot({ startsAtIso: '', endsAtIso: '' })}
                className="min-h-[34px] px-3 py-1.5 rounded-lg border border-white/[0.1] text-zinc-400 hover:text-white transition-colors"
              >
                Sem data fixa
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-zinc-400 mb-1.5">Começa a aparecer em (opcional)</label>
            <input
              type="datetime-local"
              value={toDatetimeLocalValue(activeSlot.startsAtIso)}
              onChange={(e) => {
                const { iso } = parseDatetimeLocalInput(e.target.value);
                updateSlot({ startsAtIso: iso });
              }}
              className="w-full px-3.5 py-2.5 bg-[#0c0e13] border border-white/[0.1] rounded-xl text-white font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-zinc-400 mb-1.5">Para de aparecer em (opcional)</label>
            <input
              type="datetime-local"
              value={toDatetimeLocalValue(activeSlot.endsAtIso)}
              onChange={(e) => {
                const { iso } = parseDatetimeLocalInput(e.target.value);
                updateSlot({ endsAtIso: iso });
              }}
              className="w-full px-3.5 py-2.5 bg-[#0c0e13] border border-white/[0.1] rounded-xl text-white font-mono-tabular"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-zinc-400 mb-1.5">Selo / Etiqueta</label>
            <input
              type="text"
              maxLength={72}
              value={activeSlot.badge}
              onChange={(e) => updateSlot({ badge: e.target.value })}
              placeholder="Ex: Boas Festas · CAMP JP"
              className="w-full px-3.5 py-2.5 bg-[#0c0e13] border border-white/[0.1] rounded-xl text-white"
            />
          </div>
          <div>
            <label className="block text-zinc-400 mb-1.5">Título em destaque *</label>
            <input
              type="text"
              maxLength={120}
              value={activeSlot.title}
              onChange={(e) => updateSlot({ title: e.target.value })}
              placeholder="Ex: Feliz Natal, comunidade!"
              className="w-full px-3.5 py-2.5 bg-[#0c0e13] border border-white/[0.1] rounded-xl text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-zinc-400 mb-1.5">Mensagem personalizada</label>
          <textarea
            rows={2}
            maxLength={320}
            value={activeSlot.message}
            onChange={(e) => updateSlot({ message: e.target.value })}
            placeholder="Escreva a mensagem especial exibida ao público nessas datas..."
            className="w-full px-3.5 py-2.5 bg-[#0c0e13] border border-white/[0.1] rounded-xl text-white"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-zinc-400 mb-1.5">Texto do botão (opcional)</label>
            <input
              type="text"
              maxLength={48}
              value={activeSlot.ctaLabel || ''}
              onChange={(e) => updateSlot({ ctaLabel: e.target.value })}
              placeholder="Ex: Ver Pré-Lista / Explorar Grupos"
              className="w-full px-3.5 py-2.5 bg-[#0c0e13] border border-white/[0.1] rounded-xl text-white"
            />
          </div>
          <div>
            <label className="block text-zinc-400 mb-1.5">Destino do botão</label>
            <input
              type="text"
              maxLength={160}
              value={activeSlot.ctaRoute || ''}
              onChange={(e) => updateSlot({ ctaRoute: e.target.value })}
              placeholder="/grupos ou /inscricao?anonovo=1"
              className="w-full px-3.5 py-2.5 bg-[#0c0e13] border border-white/[0.1] rounded-xl text-white font-mono-tabular"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-5 pt-1 text-zinc-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={activeSlot.dismissible}
              onChange={(e) => updateSlot({ dismissible: e.target.checked })}
              className="accent-amber-400 w-4 h-4"
            />
            <span>Permitir fechar aviso</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={activeSlot.showSparkles}
              onChange={(e) => updateSlot({ showSparkles: e.target.checked })}
              className="accent-amber-400 w-4 h-4"
            />
            <span>Ícones decorativos</span>
          </label>
          {selectedKind === 'newYear' && (
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={localGreetings.autoCelebrateFireworks}
                onChange={(e) => {
                  setLocalGreetings((prev) => ({
                    ...prev,
                    autoCelebrateFireworks: e.target.checked,
                  }));
                  setDirty(true);
                }}
                className="accent-amber-400 w-4 h-4"
              />
              <span>Botão &amp; efeito de fogos no Ano Novo</span>
            </label>
          )}
        </div>
      </div>

      {/* Live Preview */}
      <div className="space-y-2">
        <p className="text-[11px] font-mono-tabular text-zinc-400">
          PRÉ-VISUALIZAÇÃO NO SITE PÚBLICO:
        </p>
        <SeasonalHolidayBanner
          previewMode
          previewKind={selectedKind}
          previewSlot={activeSlot}
          config={{ ...configDraft, seasonalGreetings: localGreetings }}
        />
      </div>
    </section>
  );
}
