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

  // Modo temporário de manutenção: oculta a aplicação enquanto a recuperação é realizada.
  return (
    <main className="relative min-h-screen overflow-hidden bg-[#050506] text-zinc-100 flex items-center justify-center px-6 py-16">
      <div className="pointer-events-none absolute inset-0 opacity-60" aria-hidden="true">
        <div className="absolute left-1/2 top-0 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-amber-400/[0.06] blur-[120px]" />
        <div className="absolute bottom-[-180px] right-[-120px] h-[360px] w-[360px] rounded-full bg-zinc-500/[0.05] blur-[100px]" />
      </div>
      <section className="relative w-full max-w-xl text-center">
        <div className="mx-auto mb-9 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-300/20 bg-amber-300/[0.07] text-amber-200 shadow-[0_0_60px_rgba(251,191,36,0.08)]">
          <svg viewBox="0 0 24 24" fill="none" className="h-8 w-8" aria-hidden="true">
            <path d="M12 3.5v2M12 18.5v2M3.5 12h2m13 0h2M5.99 5.99l1.42 1.42m9.18 9.18 1.42 1.42m0-12.02-1.42 1.42m-9.18 9.18-1.42 1.42" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            <circle cx="12" cy="12" r="4.25" stroke="currentColor" strokeWidth="1.5"/>
          </svg>
        </div>
        <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.32em] text-amber-200/80">CAMP JP · JP EDITS</p>
        <h1 className="font-display text-4xl font-extrabold tracking-tight text-white sm:text-5xl">Estamos em manutenção.</h1>
        <p className="mx-auto mt-6 max-w-md text-sm leading-7 text-zinc-400 sm:text-base">
          O site está temporariamente indisponível enquanto trabalhamos para restabelecer tudo com segurança.
        </p>
        <div className="mx-auto mt-9 flex max-w-sm items-center justify-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 px-4 py-3">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-300 opacity-40" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-300" />
          </span>
          <span className="text-xs font-medium tracking-wide text-zinc-300">Equipe trabalhando na recuperação</span>
        </div>
        <p className="mt-10 text-[11px] tracking-wide text-zinc-600">Obrigado pela paciência. Voltaremos assim que possível.</p>
      </section>
    </main>
  );
    <div
      className="min-h-screen flex flex-col bg-[#050506] studio-backdrop text-zinc-100 pb-16 md:pb-0"
      aria-busy={isBootLoading}
    >
      <Navbar
        onSecretTrigger={() => {
          setEasterEggTab('claquete');
          setEasterEggOpen(true);
        }}
      />
      <main className="flex-1">
        {newYearEggToast && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4">
            <div className="studio-panel-accent px-4 py-3 rounded-sm text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
              <span>
                Modo Especial Ano Novo ativado (@JPEdits00 · Edição 2026)! Quem ainda não
                participou desta edição tem prioridade na pré-inscrição.
              </span>
              {config.preRegistrationOpen && !config.preRegistrationHidden && (
                <button
                  type="button"
                  onClick={() => navigate('/inscricao?anonovo=1')}
                  className="px-3 py-1.5 min-h-[36px] bg-amber-400 text-zinc-950 font-semibold rounded-sm whitespace-nowrap shrink-0"
                >
                  Ir para Pré-Inscrição →
                </button>
              )}
            </div>
          </div>
        )}
        {loadError && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
            <div className="border border-red-900/60 bg-red-950/30 px-4 py-3 rounded-sm text-xs text-red-200 flex items-center justify-between gap-4">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void refreshData()}
                className="underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                Tentar novamente
              </button>
            </div>
          </div>
        )}
        {cleanPath !== '/admin' && (
          <AnnouncementBanner announcement={config.announcement} />
        )}
        <motion.div
          initial={false}
          animate={
            isBootLoading
              ? { opacity: 0.25, y: 12, scale: 0.992 }
              : { opacity: 1, y: 0, scale: 1 }
          }
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        >
          {!isBootLoading ? (
            <AnimatePresence mode="wait">{renderPage()}</AnimatePresence>
          ) : (
            <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 space-y-8" aria-hidden="true">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 h-56 rounded-sm bg-[#0b0b0e] border border-zinc-800/60" />
                <div className="lg:col-span-5 h-56 rounded-sm bg-[#0b0b0e] border border-zinc-800/60" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="h-24 rounded-sm bg-[#0b0b0e] border border-zinc-800/60" />
                <div className="h-24 rounded-sm bg-[#0b0b0e] border border-zinc-800/60" />
                <div className="h-24 rounded-sm bg-[#0b0b0e] border border-zinc-800/60" />
              </div>
            </div>
          )}
        </motion.div>
      </main>
      {cleanPath !== '/admin' && cleanPath !== '/' && cleanPath !== '/inscricao' && (
        <PartnerCornerWidget
          partners={config.partnerYoutubers}
          visible={config.showPartnersCorner !== false}
        />
      )}
      <Footer
        onSecretTrigger={() => {
          setEasterEggTab('claquete');
          setEasterEggOpen(true);
        }}
      />
      <MobileBottomNav />
      <JpEditsEasterEgg
        open={easterEggOpen}
        initialTab={easterEggTab}
        onClose={() => setEasterEggOpen(false)}
      />
      <AppLoadingScreen visible={isBootLoading} />
    </div>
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
