import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import { AppLoadingScreen } from './components/AppLoadingScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { JpEditsEasterEgg, type EasterEggTab } from './components/JpEditsEasterEgg';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Navbar } from './components/Navbar';
import { PartnerCornerWidget } from './components/PartnerCornerWidget';
import { DEFAULT_CHAMPIONSHIP_CONFIG } from './config/constants';
import { RouterProvider, useRouter } from './context/RouterContext';
import { AdminPage } from './pages/AdminPage';
import { BracketPage } from './pages/BracketPage';
import { GroupDetailPage } from './pages/GroupDetailPage';
import { GroupsPage } from './pages/GroupsPage';
import { HomePage } from './pages/HomePage';
import { ParticipantDetailPage } from './pages/ParticipantDetailPage';
import { RegistrationPage } from './pages/RegistrationPage';
import { RegulationPage } from './pages/RegulationPage';
import { ResultsPage } from './pages/ResultsPage';
import { subscribeAuthSession } from './services/authService';
import { fetchChampionshipBundle } from './services/championshipService';
import { resolveMissingChannelAvatarsBatch } from './services/youtubeLookupService';
import type {
  AuthSessionState,
  ChampionshipConfig,
  Group,
  Matchup,
  Participant,
  PublishedResult,
} from './types/championship';

function AppShell() {
  const { pathname, navigate } = useRouter();
  const [authSession, setAuthSession] = useState<AuthSessionState>({
    ready: false,
    user: null,
    isAdmin: false,
    isBootstrappedAdmin: false,
  });

  const [loadingData, setLoadingData] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isPreviewDemo, setIsPreviewDemo] = useState(false);
  const [matchupsPersisted, setMatchupsPersisted] = useState(false);
  const [dbConfigured, setDbConfigured] = useState(true);
  const [config, setConfig] = useState<ChampionshipConfig>(DEFAULT_CHAMPIONSHIP_CONFIG);
  const [groups, setGroups] = useState<Group[]>([]);
  const [matchups, setMatchups] = useState<Matchup[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [publishedResults, setPublishedResults] = useState<PublishedResult[]>([]);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState<number>(0);

  // @JPEdits00 Easter Eggs: Secret Clapperboard, Konami Code, and 2026 / anonovo celebration
  const [easterEggOpen, setEasterEggOpen] = useState(false);
  const [easterEggTab, setEasterEggTab] = useState<EasterEggTab>('claquete');
  const [newYearEggToast, setNewYearEggToast] = useState(false);

  useEffect(() => {
    let buffer = '';
    const konamiSequence = [
      'ArrowUp',
      'ArrowUp',
      'ArrowDown',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'ArrowLeft',
      'ArrowRight',
      'b',
      'a',
    ];
    let konamiIdx = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      const keyNormalized = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (keyNormalized === konamiSequence[konamiIdx]) {
        konamiIdx += 1;
        if (konamiIdx === konamiSequence.length) {
          konamiIdx = 0;
          setEasterEggTab('beatsync');
          setEasterEggOpen(true);
        }
      } else {
        konamiIdx = keyNormalized === konamiSequence[0] ? 1 : 0;
      }

      if (e.key.length === 1) {
        buffer = (buffer + e.key.toLowerCase()).slice(-10);
        if (buffer.endsWith('jp00') || buffer.endsWith('jpedits')) {
          setEasterEggTab('claquete');
          setEasterEggOpen(true);
          buffer = '';
        } else if (buffer.endsWith('2026') || buffer.endsWith('anonovo')) {
          buffer = '';
          document.documentElement.classList.add('newyear-gold-theme');
          setNewYearEggToast(true);
          window.setTimeout(() => setNewYearEggToast(false), 6000);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    return subscribeAuthSession((session) => {
      setAuthSession(session);
    });
  }, []);

  const attemptedAvatarKeysRef = useRef<Set<string>>(new Set());
  const refreshInFlightRef = useRef(false);
  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  const refreshData = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!authSession.ready) return;
      if (options?.silent && refreshInFlightRef.current) return;
      refreshInFlightRef.current = true;
      if (!options?.silent) {
        setLoadingData(true);
        setLoadError(null);
      }
      try {
        const bundle = await fetchChampionshipBundle(authSession.isAdmin);
        if (typeof bundle.serverTimeMs === 'number' && bundle.serverTimeMs > 0) {
          setServerClockOffsetMs(bundle.serverTimeMs - Date.now());
        }
        setIsPreviewDemo(bundle.isPreviewDemo);
        setMatchupsPersisted(bundle.matchupsPersisted);
        setDbConfigured(bundle.dbConfigured !== false);
        setConfig(bundle.config);
        setGroups(bundle.groups);
        setMatchups(bundle.matchups);
        setParticipants(bundle.participants);
        setPublishedResults(bundle.publishedResults);

        // Background auto-enrichment for participants/partners missing YouTube channel avatar
        const missingItems: Array<{ key: string; channelUrl?: string; youtubeUrl?: string }> = [];
        for (const p of bundle.participants) {
          const itemKey = `p:${p.id}`;
          if (
            !p.isDemo &&
            !p.avatarUrl?.trim() &&
            (p.channelUrl?.trim() || p.youtubeUrl?.trim()) &&
            !attemptedAvatarKeysRef.current.has(itemKey)
          ) {
            attemptedAvatarKeysRef.current.add(itemKey);
            missingItems.push({
              key: itemKey,
              channelUrl: p.channelUrl,
              youtubeUrl: p.youtubeUrl,
            });
          }
        }
        for (const partner of bundle.config.partnerYoutubers || []) {
          const itemKey = `partner:${partner.id}`;
          if (
            !partner.avatarUrl?.trim() &&
            partner.channelUrl?.trim() &&
            !attemptedAvatarKeysRef.current.has(itemKey)
          ) {
            attemptedAvatarKeysRef.current.add(itemKey);
            missingItems.push({
              key: itemKey,
              channelUrl: partner.channelUrl,
            });
          }
        }

        if (missingItems.length > 0) {
          void resolveMissingChannelAvatarsBatch(missingItems).then((resolvedMap) => {
            const hasHits = Object.keys(resolvedMap).length > 0;
            if (!hasHits) return;

            setParticipants((prev) =>
              prev.map((p) => {
                const hit = resolvedMap[`p:${p.id}`];
                if (!hit?.avatarUrl || p.avatarUrl?.trim()) return p;
                return {
                  ...p,
                  avatarUrl: hit.avatarUrl,
                  channelName: p.channelName?.trim() || hit.channelName || p.channelName,
                  channelUrl: p.channelUrl?.trim() || hit.channelUrl || p.channelUrl,
                };
              }),
            );

            setConfig((prev) => {
              const list = prev.partnerYoutubers;
              if (!list || list.length === 0) return prev;
              let changed = false;
              const nextPartners = list.map((partner) => {
                const hit = resolvedMap[`partner:${partner.id}`];
                if (!hit?.avatarUrl || partner.avatarUrl?.trim()) return partner;
                changed = true;
                return {
                  ...partner,
                  avatarUrl: hit.avatarUrl,
                };
              });
              return changed ? { ...prev, partnerYoutubers: nextPartners } : prev;
            });
          });
        }
      } catch (err) {
        if (!options?.silent) {
          setLoadError(
            err instanceof Error ? err.message : 'Erro ao carregar os dados do campeonato.',
          );
        }
      } finally {
        refreshInFlightRef.current = false;
        if (!options?.silent) {
          setLoadingData(false);
        }
        setHasLoadedOnce(true);
      }
    },
    [authSession.ready, authSession.isAdmin],
  );

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  // Adaptive live background polling for public routes so open windows, videos, and results stay synced
  useEffect(() => {
    if (!authSession.ready || cleanPath === '/admin') return;
    let disposed = false;
    let timerId: number | null = null;

    const scheduleNext = () => {
      if (disposed) return;
      const delayMs = document.visibilityState === 'visible' ? 5000 : 20000;
      timerId = window.setTimeout(async () => {
        await refreshData({ silent: true });
        scheduleNext();
      }, delayMs);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (timerId !== null) window.clearTimeout(timerId);
        void refreshData({ silent: true }).finally(() => scheduleNext());
      }
    };

    scheduleNext();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [authSession.ready, cleanPath, refreshData]);

  // Safety fallback so initial loading screen never hangs indefinitely on slow connections
  useEffect(() => {
    const safetyTimer = window.setTimeout(() => setHasLoadedOnce(true), 6000);
    return () => window.clearTimeout(safetyTimer);
  }, []);

  const renderPage = () => {
    if (cleanPath === '/') {
      return (
        <HomePage
          key="home"
          authSession={authSession}
          config={config}
          groups={groups}
          matchups={matchups}
          participants={participants}
          isPreviewDemo={isPreviewDemo}
          serverClockOffsetMs={serverClockOffsetMs}
          onRefreshData={() => refreshData({ silent: true })}
          onSecretTrigger={() => {
            setEasterEggTab('claquete');
            setEasterEggOpen(true);
          }}
        />
      );
    }

    if (cleanPath === '/grupos') {
      return (
        <GroupsPage
          key="grupos"
          config={config}
          groups={groups}
          participants={participants}
          loading={loadingData}
          isPreviewDemo={isPreviewDemo}
        />
      );
    }

    if (cleanPath === '/chaveamento') {
      return (
        <BracketPage
          key="chaveamento"
          config={config}
          groups={groups}
          matchups={matchups}
          participants={participants}
          publishedResults={publishedResults}
          isPreviewDemo={isPreviewDemo}
          matchupsPersisted={matchupsPersisted}
          onRefreshData={() => refreshData({ silent: true })}
        />
      );
    }

    if (cleanPath === '/inscricao') {
      return (
        <RegistrationPage
          key="inscricao"
          config={config}
          groups={groups}
          participants={participants}
          onRefreshData={refreshData}
        />
      );
    }

    if (cleanPath.startsWith('/grupos/')) {
      const groupId = cleanPath.slice('/grupos/'.length).split('/')[0];
      return (
        <GroupDetailPage
          key={`grupo-${groupId}`}
          groupId={groupId}
          config={config}
          groups={groups}
          participants={participants}
          publishedResults={publishedResults}
          isPreviewDemo={isPreviewDemo}
          onRefreshData={() => refreshData({ silent: true })}
        />
      );
    }

    if (cleanPath.startsWith('/participantes/')) {
      const participantId = cleanPath.slice('/participantes/'.length).split('/')[0];
      return (
        <ParticipantDetailPage
          key={`part-${participantId}`}
          participantId={participantId}
          groups={groups}
          participants={participants}
        />
      );
    }

    if (cleanPath === '/resultados') {
      return (
        <ResultsPage
          key="resultados"
          config={config}
          groups={groups}
          matchups={matchups}
          publishedResults={publishedResults}
          loading={loadingData}
        />
      );
    }

    if (cleanPath === '/regulamento') {
      return <RegulationPage key="regulamento" config={config} />;
    }

    if (cleanPath === '/admin') {
      return (
        <AdminPage
          key="admin"
          authSession={authSession}
          config={config}
          groups={groups}
          matchups={matchups}
          matchupsPersisted={matchupsPersisted}
          participants={participants}
          isPreviewDemo={isPreviewDemo}
          dbConfigured={dbConfigured}
          onRefreshData={refreshData}
        />
      );
    }

    return (
      <div key="not-found" className="max-w-4xl mx-auto px-4 sm:px-6 pt-16 text-center space-y-4">
        <h1 className="font-display text-3xl font-bold text-white">Página não encontrada</h1>
        <p className="text-sm text-zinc-400">O endereço solicitado não faz parte do CAMP JP.</p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-5 py-2.5 text-xs font-semibold bg-zinc-100 text-zinc-950 rounded-sm hover:bg-white"
        >
          Voltar para o início
        </button>
      </div>
    );
  };

  const isBootLoading = !authSession.ready || !hasLoadedOnce;

  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Modo temporário de manutenção: a aplicação permanece isolada até a recuperação ser validada.
  const maintenanceFaq = [
    {
      question: 'O que aconteceu com o CAMP JP?',
      answer: 'Identificamos uma falha técnica durante uma atualização dos sistemas do site. Por segurança, deixamos o CAMP JP temporariamente indisponível enquanto verificamos e corrigimos o problema.',
    },
    {
      question: 'Os participantes e os votos foram apagados?',
      answer: 'A tela de manutenção, por si só, não significa que os dados foram apagados. Estamos verificando a integridade das informações antes de liberar o acesso novamente. Não seria correto afirmar que está tudo recuperado antes dessa conferência.',
    },
    {
      question: 'A votação continua acontecendo?',
      answer: 'Enquanto esta tela estiver no ar, não use o site para tentar votar ou enviar informações. Aguarde um comunicado oficial antes de qualquer nova ação.',
    },
    {
      question: 'Quando o site vai voltar?',
      answer: 'Ainda não temos um horário confirmado. Preferimos concluir os testes e liberar tudo com segurança em vez de informar um prazo que talvez não consigamos cumprir.',
    },
    {
      question: 'Preciso fazer alguma coisa?',
      answer: 'Não. Por enquanto, basta aguardar. Você não precisa se cadastrar novamente nem enviar seus dados por mensagem.',
    },
    {
      question: 'Onde serão publicadas as novidades?',
      answer: 'As atualizações sobre o retorno serão divulgadas pelos canais oficiais do JP Edits. Desconfie de links ou mensagens que peçam senha ou informações pessoais.',
    },
  ];

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#050506] px-5 py-14 text-zinc-100 sm:px-6 sm:py-20">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <motion.div
          className="absolute left-1/2 top-[-180px] h-[440px] w-[720px] -translate-x-1/2 rounded-full bg-amber-400/[0.07] blur-[125px]"
          animate={{ opacity: [0.45, 0.8, 0.45], scale: [0.96, 1.04, 0.96] }}
          transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
        />
        <div className="absolute bottom-[-180px] right-[-120px] h-[360px] w-[360px] rounded-full bg-zinc-500/[0.05] blur-[100px]" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_0%,rgba(5,5,6,0.42)_75%)]" />
      </div>

      <motion.div
        className="relative mx-auto w-full max-w-2xl"
        initial={{ opacity: 0, y: 22, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
      >
        <section className="text-center">
          <motion.div
            initial={{ opacity: 0, rotate: -18, scale: 0.7 }}
            animate={{ opacity: 1, rotate: 0, scale: 1 }}
            transition={{ delay: 0.15, duration: 0.65, ease: 'backOut' }}
            className="mx-auto mb-8 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-300/20 bg-amber-300/[0.07] text-amber-200 shadow-[0_0_60px_rgba(251,191,36,0.08)]"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-8 w-8" aria-hidden="true">
              <path d="M12 3.5v2M12 18.5v2M3.5 12h2m13 0h2M5.99 5.99l1.42 1.42m9.18 9.18 1.42 1.42m0-12.02-1.42 1.42m-9.18 9.18-1.42 1.42" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
              <circle cx="12" cy="12" r="4.25" stroke="currentColor" strokeWidth="1.5"/>
            </svg>
          </motion.div>

          <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.32em] text-amber-200/80">CAMP JP · JP EDITS</p>
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-white sm:text-5xl">Estamos em manutenção.</h1>
          <p className="mx-auto mt-6 max-w-lg text-sm leading-7 text-zinc-400 sm:text-base">
            O CAMP JP está temporariamente fora do ar devido a uma falha técnica identificada durante uma atualização.
            Estamos trabalhando para corrigir o problema e conferir as informações antes de reabrir o campeonato.
          </p>

          <div className="mx-auto mt-8 flex max-w-sm items-center justify-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 px-4 py-3">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-300 opacity-40" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-300" />
            </span>
            <span className="text-xs font-medium tracking-wide text-zinc-300">Equipe trabalhando na recuperação</span>
          </div>
        </section>

        <motion.section
          className="mt-14"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35, duration: 0.6 }}
          aria-labelledby="faq-title"
        >
          <div className="mb-5 text-left">
            <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-amber-200/70">Central de informações</p>
            <h2 id="faq-title" className="mt-2 text-xl font-bold text-white sm:text-2xl">Dúvidas frequentes</h2>
            <p className="mt-2 text-sm text-zinc-500">Respostas para as principais perguntas sobre a manutenção.</p>
          </div>

          <div className="overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900/40 text-left">
            {maintenanceFaq.map((item, index) => {
              const isOpen = openFaq === index;
              return (
                <div key={item.question} className={index > 0 ? 'border-t border-zinc-800/80' : ''}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`maintenance-faq-${index}`}
                    onClick={() => setOpenFaq(isOpen ? null : index)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-300/70 sm:px-6"
                  >
                    <span className="text-sm font-medium text-zinc-200">{item.question}</span>
                    <motion.span
                      animate={{ rotate: isOpen ? 45 : 0 }}
                      transition={{ duration: 0.2 }}
                      className="shrink-0 text-xl font-light text-amber-200"
                      aria-hidden="true"
                    >+</motion.span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        id={`maintenance-faq-${index}`}
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.24, ease: 'easeInOut' }}
                        className="overflow-hidden"
                      >
                        <p className="px-5 pb-5 text-sm leading-7 text-zinc-400 sm:px-6">{item.answer}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </motion.section>

        <p className="mt-10 text-center text-[11px] leading-6 tracking-wide text-zinc-600">
          Obrigado pela paciência e por fazer parte do CAMP JP.<br />
          Voltaremos assim que tudo estiver verificado.
        </p>
      </motion.div>
    </main>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RouterProvider>
        <AppShell />
      </RouterProvider>
    </ErrorBoundary>
  );
}
