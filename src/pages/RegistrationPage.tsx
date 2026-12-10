import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Send,
  ShieldCheck,
  UserPlus,
  Users,
  Youtube,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { ParticipantAvatar } from '../components/ParticipantAvatar';
import { isSafeHttpUrl } from '../config/constants';
import { useRouter } from '../context/RouterContext';
import {
  clearLocalRegistrationReceipt,
  getLocalRegistrationReceipt,
  normalizeYouTubeChannelInput,
  submitRegistration,
  type LocalRegistrationReceipt,
} from '../services/registrationService';
import { lookupPublicChannelPreview } from '../services/youtubeLookupService';
import type { ChampionshipConfig, Group, Participant } from '../types/championship';

interface RegistrationPageProps {
  config: ChampionshipConfig;
  groups: Group[];
  participants: Participant[];
}

function normalizeHandleForMatch(urlOrHandle: string | undefined): string {
  const raw = (urlOrHandle || '').trim().toLowerCase();
  if (!raw) return '';
  return raw
    .replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//, '')
    .replace(/\/+$/, '');
}

export function RegistrationPage({ config, groups, participants }: RegistrationPageProps) {
  const { navigate } = useRouter();
  const isRegistrationOpen = config.registrationOpen !== false;

  const [receipt, setReceipt] = useState<LocalRegistrationReceipt | null>(() =>
    getLocalRegistrationReceipt(),
  );
  const [name, setName] = useState('');
  const [channelInput, setChannelInput] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [previewMeta, setPreviewMeta] = useState<{
    channelUrl: string;
    channelName: string | null;
    avatarUrl: string | null;
    loading: boolean;
  }>({
    channelUrl: '',
    channelName: null,
    avatarUrl: null,
    loading: false,
  });

  const channelPreview = useMemo(() => {
    if (!channelInput.trim()) return { ok: false as const, error: null, url: '', handle: '' };
    try {
      const normalized = normalizeYouTubeChannelInput(channelInput);
      return {
        ok: true as const,
        error: null,
        url: normalized.channelUrl,
        handle: normalized.channelHandle,
      };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : 'Canal inválido.',
        url: '',
        handle: '',
      };
    }
  }, [channelInput]);

  // Automatic debounced preview of the channel's YouTube name and face avatar
  useEffect(() => {
    if (!channelPreview.ok || !channelPreview.url) {
      setPreviewMeta({ channelUrl: '', channelName: null, avatarUrl: null, loading: false });
      return;
    }

    let cancelled = false;
    setPreviewMeta((prev) => ({
      ...prev,
      channelUrl: channelPreview.url,
      loading: true,
    }));

    const timer = window.setTimeout(() => {
      void lookupPublicChannelPreview(channelPreview.url)
        .then((res) => {
          if (cancelled) return;
          setPreviewMeta({
            channelUrl: res.channelUrl || channelPreview.url,
            channelName: res.channelName,
            avatarUrl: res.avatarUrl,
            loading: false,
          });
        })
        .catch(() => {
          if (cancelled) return;
          setPreviewMeta({
            channelUrl: channelPreview.url,
            channelName: null,
            avatarUrl: null,
            loading: false,
          });
        });
    }, 550);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [channelPreview.ok, channelPreview.url]);

  const realParticipants = useMemo(
    () => participants.filter((p) => !p.isDemo),
    [participants],
  );
  const exampleSlotsLeft = useMemo(
    () => participants.filter((p) => p.isDemo).length,
    [participants],
  );
  const totalCapacity = Math.max(config.totalParticipants || 32, realParticipants.length);

  // Check if local receipt already became an approved participant
  const approvedMatch = useMemo(() => {
    if (!receipt) return null;
    const receiptHandle = normalizeHandleForMatch(receipt.channelUrl);
    const receiptAlt = normalizeHandleForMatch(receipt.channelHandle);
    return (
      realParticipants.find((p) => {
        const pCh = normalizeHandleForMatch(p.channelUrl);
        if (receiptHandle && pCh && pCh === receiptHandle) return true;
        if (receiptAlt && pCh && pCh === receiptAlt) return true;
        return p.name.trim().toLowerCase() === receipt.name.trim().toLowerCase();
      }) || null
    );
  }, [receipt, realParticipants]);

  const approvedGroup = useMemo(
    () => (approvedMatch ? groups.find((g) => g.id === approvedMatch.groupId) : undefined),
    [approvedMatch, groups],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRegistrationOpen || submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const saved = await submitRegistration({
        name,
        channelInput,
        contactInfo: '',
        notes,
      });
      setReceipt({
        id: saved.id,
        name: saved.name,
        channelUrl: saved.channelUrl,
        channelHandle: saved.channelHandle,
        submittedAtIso: new Date().toISOString(),
      });
      setName('');
      setChannelInput('');
      setNotes('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível enviar sua inscrição.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="max-w-5xl mx-auto px-4 sm:px-6 pt-12 pb-20 space-y-10"
    >
      {/* Header */}
      <header className="space-y-4 border-b border-zinc-800/80 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-mono-tabular uppercase tracking-wider text-amber-400/90">
            Inscrição Oficial · {config.edition} · {realParticipants.length}/{totalCapacity} confirmados
          </p>
          <span className="text-xs font-medium text-zinc-300">
            {isRegistrationOpen
              ? exampleSlotsLeft > 0
                ? `Inscrições abertas · ${exampleSlotsLeft} vagas abertas`
                : 'Inscrições abertas'
              : 'Inscrições encerradas'}
          </span>
        </div>

        <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white">
          Inscreva seu canal no {config.title}
        </h1>
        <p className="text-sm sm:text-base text-zinc-400 max-w-2xl leading-relaxed">
          Envie seu nome (vulgo) de editor e o link do seu{' '}
          <strong className="text-zinc-200 font-medium">canal no YouTube</strong> (não é necessário
          enviar vídeo agora). A organização <span className="text-zinc-200">{config.organizer}</span>{' '}
          confere seu canal e aprova sua entrada nos grupos.
        </p>
      </header>

      {/* 3-step Editorial Process Strip */}
      <section className="grid sm:grid-cols-3 gap-4">
        {[
          {
            step: '01',
            title: 'Informe seu canal',
            desc: 'Cole a URL do canal ou @arroba oficial no YouTube — puxamos seu perfil automaticamente.',
          },
          {
            step: '02',
            title: 'Verificação real',
            desc: 'O admin valida se o canal existe e aprova você ocupando um espaço nos grupos.',
          },
          {
            step: '03',
            title: 'Sorteio nas chaves A–H',
            desc: 'Os editores aprovados entram nas chaves oficiais por sorteio justo e aleatório.',
          },
        ].map((item) => (
          <div
            key={item.step}
            className="border border-zinc-800/80 bg-[#0b0b0e] p-5 rounded-sm space-y-2"
          >
            <p className="font-mono-tabular text-xs font-semibold text-amber-400">{item.step}</p>
            <h2 className="font-display text-sm font-semibold text-white">{item.title}</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">{item.desc}</p>
          </div>
        ))}
      </section>

      {/* Live Approved Status if local receipt is already confirmed in participants */}
      {approvedMatch ? (
        <section className="border border-amber-500/45 bg-[#0b0b0e] p-6 sm:p-8 rounded-sm space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <ParticipantAvatar
                name={approvedMatch.name}
                channelName={approvedMatch.channelName}
                avatarUrl={approvedMatch.avatarUrl}
                sizeClass="w-16 h-16"
              />
              <div className="space-y-1">
                <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-amber-400">
                  Inscrição Aprovada · Confirmado no Campeonato
                </p>
                <h2 className="font-display text-2xl font-bold text-white">
                  {approvedMatch.name} está no {approvedGroup?.name || approvedMatch.groupId.toUpperCase()}!
                </h2>
                <p className="text-xs text-zinc-400">
                  Seu canal foi aprovado pela organização e já aparece oficialmente na chave.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate(`/grupos/${approvedMatch.groupId}`)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors"
            >
              <span>Ver {approvedGroup?.name || 'meu Grupo'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-zinc-800/80 text-xs">
            <span className="text-zinc-400">
              Posição #{approvedMatch.slotOrder} · {approvedMatch.channelName || approvedMatch.name}
            </span>
            <button
              type="button"
              onClick={() => {
                clearLocalRegistrationReceipt();
                setReceipt(null);
              }}
              className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-white transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Inscrever outro canal</span>
            </button>
          </div>
        </section>
      ) : !isRegistrationOpen ? (
        <section className="border border-zinc-800 bg-[#0b0b0e] p-8 rounded-sm text-center space-y-4">
          <AlertCircle className="w-8 h-8 text-zinc-400 mx-auto" />
          <div className="space-y-1.5">
            <h2 className="font-display text-xl font-semibold text-white">
              As inscrições estão encerradas no momento
            </h2>
            <p className="text-sm text-zinc-400 max-w-md mx-auto">
              Acompanhe os editores selecionados abaixo e vote na Fase de Grupos e no Mata-Mata.
            </p>
          </div>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/grupos')}
              className="px-5 py-2.5 text-xs font-semibold bg-zinc-100 text-zinc-950 hover:bg-white rounded-sm transition-colors"
            >
              Ver Grupos e Votar
            </button>
            <button
              type="button"
              onClick={() => navigate('/regulamento')}
              className="px-5 py-2.5 text-xs font-medium border border-zinc-800 text-zinc-300 hover:border-zinc-600 rounded-sm transition-colors"
            >
              Ler Regulamento
            </button>
          </div>
        </section>
      ) : receipt ? (
        <section className="border border-emerald-900/60 bg-[#0b0b0e] p-6 sm:p-8 rounded-sm space-y-5">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-sm border border-emerald-800/70 bg-emerald-950/30 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="space-y-1.5">
              <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-emerald-400">
                Inscrição recebida · Aguardando aprovação
              </p>
              <h2 className="font-display text-xl font-bold text-white">
                {receipt.name}, seu canal foi enviado para análise!
              </h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                A organização vai conferir seu canal no YouTube ({receipt.channelHandle}) e, assim que
                aprovado, esta página mostra em qual grupo você caiu.
              </p>
            </div>
          </div>

          <div className="border border-zinc-800 bg-[#050506] p-4 rounded-sm flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Youtube className="w-4 h-4 text-red-400 shrink-0" />
              <span className="text-zinc-200 font-medium truncate">{receipt.channelUrl}</span>
            </div>
            <a
              href={receipt.channelUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white underline underline-offset-4 whitespace-nowrap"
            >
              <span>Abrir canal</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => navigate('/grupos')}
              className="px-5 py-2.5 text-xs font-semibold bg-zinc-100 text-zinc-950 hover:bg-white rounded-sm transition-colors"
            >
              Ver grupos do campeonato
            </button>
            <button
              type="button"
              onClick={() => {
                clearLocalRegistrationReceipt();
                setReceipt(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Inscrever outro canal</span>
            </button>
          </div>
        </section>
      ) : (
        <section className="border border-zinc-800/90 bg-[#0b0b0e] p-6 sm:p-8 rounded-sm">
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
            <div>
              <label htmlFor="reg-name" className="block text-xs font-medium text-zinc-300 mb-2">
                Nome do editor (vulgo) *
              </label>
              <input
                id="reg-name"
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: JP Edits"
                className="w-full px-3.5 py-2.5 text-sm bg-[#050506] border border-zinc-800 focus:border-zinc-500 rounded-sm text-white placeholder:text-zinc-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="reg-channel"
                className="block text-xs font-medium text-zinc-300 mb-2"
              >
                Link ou @ do Canal do YouTube (não envie link de vídeo) *
              </label>
              <input
                id="reg-channel"
                type="text"
                required
                maxLength={500}
                value={channelInput}
                onChange={(e) => setChannelInput(e.target.value)}
                placeholder="Ex: https://www.youtube.com/@JPEdits00 ou @JPEdits00"
                className="w-full px-3.5 py-2.5 text-sm bg-[#050506] border border-zinc-800 focus:border-zinc-500 rounded-sm text-white placeholder:text-zinc-600 focus:outline-none"
              />
              {channelInput.trim() && (
                <div className="mt-3 text-xs">
                  {channelPreview.ok ? (
                    <div className="border border-emerald-900/50 bg-emerald-950/15 p-3.5 rounded-sm flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <ParticipantAvatar
                          name={name || previewMeta.channelName || channelPreview.handle}
                          channelName={previewMeta.channelName || channelPreview.handle}
                          avatarUrl={previewMeta.avatarUrl || ''}
                          sizeClass="w-12 h-12"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <p className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {previewMeta.loading
                                ? 'Buscando foto e nome do canal...'
                                : previewMeta.channelName
                                  ? `Canal encontrado: ${previewMeta.channelName}`
                                  : 'Canal reconhecido'}
                            </span>
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {channelPreview.url}
                          </p>
                        </div>
                      </div>
                      <a
                        href={channelPreview.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-200 underline underline-offset-4 whitespace-nowrap hover:text-white"
                      >
                        <span>Conferir canal</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  ) : (
                    <p className="text-amber-300 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{channelPreview.error}</span>
                    </p>
                  )}
                </div>
              )}
            </div>

            <div>
              <label htmlFor="reg-notes" className="block text-xs font-medium text-zinc-300 mb-2">
                Estilo de edição ou observação (opcional)
              </label>
              <textarea
                id="reg-notes"
                rows={3}
                maxLength={400}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: After Effects · Velocity / AMV / Motion..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#050506] border border-zinc-800 focus:border-zinc-500 rounded-sm text-white placeholder:text-zinc-600 focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div className="border border-red-900/60 bg-red-950/30 px-4 py-3 rounded-sm text-xs text-red-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-zinc-800/80">
              <p className="text-[11px] text-zinc-500">
                Sua inscrição entra após a verificação de canal real pela administração.
              </p>
              <button
                type="submit"
                disabled={submitting || !channelPreview.ok}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Send className="w-4 h-4" />
                <span>{submitting ? 'Enviando inscrição...' : 'Enviar inscrição'}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Confirmed Editors Roster */}
      <section className="space-y-5 pt-4 border-t border-zinc-800/80">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-mono-tabular text-amber-400 uppercase tracking-wider">
              Confirmados na Edição
            </p>
            <h2 className="font-display text-2xl font-bold text-white mt-0.5">
              Editores já Confirmados ({realParticipants.length}/{totalCapacity})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => navigate('/grupos')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Ver todos os grupos →</span>
          </button>
        </div>

        {realParticipants.length === 0 ? (
          <div className="border border-dashed border-zinc-800 bg-[#0b0b0e] p-8 rounded-sm text-center text-xs text-zinc-500">
            Nenhum editor confirmado ainda — envie seu canal acima para ser um dos primeiros!
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {realParticipants.map((p) => {
              const grp = groups.find((g) => g.id === p.groupId);
              const safeChannel = p.channelUrl && isSafeHttpUrl(p.channelUrl) ? p.channelUrl : '';
              return (
                <div
                  key={p.id}
                  className="border border-zinc-800/80 bg-[#0b0b0e] p-3.5 rounded-sm flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ParticipantAvatar
                      name={p.name}
                      channelName={p.channelName}
                      avatarUrl={p.avatarUrl}
                      sizeClass="w-10 h-10"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{p.name}</p>
                      <p className="text-[11px] text-zinc-500 truncate">
                        {grp?.name || p.groupId.toUpperCase()} · {p.channelName || 'Canal verificado'}
                      </p>
                    </div>
                  </div>
                  {safeChannel ? (
                    <a
                      href={safeChannel}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Abrir canal de ${p.name}`}
                      className="p-2 text-zinc-400 hover:text-white border border-zinc-800 hover:border-zinc-600 rounded-sm shrink-0"
                    >
                      <Youtube className="w-3.5 h-3.5 text-red-400" />
                    </a>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </motion.div>
  );
}
