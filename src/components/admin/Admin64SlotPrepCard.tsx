import {
  CheckCircle2,
  Circle,
  KeyRound,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useMemo } from 'react';
import {
  applyTournamentFormat,
  ensureChampionshipInitialized,
} from '../../services/championshipService';
import { prepare64SlotsSafely } from '../../services/registrationService';
import type {
  ChampionshipConfig,
  Group,
  Matchup,
  Participant,
  PreRegistrationRecord,
  RegistrationRecord,
} from '../../types/championship';
import { compute64SlotReadiness } from '../../utils/seasonalGreetings';
import type { AdminActionRunner } from './adminUtils';

interface Admin64SlotPrepCardProps {
  configDraft: ChampionshipConfig;
  setConfigDraft: React.Dispatch<React.SetStateAction<ChampionshipConfig>>;
  groups: Group[];
  participants: Participant[];
  matchups: Matchup[];
  registrations: RegistrationRecord[];
  preRegistrations: PreRegistrationRecord[];
  isPreviewDemo: boolean;
  busyAction: string | null;
  runAction: AdminActionRunner;
  onJumpToSecretInvite?: () => void;
}

export function Admin64SlotPrepCard({
  configDraft,
  setConfigDraft,
  groups,
  participants,
  matchups,
  registrations,
  preRegistrations,
  isPreviewDemo,
  busyAction,
  runAction,
  onJumpToSecretInvite,
}: Admin64SlotPrepCardProps) {
  const readiness = useMemo(
    () =>
      compute64SlotReadiness({
        config: configDraft,
        groups,
        participants,
        matchups,
        registrations,
        preRegistrations,
      }),
    [configDraft, groups, participants, matchups, registrations, preRegistrations],
  );

  const handleSafePrepare = () => {
    void runAction(
      'prepare-64-slots-safe',
      async () => {
        if (isPreviewDemo) await ensureChampionshipInitialized(false);
        const res = await prepare64SlotsSafely();
        setConfigDraft(res.config);
      },
      'Infraestrutura de 64 vagas pré-aquecida com segurança! A edição atual e os votos permaneceram 100% intactos.',
    );
  };

  const handleActivate64Live = () => {
    void runAction(
      'activate-64-live',
      async () => {
        if (isPreviewDemo) await ensureChampionshipInitialized(false);
        const saved = await applyTournamentFormat('64_8x8');
        setConfigDraft(saved);
      },
      'Estrutura pública alterada para 64 vagas (8 grupos × 8 + 16-avos) preservando participantes e votos.',
    );
  };

  return (
    <section className="rounded-xl border border-amber-400/25 bg-[#0c0e13] p-5 space-y-5 text-xs">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-amber-300 font-semibold text-sm">
            <Layers className="w-4 h-4 shrink-0" />
            <span>Preparação Segura · Camp de 64 Vagas (8 Grupos × 8 + 16-avos)</span>
          </div>
          <p className="text-zinc-400 leading-relaxed max-w-2xl">
            Prepara o banco de canais, o convite privado e a fila de 64 vagas nos bastidores{' '}
            <strong className="text-zinc-200 font-medium">
              sem alterar grupos, votos ou confrontos da edição atual
            </strong>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={handleSafePrepare}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold bg-amber-400 hover:bg-amber-300 text-zinc-950 transition-colors disabled:opacity-45 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {busyAction === 'prepare-64-slots-safe'
                ? 'Preparando...'
                : readiness.isStaged
                  ? 'Atualizar Pré-Aquecimento (Seguro)'
                  : 'Pré-Aquecer 64 Vagas (Modo Seguro)'}
            </span>
          </button>

          {!readiness.is64Active && (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={handleActivate64Live}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold border border-white/[0.12] bg-[#07090d] hover:border-amber-400/50 text-zinc-200 transition-colors disabled:opacity-45 whitespace-nowrap"
            >
              <span>Ativar 64 Vagas ao Vivo</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Protection Notice + Pool Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-5 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-emerald-200">Edição atual 100% protegida</p>
            <p className="text-[11px] text-zinc-300 leading-relaxed">
              {readiness.activeRealParticipants} editores reais em {readiness.activeGroupsCount}{' '}
              grupos e {readiness.activeMatchupsLiveCount} confrontos continuam isolados sem risco
              de perda de votos.
            </p>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#07090d] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular">
            <span className="text-zinc-200 font-semibold">
              Pool projetado para próxima edição de 64 vagas
            </span>
            <span className="text-amber-300 font-bold">
              {readiness.projectedPoolFor64}/64 ({readiness.progressPct64}%)
            </span>
          </div>
          <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber-400 rounded-full transition-all duration-300"
              style={{ width: `${readiness.progressPct64}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span>
              Convite secreto: {readiness.secret64Count}/{readiness.secret64Limit} · Pré confirmada:{' '}
              {readiness.preRegConfirmedCount} · Pendentes: {readiness.pendingRegistrationsCount}
            </span>
            {onJumpToSecretInvite && (
              <button
                type="button"
                onClick={onJumpToSecretInvite}
                className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-semibold"
              >
                <KeyRound className="w-3 h-3" />
                <span>Gerenciar Link 64 Vagas</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Checklist Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
        {readiness.checklist.map((item) => (
          <div
            key={item.id}
            className={`rounded-xl border p-3.5 space-y-1 ${
              item.done
                ? 'border-emerald-500/30 bg-emerald-500/[0.04]'
                : 'border-white/[0.08] bg-[#07090d]'
            }`}
          >
            <div className="flex items-center gap-2">
              {item.done ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <Circle className="w-4 h-4 text-zinc-500 shrink-0" />
              )}
              <span className="font-semibold text-white">{item.label}</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed pl-6">{item.detail}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
