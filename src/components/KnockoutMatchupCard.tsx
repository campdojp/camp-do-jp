import {
  Award,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  Play,
  Scale,
  Share2,
  Trash2,
  Vote,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  applyParticipantStageVideo,
  isSafeHttpUrl,
  resolveParticipantVideoForStage,
} from '../config/constants';
import { useRouter } from '../context/RouterContext';
import type {
  ChampionshipConfig,
  Matchup,
  Participant,
  PublishedResult,
  SandboxTestVote,
  VoterReceipt,
} from '../types/championship';
import { getKnockoutStageLabel, getVotingStatusInfo } from '../utils/votingRules';
import { ParticipantAvatar } from './ParticipantAvatar';
import { VideoThumbnail } from './VideoThumbnail';
import { VoteWatchGateBar, useVoteWatchTimer } from './VoteWatchGate';

interface KnockoutMatchupCardProps {
  matchup: Matchup;
  config?: ChampionshipConfig;
  participants: Participant[];
  seedA: string;
  seedB: string;
  hasRoundOf32: boolean;
  receipt?: VoterReceipt | null;
  publishedResult?: PublishedResult;
  matchupsPersisted: boolean;
  isPreviewDemo: boolean;
  loadingReceipts?: boolean;
  focused?: boolean;
  exportingImage?: boolean;
  nowMs: number;
  sandboxMode?: boolean;
  sandboxVotes?: SandboxTestVote[];
  onDeleteSandboxVote?: (voteId: string) => void;
  onWatch: (participant: Participant) => void;
  onVote: (matchup: Matchup, participant: Participant) => void;
  onFocusMatchup?: (matchupId: string) => void;
  onDownloadPng?: (matchup: Matchup) => void;
  onCompare?: (matchup: Matchup) => void;
  onVsSecretClick?: (matchup: Matchup) => void;
}

export function KnockoutMatchupCard({
  matchup,
  config,
  participants,
  seedA,
  seedB,
  hasRoundOf32,
  receipt,
  publishedResult,
  matchupsPersisted,
  isPreviewDemo,
  loadingReceipts = false,
  focused = false,
  exportingImage = false,
  nowMs,
  sandboxMode = false,
  sandboxVotes = [],
  onDeleteSandboxVote,
  onWatch,
  onVote,
  onFocusMatchup,
  onDownloadPng,
  onCompare,
  onVsSecretClick,
}: KnockoutMatchupCardProps) {
  const { navigate } = useRouter();
  const [shareCopied, setShareCopied] = useState(false);
  const info = sandboxMode
    ? { effectiveStatus: 'open' as const, label: 'Simulação Ativa · Votação aberta' }
    : getVotingStatusInfo(matchup, nowMs);
  const votingOpen = sandboxMode ? true : info.effectiveStatus === 'open';

  const activeSandboxVotes = sandboxMode
    ? sandboxVotes.filter((v) => {
        const expMs = Date.parse(v.expiresAt);
        return Number.isFinite(expMs) && expMs > nowMs;
      })
    : [];

  const cardRef = useRef<HTMLElement | null>(null);
  const [inViewport, setInViewport] = useState(false);

  const hasBothCompetitors = Boolean(matchup.participantAId && matchup.participantBId);
  const canRequireWatch =
    !sandboxMode &&
    votingOpen &&
    matchupsPersisted &&
    !isPreviewDemo &&
    !receipt &&
    hasBothCompetitors;

  useEffect(() => {
    if (!canRequireWatch) {
      setInViewport(false);
      return;
    }
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInViewport(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setInViewport(entry.isIntersecting);
        }
      },
      { threshold: 0.25 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [canRequireWatch]);

  const watchActive = canRequireWatch && (inViewport || focused);
  const watchTimer = useVoteWatchTimer(
    `matchup:${matchup.id}`,
    sandboxMode ? 0 : config?.minWatchSecondsBeforeVote,
    watchActive,
  );

  const renderCompetitorSide = (participantId: string, seedLabel: string) => {
    const rawParticipant = participantId
      ? participants.find((p) => p.id === participantId)
      : undefined;
    const stageVideoInfo = rawParticipant
      ? resolveParticipantVideoForStage(rawParticipant, matchup.stage, config)
      : null;
    const participant = rawParticipant
      ? applyParticipantStageVideo(rawParticipant, matchup.stage, config)
      : undefined;
    const isWinner = Boolean(
      matchup.winnerId && participant && matchup.winnerId === participant.id,
    );
    const isVotedFor = Boolean(receipt && participant && receipt.participantId === participant.id);
    const canVote = sandboxMode
      ? Boolean(participant)
      : votingOpen &&
        matchupsPersisted &&
        !isPreviewDemo &&
        (!receipt || matchup.allowVoteChange);
    const voteReady = sandboxMode ? Boolean(participant) : canVote && (Boolean(receipt) || watchTimer.unlocked);

    if (!participant) {
      return (
        <div className="p-5 bg-[#08080a] border border-zinc-800/70 rounded-sm flex flex-col justify-center items-center text-center min-h-[210px] space-y-2">
          <span className="font-mono-tabular text-[11px] text-zinc-400">{seedLabel}</span>
          <p className="text-sm font-medium text-zinc-300">Aguardando definição</p>
          <p className="text-xs text-zinc-500 max-w-xs">
            {matchup.stage === 'round_of_32' || (matchup.stage === 'round_of_16' && !hasRoundOf32)
              ? `Vaga destinada ao ${seedLabel} na Fase de Grupos.`
              : `Aguardando resultado de ${seedLabel}.`}
          </p>
        </div>
      );
    }

    const channelTitle = participant.channelName?.trim() || participant.name;
    const hasChannelUrl = Boolean(participant.channelUrl && isSafeHttpUrl(participant.channelUrl));
    const sandboxVotesForParticipant = activeSandboxVotes.filter(
      (v) => v.participantId === participant.id,
    );

    return (
      <div
        className={`border rounded-sm bg-[#08080a] flex flex-col justify-between overflow-hidden transition-colors ${
          isWinner
            ? 'border-amber-400/70'
            : isVotedFor || sandboxVotesForParticipant.length > 0
              ? 'border-zinc-300'
              : 'border-zinc-800/80 hover:border-zinc-700'
        }`}
      >
        <div>
          <VideoThumbnail participant={participant} onWatch={() => onWatch(participant)} />

          <div className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <ParticipantAvatar
                  name={participant.name}
                  channelName={channelTitle}
                  avatarUrl={participant.avatarUrl}
                  channelUrl={participant.channelUrl}
                  youtubeUrl={participant.youtubeUrl}
                  sizeClass="w-10 h-10"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular text-[10px] text-zinc-500 shrink-0">
                      {seedLabel}
                    </span>
                    {isWinner && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-100 shrink-0">
                        <Award className="w-2.5 h-2.5" />
                        <span>Venceu</span>
                      </span>
                    )}
                    {sandboxMode && sandboxVotesForParticipant.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono-tabular font-semibold text-amber-400 shrink-0">
                        +{sandboxVotesForParticipant.length} teste
                      </span>
                    )}
                  </div>
                  <p className="font-display text-sm font-semibold text-white truncate">
                    {participant.name}
                  </p>
                  <p className="text-xs text-zinc-400 truncate">{channelTitle}</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {hasChannelUrl && (
                  <a
                    href={participant.channelUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Canal de ${participant.name}`}
                    className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-zinc-400 hover:text-white border border-zinc-800 rounded-sm transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                {!sandboxMode && (
                  <button
                    type="button"
                    onClick={() => navigate(`/participantes/${participant.id}`)}
                    className="min-h-[36px] px-2.5 py-1 text-[11px] text-zinc-300 hover:text-white border border-zinc-800 rounded-sm"
                  >
                    Perfil
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-zinc-300 line-clamp-1">{participant.editTitle}</p>
              {stageVideoInfo?.isStageSwap && stageVideoInfo.activeStage !== 'groups' && (
                <span className="text-[10px] font-mono-tabular text-amber-300 shrink-0">
                  Edit · {getKnockoutStageLabel(stageVideoInfo.activeStage)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-zinc-800/80 bg-[#050506] flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => {
              onFocusMatchup?.(matchup.id);
              onWatch(participant);
            }}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-2 text-xs text-zinc-300 hover:text-white transition-colors"
          >
            <Play className="w-3.5 h-3.5 text-amber-400" />
            <span>Assistir</span>
          </button>

          {!sandboxMode && isVotedFor ? (
            <span className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-emerald-300 border border-emerald-500/40 bg-emerald-500/10 rounded-sm">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Seu voto</span>
            </span>
          ) : (
            (() => {
              const isButtonDisabled = loadingReceipts || !voteReady;
              return (
                <button
                  type="button"
                  disabled={isButtonDisabled}
                  onClick={(e) => {
                    e.stopPropagation();
                    onFocusMatchup?.(matchup.id);
                    onVote(matchup, participant);
                  }}
                  className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold rounded-md transition-colors whitespace-nowrap ${
                    voteReady
                      ? 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
                      : 'bg-zinc-900 text-zinc-400 border border-zinc-800 cursor-not-allowed'
                  }`}
                >
                  <Vote className="w-3.5 h-3.5" />
                  <span
                    className={
                      !sandboxMode && canVote && !receipt && !watchTimer.unlocked
                        ? 'font-mono-tabular'
                        : ''
                    }
                  >
                    {sandboxMode
                      ? 'Votar (Teste 5s)'
                      : !matchupsPersisted || isPreviewDemo
                        ? 'Aguardando abertura'
                        : !votingOpen
                          ? info.label
                          : receipt && !matchup.allowVoteChange
                            ? 'Voto utilizado'
                            : !receipt && !watchTimer.unlocked
                              ? `Aguarde ${watchTimer.remainingSec}s`
                              : receipt && matchup.allowVoteChange
                                ? 'Trocar voto'
                                : 'Votar neste confronto'}
                  </span>
                </button>
              );
            })()
          )}
        </div>
      </div>
    );
  };

  const sandboxTotal = activeSandboxVotes.length;
  const participantA = participants.find((p) => p.id === matchup.participantAId);
  const participantB = participants.find((p) => p.id === matchup.participantBId);

  const copyWithFallback = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fall through to execCommand fallback
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleShareMatchup = async () => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://camp-do-jp.vercel.app';
    const shareUrl = `${origin}/chaveamento?duelo=${encodeURIComponent(matchup.id)}`;
    const stageName = getKnockoutStageLabel(matchup.stage);
    const duelNames =
      participantA && participantB
        ? `${participantA.name} × ${participantB.name}`
        : matchup.label;
    const shareBody = [
      `🏆 *CAMP JP · ${stageName}*`,
      `🔥 Duelo: ${duelNames}`,
      '',
      'Assista às duas edits com som e vote na melhor! Seu voto é rápido, gratuito e 100% secreto.',
      `👉 Entre no site e vote agora: ${shareUrl}`,
    ].join('\n');

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `CAMP JP · ${duelNames}`,
          text: shareBody,
          url: shareUrl,
        });
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }

    const copied = await copyWithFallback(shareBody);
    if (copied) {
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2600);
    }
  };

  return (
    <section
      ref={cardRef}
      id={`match-${matchup.id}`}
      className={`border rounded-xl p-4 sm:p-6 space-y-5 bg-[#0b0b0e] transition-all ${
        watchActive
          ? 'border-amber-400/65 shadow-[0_0_24px_-16px_rgba(251,191,36,0.4)]'
          : 'border-zinc-800/80 hover:border-zinc-700'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <h3 className="font-display text-lg font-semibold text-white">{matchup.label}</h3>
          <span aria-hidden="true" className="text-zinc-600">
            ·
          </span>
          <span
            className={`text-xs ${
              votingOpen ? 'text-zinc-100 font-medium' : 'text-zinc-500'
            }`}
          >
            {info.label}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {sandboxMode ? (
            <span className="inline-flex items-center gap-1.5 font-mono-tabular text-xs text-amber-300">
              <Clock className="w-3.5 h-3.5" />
              <span>
                {sandboxTotal > 0
                  ? `${sandboxTotal} voto${sandboxTotal > 1 ? 's' : ''} de teste ativo${sandboxTotal > 1 ? 's' : ''}`
                  : 'Clique em Votar para testar (auto-deleta em 5s)'}
              </span>
            </span>
          ) : (
            <span className="font-mono-tabular text-xs text-zinc-500">
              {receipt ? 'Voto registrado' : '1 voto disponível'}
            </span>
          )}
          {!sandboxMode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void handleShareMatchup();
              }}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold border rounded-md whitespace-nowrap transition-colors ${
                shareCopied
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-400/45 bg-amber-400/10 hover:bg-amber-400/20 text-amber-200'
              }`}
            >
              {shareCopied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Convite copiado!</span>
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Compartilhar</span>
                </>
              )}
            </button>
          )}
          {!sandboxMode && onCompare && hasBothCompetitors && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCompare(matchup);
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold border border-zinc-700 hover:border-amber-400/60 bg-[#121216] text-zinc-200 hover:text-amber-200 rounded-md whitespace-nowrap transition-colors"
            >
              <Scale className="w-3.5 h-3.5 text-amber-400" />
              <span>Comparar</span>
            </button>
          )}
          {onDownloadPng && (
            <button
              type="button"
              disabled={exportingImage}
              onClick={(e) => {
                e.stopPropagation();
                onDownloadPng(matchup);
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium border border-zinc-700 hover:border-amber-400/60 bg-[#121216] text-zinc-200 hover:text-white rounded-md whitespace-nowrap transition-colors"
            >
              <Camera className="w-3 h-3 text-amber-400" />
              <span>{exportingImage ? 'Gerando...' : 'Foto PNG'}</span>
            </button>
          )}
        </div>
      </div>

      {canRequireWatch && (
        <VoteWatchGateBar
          timer={watchTimer}
          compact
          active={watchActive}
          label="Assista às duas edits deste duelo para liberar o voto"
          waitingLabel={`Role até este duelo para contar os ${watchTimer.totalSeconds}s`}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-11 gap-4 items-stretch">
        <div className="lg:col-span-5">
          {renderCompetitorSide(matchup.participantAId, seedA)}
        </div>

        <div className="lg:col-span-1 flex items-center justify-center py-1">
          <button
            type="button"
            onClick={() => onVsSecretClick?.(matchup)}
            title="Confronto direto"
            className="font-mono-tabular text-xs font-semibold text-zinc-400 px-3 py-1 border border-zinc-800 bg-[#08080a] rounded-sm hover:border-zinc-700 transition-colors"
          >
            VS
          </button>
        </div>

        <div className="lg:col-span-5">
          {renderCompetitorSide(matchup.participantBId, seedB)}
        </div>
      </div>

      {sandboxMode ? (
        <div className="border-t border-zinc-800/80 pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-300">
            <span>Contagem efêmera do simulador (isolada do torneio oficial)</span>
            <span className="font-mono-tabular text-amber-400 font-semibold">
              {sandboxTotal} {sandboxTotal === 1 ? 'voto ativo' : 'votos ativos'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[participantA, participantB]
              .filter((p): p is Participant => Boolean(p))
              .map((p) => {
                const count = activeSandboxVotes.filter((v) => v.participantId === p.id).length;
                const pct = sandboxTotal > 0 ? (count / sandboxTotal) * 100 : 0;
                return (
                  <div
                    key={p.id}
                    className="border border-zinc-800/80 bg-[#08080a] p-3 rounded-sm space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-zinc-100 truncate">{p.name}</span>
                      <span className="font-mono-tabular text-amber-300 shrink-0">
                        {count} ({pct.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-zinc-900 rounded-sm overflow-hidden">
                      <div
                        style={{ width: `${Math.max(count > 0 ? 6 : 0, pct)}%` }}
                        className="h-full bg-amber-400 transition-all duration-200"
                      />
                    </div>
                  </div>
                );
              })}
          </div>

          {activeSandboxVotes.length > 0 && (
            <div className="space-y-1.5">
              {activeSandboxVotes.map((sv) => {
                const expMs = Date.parse(sv.expiresAt);
                const remMs = Math.max(0, expMs - nowMs);
                const remSec = (remMs / 1000).toFixed(1);
                const pctLeft = Math.min(100, Math.max(0, (remMs / 5000) * 100));
                const votedName =
                  participants.find((p) => p.id === sv.participantId)?.name || sv.participantId;
                return (
                  <div
                    key={sv.id}
                    className="border border-amber-500/40 bg-amber-500/5 px-3 py-2 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0 animate-pulse" />
                      <span className="text-zinc-200 truncate">
                        Voto em <strong className="text-white">{votedName}</strong> contabilizado ·
                        exclusão automática em{' '}
                        <strong className="font-mono-tabular text-amber-300">{remSec}s</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="w-24 h-1.5 bg-zinc-900 rounded-sm overflow-hidden">
                        <div
                          style={{ width: `${pctLeft}%` }}
                          className="h-full bg-amber-400 transition-all duration-100"
                        />
                      </div>
                      {onDeleteSandboxVote && (
                        <button
                          type="button"
                          onClick={() => onDeleteSandboxVote(sv.id)}
                          aria-label="Excluir voto de teste agora"
                          className="text-zinc-400 hover:text-red-300 p-1 rounded-sm"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : publishedResult && matchup.resultsPublished ? (
        <div className="border-t border-zinc-800/80 pt-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Apuração oficial do confronto</span>
            <span className="font-mono-tabular">Percentual oficial</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {publishedResult.standings.map((row) => (
              <div
                key={row.participantId}
                className="border border-zinc-800/80 bg-[#08080a] p-3 rounded-sm space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-zinc-100 truncate">{row.participantName}</span>
                  <span className="font-mono-tabular font-semibold text-white shrink-0">
                    {row.percentage.toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 w-full bg-zinc-900 rounded-sm overflow-hidden">
                  <div
                    style={{ width: `${Math.max(2, row.percentage)}%` }}
                    className={`h-full ${row.qualified ? 'bg-amber-400' : 'bg-zinc-600'}`}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="border-t border-zinc-800/70 pt-3 flex items-center gap-2 text-[11px] text-zinc-500">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>
            Voto secreto — os votos do confronto ficam ocultos até a liberação oficial do organizador.
          </span>
        </div>
      )}
    </section>
  );
}
