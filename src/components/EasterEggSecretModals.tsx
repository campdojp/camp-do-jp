import {
  Clapperboard,
  Clock,
  Disc,
  Lock,
  Monitor,
  Palette,
  Sparkles,
  Tv,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from '../context/RouterContext';
import { playStudioTone, useTheme } from '../context/ThemeContext';
import type { ChampionshipConfig } from '../types/championship';

export type UniqueSecretModalKind =
  | 'konami_soundboard'
  | 'chrono_vault'
  | 'vhs_notes'
  | null;

interface EasterEggSecretModalsProps {
  activeModal: UniqueSecretModalKind;
  config: ChampionshipConfig;
  onClose: () => void;
  onOpenArcade: () => void;
  onOpenFrameRush: () => void;
}

const SOUND_PADS: Array<{
  id: string;
  label: string;
  sub: string;
  freqStart: number;
  freqEnd: number;
  wave: OscillatorType;
  dur: number;
}> = [
  { id: 'clap', label: 'CLAQUETE', sub: 'Cut seco', freqStart: 980, freqEnd: 180, wave: 'square', dur: 0.09 },
  { id: 'bass', label: 'SUB DROP', sub: 'Impacto 808', freqStart: 135, freqEnd: 38, wave: 'sine', dur: 0.34 },
  { id: 'whoosh', label: 'TRANSITION', sub: 'Subida rápida', freqStart: 220, freqEnd: 1100, wave: 'triangle', dur: 0.22 },
  { id: 'glitch', label: 'GLITCH FX', sub: 'Pulse retro', freqStart: 740, freqEnd: 110, wave: 'sawtooth', dur: 0.14 },
  { id: 'shutter', label: 'SHUTTER', sub: 'Frame lock', freqStart: 1400, freqEnd: 460, wave: 'triangle', dur: 0.06 },
  { id: 'win', label: 'CHIME VIP', sub: 'Vitória dourada', freqStart: 523.25, freqEnd: 1046.5, wave: 'sine', dur: 0.28 },
];

const VAULT_CLUES = [
  {
    code: 'ARQ-01 · EXPANSÃO',
    hint: 'A próxima virada de ano dobra a ambição do torneio sem perder o ritmo das chaves.',
  },
  {
    code: 'ARQ-02 · ESTRUTURA',
    hint: 'Quem acompanha o painel oficial e entra na pré-lista sai na frente quando os links abrirem.',
  },
  {
    code: 'ARQ-03 · RECOMPENSA',
    hint: 'Novos quadros de exibição, animações ao vivo e centro oficial do canal @JPEdits00 no pós-temporada.',
  },
];

const CRT_CLASS = 'camp-retro-crt';

export function EasterEggSecretModals({
  activeModal,
  config,
  onClose,
  onOpenArcade,
  onOpenFrameRush,
}: EasterEggSecretModalsProps) {
  const { navigate } = useRouter();
  const { setTheme, soundEnabled } = useTheme();
  const [crtOn, setCrtOn] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains(CRT_CLASS),
  );
  const [activePad, setActivePad] = useState<string | null>(null);
  const [unlockedClues, setUnlockedClues] = useState<number>(1);

  useEffect(() => {
    if (!activeModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeModal, onClose]);

  const toggleCrtMode = () => {
    const next = !crtOn;
    setCrtOn(next);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle(CRT_CLASS, next);
    }
    playStudioTone('theme', soundEnabled);
  };

  const triggerSoundPad = (pad: (typeof SOUND_PADS)[number]) => {
    setActivePad(pad.id);
    window.setTimeout(() => setActivePad((cur) => (cur === pad.id ? null : cur)), 160);
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = pad.wave;
      osc.frequency.setValueAtTime(pad.freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, pad.freqEnd), now + pad.dur);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + pad.dur + 0.02);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + pad.dur + 0.04);
      window.setTimeout(() => void ctx.close().catch(() => {}), Math.round(pad.dur * 1000) + 120);
    } catch {
      // Ignore WebAudio blocks
    }
  };

  const modalTree = (
    <AnimatePresence>
      {activeModal && (
        <motion.div
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          data-preserve-dark="true"
          className="fixed inset-0 z-[78] bg-black/88 sm:backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            className="w-full max-w-lg border border-amber-400/50 bg-[#09090c] rounded-2xl shadow-2xl overflow-hidden text-zinc-100 max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col"
          >
            {/* Modal 1: Konami -> Soundboard FX + Retro CRT Mode */}
            {activeModal === 'konami_soundboard' && (
              <>
                <div className="shrink-0 px-5 py-4 border-b border-zinc-800 bg-[#0d0d12] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Zap className="w-4 h-4 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-amber-400">
                        Código Konami Desbloqueado
                      </p>
                      <h2 className="font-display text-base font-bold text-white truncate">
                        Console do Diretor · Soundboard &amp; Modo CRT
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Fechar console"
                    className="w-9 h-9 inline-flex items-center justify-center text-zinc-400 hover:text-white rounded-full hover:bg-zinc-800/80"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5 text-xs">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-zinc-400">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                        <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                        <span>Mesa de Sound Effects (toque para disparar)</span>
                      </span>
                      <span className="font-mono-tabular text-[11px]">6 canais FX</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {SOUND_PADS.map((pad) => (
                        <button
                          key={pad.id}
                          type="button"
                          onClick={() => triggerSoundPad(pad)}
                          className={`min-h-[60px] p-3 rounded-sm border text-left transition-all active:scale-95 ${
                            activePad === pad.id
                              ? 'border-amber-300 bg-amber-400 text-zinc-950'
                              : 'border-zinc-800 bg-[#121216] hover:border-amber-400/50 text-white'
                          }`}
                        >
                          <p className="font-display font-bold text-xs">{pad.label}</p>
                          <p
                            className={`text-[10px] font-mono-tabular ${
                              activePad === pad.id ? 'text-zinc-900' : 'text-zinc-400'
                            }`}
                          >
                            {pad.sub}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border border-zinc-800 bg-[#0d0d11] p-4 rounded-sm flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-white inline-flex items-center gap-1.5">
                        <Tv className="w-3.5 h-3.5 text-amber-400" />
                        <span>Filtro Retro Monitor CRT 1999</span>
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Aplica linhas de varredura clássicas de tubo em todo o site.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={toggleCrtMode}
                      className={`min-h-[40px] px-4 py-2 font-bold rounded-sm shrink-0 ${
                        crtOn
                          ? 'bg-emerald-400 text-zinc-950'
                          : 'border border-amber-400/60 bg-amber-400/10 text-amber-300'
                      }`}
                    >
                      {crtOn ? 'CRT ATIVO' : 'ATIVAR CRT'}
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Modal 2: 3 clicks CRONOMETRO OFICIAL -> Cofre & Pistas do Ano Novo (Sem spoiler 64) */}
            {activeModal === 'chrono_vault' && (
              <>
                <div className="px-5 py-4 border-b border-zinc-800 bg-[#0d0d12] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-amber-400">
                        Segredo do Cronômetro Oficial
                      </p>
                      <h2 className="font-display text-base font-bold text-white truncate">
                        Cofre Temporal · Arquivos Criptografados
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Fechar cofre"
                    className="p-2 text-zinc-400 hover:text-white rounded-sm"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 space-y-4 text-xs">
                  <div className="border border-amber-400/35 bg-amber-400/5 p-3.5 rounded-sm flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold text-amber-200">
                        Transmissão de Bastidores · Temporada Atual: {config.edition}
                      </p>
                      <p className="text-zinc-300 leading-relaxed">
                        Você destravou o cofre do cronômetro! Os arquivos da próxima grande edição
                        estão selados sob sigilo total até a abertura oficial.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {VAULT_CLUES.slice(0, unlockedClues).map((clue) => (
                      <div
                        key={clue.code}
                        className="border border-zinc-800 bg-[#0d0d11] p-3.5 rounded-sm space-y-1"
                      >
                        <p className="font-mono-tabular text-[10px] text-amber-400 uppercase tracking-wider">
                          {clue.code}
                        </p>
                        <p className="text-zinc-200 leading-relaxed">{clue.hint}</p>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {unlockedClues < VAULT_CLUES.length ? (
                      <button
                        type="button"
                        onClick={() => {
                          playStudioTone('click', soundEnabled);
                          setUnlockedClues((prev) => Math.min(VAULT_CLUES.length, prev + 1));
                        }}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Decifrar Próxima Pista ({unlockedClues}/{VAULT_CLUES.length})</span>
                      </button>
                    ) : (
                      <span className="font-mono-tabular text-[11px] text-emerald-400">
                        Todas as pistas disponíveis decifradas!
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate('/inscricao');
                      }}
                      className="min-h-[40px] px-3.5 py-2 border border-zinc-700 hover:border-amber-400 text-zinc-200 rounded-sm"
                    >
                      Ir para Inscrições
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Modal 3: Typing "jp00" / "jpedits" -> Fita Secreta VHS & Central de Segredos */}
            {activeModal === 'vhs_notes' && (
              <>
                <div className="px-5 py-4 border-b border-zinc-800 bg-[#0d0d12] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Disc className="w-4 h-4 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-amber-400">
                        Código de Teclado · &quot;JP00&quot;
                      </p>
                      <h2 className="font-display text-base font-bold text-white truncate">
                        Fita VHS Secreta · Arquivos @JPEdits00
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Fechar fita VHS"
                    className="p-2 text-zinc-400 hover:text-white rounded-sm"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 space-y-4 text-xs">
                  <div className="border border-zinc-800 bg-[#0c0c10] p-4 rounded-sm space-y-2">
                    <p className="font-mono-tabular text-[11px] text-amber-300">
                      TAPE #00 · DIÁRIO DE EDIÇÃO
                    </p>
                    <p className="text-zinc-200 leading-relaxed">
                      &quot;Cada edição aqui no CAMP JP nasce para revelar talentos escondidos na
                      comunidade. Mantenha o flow limpo, respeite o ritmo da música e mostre sua
                      identidade em cada frame.&quot; — <strong>@JPEdits00</strong>
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenArcade();
                      }}
                      className="min-h-[46px] p-3 border border-amber-400/50 bg-amber-400/10 hover:bg-amber-400/20 text-left rounded-sm space-y-0.5"
                    >
                      <p className="font-bold text-amber-300 flex items-center gap-1.5">
                        <Monitor className="w-3.5 h-3.5" />
                        <span>Abrir Arcade Beat-Sync</span>
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Jogo rítmico liberado + Ranking Top 15.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenFrameRush();
                      }}
                      className="min-h-[46px] p-3 border border-emerald-500/45 bg-emerald-500/10 hover:bg-emerald-500/20 text-left rounded-sm space-y-0.5"
                    >
                      <p className="font-bold text-emerald-300 flex items-center gap-1.5">
                        <Clapperboard className="w-3.5 h-3.5" />
                        <span>Testar Frame Rush 24FPS</span>
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Minigame secreto de 3 faixas na timeline.
                      </p>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
                    <span className="text-zinc-400 inline-flex items-center gap-1.5">
                      <Palette className="w-3.5 h-3.5 text-amber-400" />
                      <span>Troca rápida de visual:</span>
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'dourado', label: 'Ouro' },
                          { id: 'pb', label: '35mm P&B' },
                          { id: 'esmeralda', label: 'Esmeralda' },
                          { id: 'carmesim', label: 'Carmesim' },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTheme(t.id)}
                          className="px-2.5 py-1 border border-zinc-700 hover:border-amber-400 text-zinc-200 rounded-sm text-[11px]"
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalTree, document.body) : modalTree;
}
