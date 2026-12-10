import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Send,
  ShieldCheck,
  UserPlus,
  Youtube,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { useRouter } from '../context/RouterContext';
import {
  clearLocalRegistrationReceipt,
  getLocalRegistrationReceipt,
  normalizeYouTubeChannelInput,
  submitRegistration,
  type LocalRegistrationReceipt,
} from '../services/registrationService';
import type { ChampionshipConfig } from '../types/championship';

interface RegistrationPageProps {
  config: ChampionshipConfig;
}

export function RegistrationPage({ config }: RegistrationPageProps) {
  const { navigate } = useRouter();
  const isRegistrationOpen = config.registrationOpen !== false;

  const [receipt, setReceipt] = useState<LocalRegistrationReceipt | null>(() =>
    getLocalRegistrationReceipt(),
  );
  const [name, setName] = useState('');
  const [channelInput, setChannelInput] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRegistrationOpen || submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const saved = await submitRegistration({
        name,
        channelInput,
        contactInfo,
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
      setContactInfo('');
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
      className="max-w-4xl mx-auto px-4 sm:px-6 pt-12 pb-20 space-y-10"
    >
      {/* Header */}
      <header className="space-y-4 border-b border-zinc-800/80 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-mono-tabular uppercase tracking-wider text-amber-400/90">
            Inscrição Oficial · {config.edition}
          </p>
          <span className="text-xs font-medium text-zinc-300">
            {isRegistrationOpen ? 'Inscrições abertas' : 'Inscrições encerradas'}
          </span>
        </div>

        <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white">
          Inscreva seu canal no CAMP JP
        </h1>
        <p className="text-sm sm:text-base text-zinc-400 max-w-2xl leading-relaxed">
          Envie o nome do seu perfil de editor e o link do seu{' '}
          <strong className="text-zinc-200 font-medium">canal no YouTube</strong> (não é necessário
          enviar vídeo agora). A organização <span className="text-zinc-200">@JPEdits00</span>{' '}
          verifica se o canal é real antes de aprovar sua entrada nas chaves.
        </p>
      </header>

      {/* 3-step Editorial Process Strip */}
      <section className="grid sm:grid-cols-3 gap-4">
        {[
          {
            step: '01',
            title: 'Informe seu canal',
            desc: 'Cole a URL do canal ou @arroba oficial no YouTube — links de vídeos não são aceitos aqui.',
          },
          {
            step: '02',
            title: 'Verificação da organização',
            desc: 'O admin confere se o canal existe, carrega sua foto oficial e analisa a vaga.',
          },
          {
            step: '03',
            title: 'Entrada nos grupos A–H',
            desc: 'Após aprovado, seu canal entra automaticamente em um grupo oficial para a disputa.',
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

      {/* Active Registration State */}
      {!isRegistrationOpen ? (
        <section className="border border-zinc-800 bg-[#0b0b0e] p-8 rounded-sm text-center space-y-4">
          <AlertCircle className="w-8 h-8 text-zinc-400 mx-auto" />
          <div className="space-y-1.5">
            <h2 className="font-display text-xl font-semibold text-white">
              As inscrições estão encerradas no momento
            </h2>
            <p className="text-sm text-zinc-400 max-w-md mx-auto">
              Acompanhe os editores selecionados e vote na Fase de Grupos e no Mata-Mata.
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
                O administrador vai conferir seu canal no YouTube ({receipt.channelHandle}) e, se
                aprovado, adicionar você diretamente em um dos grupos oficiais do campeonato.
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
            <div className="grid sm:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor="reg-name"
                  className="block text-xs font-medium text-zinc-300 mb-2"
                >
                  Nome de editor / Vulgo *
                </label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Kauan Edits"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#050506] border border-zinc-800 focus:border-zinc-500 rounded-sm text-white placeholder:text-zinc-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="reg-contact"
                  className="block text-xs font-medium text-zinc-300 mb-2"
                >
                  Discord ou Instagram para contato (opcional)
                </label>
                <input
                  id="reg-contact"
                  type="text"
                  maxLength={120}
                  value={contactInfo}
                  onChange={(e) => setContactInfo(e.target.value)}
                  placeholder="Ex: discord: @seunome ou ig: @seunome"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#050506] border border-zinc-800 focus:border-zinc-500 rounded-sm text-white placeholder:text-zinc-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="reg-channel"
                className="block text-xs font-medium text-zinc-300 mb-2"
              >
                Link ou @ do Canal do YouTube (NÃO envie link de vídeo) *
              </label>
              <input
                id="reg-channel"
                type="text"
                required
                maxLength={500}
                value={channelInput}
                onChange={(e) => setChannelInput(e.target.value)}
                placeholder="Ex: https://www.youtube.com/@SeuCanal ou @SeuCanal"
                className="w-full px-3.5 py-2.5 text-sm bg-[#050506] border border-zinc-800 focus:border-zinc-500 rounded-sm text-white placeholder:text-zinc-600 focus:outline-none"
              />
              {channelInput.trim() && (
                <div className="mt-2.5 text-xs">
                  {channelPreview.ok ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 border border-emerald-900/50 bg-emerald-950/15 px-3 py-2 rounded-sm text-emerald-300">
                      <span className="inline-flex items-center gap-2 min-w-0 truncate">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Canal reconhecido: {channelPreview.url}</span>
                      </span>
                      <a
                        href={channelPreview.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-4 whitespace-nowrap hover:text-white"
                      >
                        Testar link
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
              <label
                htmlFor="reg-notes"
                className="block text-xs font-medium text-zinc-300 mb-2"
              >
                Software ou estilo de edição (opcional)
              </label>
              <textarea
                id="reg-notes"
                rows={3}
                maxLength={400}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: After Effects · AMV / Velocity / Storytelling..."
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
                Sua inscrição só entra no site após a confirmação de canal real pela administração.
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
    </motion.div>
  );
}
