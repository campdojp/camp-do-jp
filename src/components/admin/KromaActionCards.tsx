import {
  Brain,
  CheckCircle2,
  Eye,
  Lock,
  Megaphone,
  MessageSquareOff,
  Palette,
  Radio,
  Shield,
  Sliders,
  Trash2,
  Unlock,
  Wand2,
} from 'lucide-react';
import type {
  AiConfigPatch,
  AiSuggestedAnnouncement,
  AiSuggestedChatAction,
  AiSuggestedRole,
  AiSuggestedStageCue,
  AiSuggestedTournamentAction,
  CustomSiteTheme,
} from '../../types/championship';
import { AtmosphereCanvas } from '../AtmosphereCanvas';
import type { KromaChatEntry } from './KromaContext';
import type { AdminNavigateFn } from './adminUtils';

const PATCH_LABELS: Partial<Record<keyof AiConfigPatch, string>> = {
  title: 'Nome do campeonato',
  championshipName: 'Nome do campeonato',
  edition: 'Edição',
  description: 'Descrição do campeonato',
  heroBadgeLabel: 'Selo do topo',
  heroTagline: 'Frase de destaque',
  publicVoteBannerText: 'Faixa de votação',
  minWatchSecondsBeforeVote: 'Espera antes de votar (s)',
  liveChatEnabled: 'Chat ativado',
  liveChatOpen: 'Chat aberto',
  liveChatLocked: 'Chat somente leitura',
  liveChatSlowModeSeconds: 'Modo lento (s)',
  chatAutoAvatarByHandle: 'Foto automática pelo @ no chat',
  maintenanceMode: 'Modo manutenção',
  maintenanceMessage: 'Aviso de manutenção',
  countdownLabel: 'Texto do cronômetro',
  countdownEndsAt: 'Fim do cronômetro',
  registrationOpen: 'Inscrições abertas',
  registrationStatus: 'Status das inscrições',
  preRegistrationOpen: 'Pré-inscrição aberta',
  preRegistrationHidden: 'Ocultar pré-inscrição',
  preRegistrationLimit: 'Limite da pré-inscrição',
  preRegistrationTitle: 'Título da pré-inscrição',
  preRegistrationDescription: 'Texto da pré-inscrição',
  votingFocusMode: 'Modo foco de votação',
  votingFocusEnabled: 'Foco de votação ativo',
  votingFocusScope: 'Etapa em foco',
  knockoutUnlocked: 'Mata-mata liberado',
  autoSortOpenGroupsFirst: 'Grupos abertos primeiro',
  hideHomeVideosShowcase: 'Ocultar vitrine de vídeos',
  shuffleHomeVideosShowcase: 'Embaralhar vitrine de vídeos',
  showPartnersCorner: 'Mostrar parceiros',
  customFooterNote: 'Nota do rodapé',
  regulation: 'Regulamento',
};

const REG_STATUS_LABELS: Record<string, string> = {
  open: 'Abertas',
  paused: 'Pausadas',
  finished: 'Encerradas',
};

function formatPatchValue(key: keyof AiConfigPatch, val: unknown): string {
  if (typeof val === 'boolean') return val ? 'Ativado' : 'Desativado';
  if (key === 'registrationStatus' && typeof val === 'string') {
    return REG_STATUS_LABELS[val] || val;
  }
  if (key === 'regulation' && val && typeof val === 'object') {
    const count = Object.keys(val as Record<string, unknown>).length;
    return `${count} seç${count === 1 ? 'ão' : 'ões'}`;
  }
  if (key === 'countdownEndsAt' && typeof val === 'string') {
    const ms = Date.parse(val);
    if (!Number.isNaN(ms)) {
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ms));
    }
  }
  const str = String(val ?? '');
  return str.length > 44 ? `${str.slice(0, 42)}…` : str;
}

interface KromaActionCardsProps {
  msg: KromaChatEntry;
  threadId: string;
  busyAction: string | null;
  confirmClearMsgId: string | null;
  setConfirmClearMsgId: (id: string | null) => void;
  onApplyPatch: (threadId: string, entryId: string, patch: AiConfigPatch) => Promise<void>;
  onPublishAnnouncement: (
    threadId: string,
    entryId: string,
    ann: AiSuggestedAnnouncement,
  ) => Promise<void>;
  onTriggerStageCue: (
    threadId: string,
    entryId: string,
    cue: AiSuggestedStageCue,
  ) => Promise<void>;
  onSaveTheme: (threadId: string, entryId: string, theme: CustomSiteTheme) => Promise<void>;
  onApplyChatAction: (
    threadId: string,
    entryId: string,
    act: AiSuggestedChatAction,
  ) => Promise<void>;
  onCreateRole: (threadId: string, entryId: string, role: AiSuggestedRole) => Promise<void>;
  onApplyTournamentAction: (
    threadId: string,
    entryId: string,
    act: AiSuggestedTournamentAction,
  ) => Promise<void>;
  onSaveMemory: (threadId: string, entryId: string, memoryText: string) => Promise<void>;
  onNavigate: AdminNavigateFn;
}

/**
 * Modular, single-elevation confirmation cards for every 1-click action proposed by Kroma.
 * Critical actions (like clearing live chat) always require explicit two-step confirmation.
 */
export function KromaActionCards({
  msg,
  threadId,
  busyAction,
  confirmClearMsgId,
  setConfirmClearMsgId,
  onApplyPatch,
  onPublishAnnouncement,
  onTriggerStageCue,
  onSaveTheme,
  onApplyChatAction,
  onCreateRole,
  onApplyTournamentAction,
  onSaveMemory,
  onNavigate,
}: KromaActionCardsProps) {
  const res = msg.response;
  if (!res) return null;

  return (
    <div className="space-y-2.5 max-w-[460px]">
      {res.suggestedConfigPatch && Object.keys(res.suggestedConfigPatch).length > 0 && (
        <div className="rounded-xl border border-white/[0.09] bg-[#101218] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-2 font-semibold text-amber-300">
              <Sliders className="w-3.5 h-3.5 shrink-0" />
              <span>Ajuste de configuração</span>
            </span>
            {msg.appliedPatch && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Aplicado
              </span>
            )}
          </div>
          <dl className="divide-y divide-white/[0.06] text-xs">
            {(
              Object.entries(res.suggestedConfigPatch) as Array<[keyof AiConfigPatch, unknown]>
            ).map(([k, v]) => (
              <div key={k} className="py-1.5 flex items-center justify-between gap-3">
                <dt className="text-zinc-400 truncate">{PATCH_LABELS[k] || k}</dt>
                <dd className="font-mono-tabular text-zinc-100 shrink-0 text-right max-w-[55%] truncate">
                  {formatPatchValue(k, v)}
                </dd>
              </div>
            ))}
          </dl>
          <button
            type="button"
            disabled={Boolean(msg.appliedPatch) || Boolean(busyAction)}
            onClick={() => void onApplyPatch(threadId, msg.id, res.suggestedConfigPatch!)}
            className="w-full min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
          >
            {msg.appliedPatch ? 'Aplicado ao vivo' : 'Confirmar e aplicar'}
          </button>
        </div>
      )}

      {res.suggestedAnnouncement && (
        <div className="rounded-xl border border-white/[0.09] bg-[#101218] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-2 font-semibold text-amber-300">
              <Megaphone className="w-3.5 h-3.5 shrink-0" />
              <span>Aviso oficial pronto</span>
            </span>
            <span className="text-[11px] text-zinc-400">{res.suggestedAnnouncement.badge}</span>
          </div>
          <div className="space-y-1 text-xs">
            <p className="font-display text-sm font-bold text-white">
              {res.suggestedAnnouncement.title}
            </p>
            <p className="text-zinc-300 leading-relaxed">{res.suggestedAnnouncement.message}</p>
          </div>
          <button
            type="button"
            disabled={Boolean(msg.publishedAnn) || Boolean(busyAction)}
            onClick={() => void onPublishAnnouncement(threadId, msg.id, res.suggestedAnnouncement!)}
            className="w-full min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
          >
            {msg.publishedAnn ? 'Publicado ao vivo' : 'Publicar aviso agora'}
          </button>
        </div>
      )}

      {res.suggestedStageCue && (
        <div className="rounded-xl border border-white/[0.09] bg-[#101218] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-2 font-semibold text-amber-300">
              <Radio className="w-3.5 h-3.5 shrink-0" />
              <span>Telão ao vivo</span>
            </span>
            <span className="font-mono-tabular text-[11px] text-zinc-400">
              {res.suggestedStageCue.durationSec ?? 16}s · {res.suggestedStageCue.badge}
            </span>
          </div>
          <div className="space-y-1 text-xs">
            <p className="font-display text-sm font-bold text-white">
              {res.suggestedStageCue.title}
            </p>
            <p className="text-zinc-300 leading-relaxed">{res.suggestedStageCue.subtitle}</p>
          </div>
          <button
            type="button"
            disabled={Boolean(msg.triggeredStageCue) || Boolean(busyAction)}
            onClick={() => void onTriggerStageCue(threadId, msg.id, res.suggestedStageCue!)}
            className="w-full min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
          >
            {msg.triggeredStageCue ? 'Disparado ao vivo' : 'Disparar no telão agora'}
          </button>
        </div>
      )}

      {res.suggestedTheme && (
        <div className="rounded-xl border border-white/[0.09] bg-[#101218] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-2 font-semibold text-amber-300">
              <Palette className="w-3.5 h-3.5 shrink-0" />
              <span>Tema visual</span>
            </span>
            <span className="text-[11px] text-zinc-400 capitalize">{res.suggestedTheme.mode}</span>
          </div>
          <div
            className="relative overflow-hidden rounded-lg border p-3.5 min-h-[112px] flex flex-col justify-end space-y-1"
            style={{
              backgroundColor: res.suggestedTheme.bg,
              borderColor: res.suggestedTheme.accent,
            }}
          >
            {res.suggestedTheme.atmosphere?.enabled && (
              <AtmosphereCanvas atmosphere={res.suggestedTheme.atmosphere} embedded />
            )}
            <div className="relative z-10 space-y-1">
              <p
                className="font-display text-sm font-bold"
                style={{ color: res.suggestedTheme.text }}
              >
                {res.suggestedTheme.name}
              </p>
              <p
                className="text-[11px] opacity-85"
                style={{ color: res.suggestedTheme.text }}
              >
                {res.suggestedTheme.subtitle}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  {[
                    res.suggestedTheme.bg,
                    res.suggestedTheme.surface,
                    res.suggestedTheme.accent,
                    res.suggestedTheme.text,
                  ].map((hex, i) => (
                    <span
                      key={i}
                      title={hex}
                      className="w-4 h-4 rounded border border-white/25"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                {res.suggestedTheme.atmosphere?.enabled && (
                  <span
                    className="font-mono-tabular text-[10px] font-semibold px-1.5 py-0.5 rounded bg-black/40 border border-white/15"
                    style={{ color: res.suggestedTheme.text }}
                  >
                    {res.suggestedTheme.atmosphere.label}
                    {res.suggestedTheme.atmosphere.shape === 'glyph' &&
                    res.suggestedTheme.atmosphere.glyphs?.length
                      ? ` ${res.suggestedTheme.atmosphere.glyphs.slice(0, 3).join('')}`
                      : ''}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={Boolean(msg.appliedTheme) || Boolean(busyAction)}
              onClick={() => void onSaveTheme(threadId, msg.id, res.suggestedTheme!)}
              className="flex-1 min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
            >
              {msg.appliedTheme ? 'Tema salvo' : 'Salvar tema no site'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('themes')}
              className="min-h-[40px] px-3 rounded-lg border border-white/[0.1] hover:border-white/[0.25] text-zinc-200 text-xs font-medium"
            >
              Estúdio
            </button>
          </div>
        </div>
      )}

      {res.suggestedChatAction &&
        (() => {
          const ca = res.suggestedChatAction!;
          const isClear = ca.action === 'clear';
          const awaitingConfirm = isClear && confirmClearMsgId === msg.id;
          const metaMap: Record<
            AiSuggestedChatAction['action'],
            { title: string; button: string; done: string }
          > = {
            close: { title: 'Fechar chat ao vivo', button: 'Fechar chat agora', done: 'Chat fechado' },
            open: { title: 'Abrir chat ao vivo', button: 'Abrir chat agora', done: 'Chat aberto' },
            lock: {
              title: 'Travar chat (somente leitura)',
              button: 'Travar chat agora',
              done: 'Chat travado',
            },
            unlock: {
              title: 'Destravar chat ao vivo',
              button: 'Destravar chat agora',
              done: 'Chat destravado',
            },
            clear: {
              title: 'Limpar mensagens do chat',
              button: awaitingConfirm ? 'Confirmar limpeza definitiva' : 'Limpar mensagens',
              done: 'Chat limpo',
            },
          };
          const meta = metaMap[ca.action];
          return (
            <div className="rounded-xl border border-white/[0.09] bg-[#101218] p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                {isClear ? (
                  <Trash2 className="w-3.5 h-3.5 text-red-400 shrink-0" />
                ) : ca.action === 'close' ? (
                  <MessageSquareOff className="w-3.5 h-3.5 shrink-0" />
                ) : ca.action === 'lock' ? (
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Unlock className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{meta.title}</span>
              </div>
              {ca.reason && <p className="text-xs text-zinc-400 leading-relaxed">{ca.reason}</p>}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(msg.appliedChatAction) || Boolean(busyAction)}
                  onClick={() => void onApplyChatAction(threadId, msg.id, ca)}
                  className={`flex-1 min-h-[40px] px-3 rounded-lg text-xs font-bold transition-colors disabled:bg-emerald-500/15 disabled:text-emerald-300 ${
                    isClear
                      ? awaitingConfirm
                        ? 'bg-red-500 hover:bg-red-400 text-white'
                        : 'border border-red-500/45 bg-red-500/15 hover:bg-red-500/25 text-red-200'
                      : 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
                  }`}
                >
                  {msg.appliedChatAction ? meta.done : meta.button}
                </button>
                {awaitingConfirm && !msg.appliedChatAction && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearMsgId(null)}
                    className="min-h-[40px] px-3 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-white text-xs"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </div>
          );
        })()}

      {res.suggestedRole &&
        (() => {
          const role = res.suggestedRole!;
          const perms = role.permissions || {};
          const permLabels = [
            perms.canSendWhenLocked && 'Enviar travado',
            perms.canBypassSlowMode && 'Sem modo lento',
            perms.canDeleteMessages && 'Apagar msgs',
            perms.canMuteUsers && 'Mutar usuários',
            perms.highlightMessages && 'Destacar msgs',
          ].filter(Boolean) as string[];
          return (
            <div className="rounded-xl border border-white/[0.09] bg-[#101218] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-amber-300">
                  <Shield className="w-3.5 h-3.5 shrink-0" />
                  <span>Cargo sugerido</span>
                </span>
                <span className="font-mono-tabular text-[11px] text-zinc-400">
                  Prioridade {role.priority ?? 20}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-0.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: role.color }}
                  />
                  <span className="font-display text-sm font-bold text-white truncate">
                    {role.name}
                  </span>
                </div>
                <span
                  className="font-mono-tabular text-[11px] font-semibold"
                  style={{ color: role.color }}
                >
                  {role.displayTag || role.name}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                {permLabels.length > 0 ? permLabels.join(' · ') : 'Destaque visual no chat'}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={Boolean(msg.createdRole) || Boolean(busyAction)}
                  onClick={() => void onCreateRole(threadId, msg.id, role)}
                  className="flex-1 min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
                >
                  {msg.createdRole ? 'Cargo criado' : 'Criar cargo agora'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('community', 'roles')}
                  className="min-h-[40px] px-3 rounded-lg border border-white/[0.1] hover:border-white/[0.25] text-zinc-200 text-xs font-medium"
                >
                  Ver cargos
                </button>
              </div>
            </div>
          );
        })()}

      {res.suggestedTournamentAction &&
        (() => {
          const act = res.suggestedTournamentAction!;
          const title =
            act.action === 'auto_advance'
              ? 'Auto-completar fases do chaveamento'
              : act.action === 'sync_focus'
                ? 'Sincronizar fases e foco da Home'
                : 'Publicar votos do mata-mata (%)';
          const cta =
            act.action === 'auto_advance'
              ? 'Completar agora'
              : act.action === 'sync_focus'
                ? 'Sincronizar agora'
                : 'Publicar agora (%)';
          const doneText = act.action === 'publish_knockout' ? 'Publicado' : 'Concluído';
          const navTarget =
            act.action === 'publish_knockout'
              ? (['voting', 'oitavas'] as const)
              : (['bracket', 'knockout'] as const);

          return (
            <div className="rounded-xl border border-emerald-400/25 bg-[#0d1412] p-3.5 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-emerald-400/12 text-emerald-300 inline-flex items-center justify-center shrink-0">
                  {act.action === 'publish_knockout' ? (
                    <Eye className="w-4 h-4" />
                  ) : (
                    <Wand2 className="w-4 h-4" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">{title}</p>
                  {act.reason && (
                    <p className="text-[11px] text-zinc-300 leading-relaxed mt-0.5">{act.reason}</p>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={Boolean(msg.appliedTournamentAction) || Boolean(busyAction)}
                  onClick={() => void onApplyTournamentAction(threadId, msg.id, act)}
                  className="flex-1 min-h-[40px] rounded-lg bg-emerald-400 hover:bg-emerald-300 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-bold transition-colors"
                >
                  {msg.appliedTournamentAction ? doneText : cta}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate(navTarget[0], navTarget[1])}
                  className="min-h-[40px] px-3 rounded-lg border border-white/[0.1] hover:border-white/[0.25] text-zinc-200 text-xs font-medium"
                >
                  Abrir aba
                </button>
              </div>
            </div>
          );
        })()}

      {res.newMemory && (
        <div className="rounded-xl border border-white/[0.09] bg-[#101218] px-3.5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <Brain className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-amber-300">Salvar na memória</p>
              <p className="text-xs text-zinc-200 leading-relaxed">{res.newMemory}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(msg.savedMemory) || Boolean(busyAction)}
            onClick={() => void onSaveMemory(threadId, msg.id, res.newMemory!)}
            className="min-h-[36px] px-3 rounded-lg bg-white hover:bg-zinc-200 disabled:bg-emerald-500/15 disabled:text-emerald-300 text-zinc-950 text-xs font-semibold shrink-0"
          >
            {msg.savedMemory ? 'Salvo' : 'Memorizar'}
          </button>
        </div>
      )}
    </div>
  );
}
