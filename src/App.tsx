import { AnimatePresence } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import { AppLoadingScreen } from './components/AppLoadingScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { JpEditsEasterEgg } from './components/JpEditsEasterEgg';
import { Navbar } from './components/Navbar';
import { PartnerCornerWidget } from './components/PartnerCornerWidget';
import { DEFAULT_CHAMPIONSHIP_CONFIG } from './config/constants';
import { RouterProvider, useRouter } from './context/RouterContext';
import { testConnection } from './lib/firebase';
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
  const [config, setConfig] = useState<ChampionshipConfig>(DEFAULT_CHAMPIONSHIP_CONFIG);
  const [groups, setGroups] = useState<Group[]>([]);
  const [matchups, setMatchups] = useState<Matchup[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [publishedResults, setPublishedResults] = useState<PublishedResult[]>([]);

  // @JPEdits00 Easter Egg: Secret Clapperboard (5x logo, footer 00:24:00, or typing jp00/jpedits)
  const [easterEggOpen, setEasterEggOpen] = useState(false);

  useEffect(() => {
    let buffer = '';
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.key.length === 1) {
        buffer = (buffer + e.key.toLowerCase()).slice(-8);
        if (buffer.endsWith('jp00') || buffer.endsWith('jpedits')) {
          setEasterEggOpen(true);
          buffer = '';
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    void testConnection();
    return subscribeAuthSession((session) => {
      setAuthSession(session);
    });
  }, []);

  const refreshData = useCallback(async () => {
    if (!authSession.ready) return;
    setLoadingData(true);
    setLoadError(null);
    try {
      const bundle = await fetchChampionshipBundle(authSession.isAdmin);
      setIsPreviewDemo(bundle.isPreviewDemo);
      setMatchupsPersisted(bundle.matchupsPersisted);
      setConfig(bundle.config);
      setGroups(bundle.groups);
      setMatchups(bundle.matchups);
      setParticipants(bundle.participants);
      setPublishedResults(bundle.publishedResults);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Erro ao carregar os dados do campeonato.',
      );
    } finally {
      setLoadingData(false);
      setHasLoadedOnce(true);
    }
  }, [authSession.ready, authSession.isAdmin]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  const renderPage = () => {
    if (cleanPath === '/') {
      return (
        <HomePage
          key="home"
          config={config}
          groups={groups}
          matchups={matchups}
          participants={participants}
          isPreviewDemo={isPreviewDemo}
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
          matchups={matchups}
          participants={participants}
          publishedResults={publishedResults}
          isPreviewDemo={isPreviewDemo}
          matchupsPersisted={matchupsPersisted}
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

  return (
    <div
      className="min-h-screen flex flex-col bg-[#050506] studio-backdrop text-zinc-100"
      aria-busy={isBootLoading}
    >
      <Navbar onSecretTrigger={() => setEasterEggOpen(true)} />
      <main className="flex-1">
        {loadError && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
            <div className="border border-red-900/60 bg-red-950/30 px-4 py-3 rounded-sm text-xs text-red-200 flex items-center justify-between gap-4">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void refreshData()}
                className="underline underline-offset-4 whitespace-nowrap"
              >
                Tentar novamente
              </button>
            </div>
          </div>
        )}
        {cleanPath !== '/admin' && (
          <AnnouncementBanner announcement={config.announcement} />
        )}
        <AnimatePresence mode="wait">{renderPage()}</AnimatePresence>
      </main>
      <Footer onSecretTrigger={() => setEasterEggOpen(true)} />
      <PartnerCornerWidget
        partners={config.partnerYoutubers}
        visible={cleanPath !== '/admin' && config.showPartnersCorner !== false}
      />
      <JpEditsEasterEgg open={easterEggOpen} onClose={() => setEasterEggOpen(false)} />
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
