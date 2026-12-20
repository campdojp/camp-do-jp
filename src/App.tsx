import { AnimatePresence, motion } from 'motion/react';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import { AppLoadingScreen } from './components/AppLoadingScreen';
import {
  EasterEggSecretModals,
  type UniqueSecretModalKind,
} from './components/EasterEggSecretModals';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { FrameRushSecretGame } from './components/FrameRushSecretGame';
import { JpEditsEasterEgg, type EasterEggTab } from './components/JpEditsEasterEgg';
import { LiveAnnouncementToast } from './components/LiveAnnouncementToast';
import { LiveBroadcastStageOverlay } from './components/LiveBroadcastStageOverlay';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Navbar } from './components/Navbar';
import { PartnerCornerWidget } from './components/PartnerCornerWidget';
import { ScheduledCueCountdownBanner } from './components/ScheduledCueCountdownBanner';
import { ThemeSecretFeatures } from './components/ThemeSecretFeatures';
import { VoteReminderModal } from './components/VoteReminderModal';
import { DEFAULT_CHAMPIONSHIP_CONFIG } from './config/constants';
import { RouterProvider, useRouter } from './context/RouterContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { AdminPage } from './pages/AdminPage';
import { HomePage } from './pages/HomePage';
import type { ComponentType } from 'react';

function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    const reloadKey = 'campjp_chunk_reload_once';
    try {
      const mod = await factory();
      try {
        window.sessionStorage.removeItem(reloadKey);
      } catch {
        // Ignore storage errors
      }
      return mod;
    } catch (err) {
      try {
        const alreadyReloaded = window.sessionStorage.getItem(reloadKey) === '1';
        if (!alreadyReloaded) {
          window.sessionStorage.setItem(reloadKey, '1');
          window.location.reload();
        }
      } catch {
        // Ignore storage errors
      }
      throw err;
    }
  });
}

const BracketPage = lazyWithRetry(() =>
  import('./pages/BracketPage').then((m) => ({ default: m.BracketPage })),
);
const GroupDetailPage = lazyWithRetry(() =>
  import('./pages/GroupDetailPage').then((m) => ({ default: m.GroupDetailPage })),
);
const GroupsPage = lazyWithRetry(() =>
  import('./pages/GroupsPage').then((m) => ({ default: m.GroupsPage })),
);
const ParticipantDetailPage = lazyWithRetry(() =>
  import('./pages/ParticipantDetailPage').then((m) => ({ default: m.ParticipantDetailPage })),
);
const RegistrationPage = lazyWithRetry(() =>
  import('./pages/RegistrationPage').then((m) => ({ default: m.RegistrationPage })),
);
const RegulationPage = lazyWithRetry(() =>
  import('./pages/RegulationPage').then((m) => ({ default: m.RegulationPage })),
);
const ResultsPage = lazyWithRetry(() =>
  import('./pages/ResultsPage').then((m) => ({ default: m.ResultsPage })),
);
const SettingsPage = lazyWithRetry(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
import { subscribeAuthSession } from './services/authService';
import {
  fetchChampionshipBundle,
  readCachedChampionshipBundle,
} from './services/championshipService';
import {
  getBrowserNotificationSupport,
  readLocalReminderPrefs,
  showLocalVoteReminderNotification,
  writeLocalReminderPrefs,
  type ReminderPhaseKey,
} from './services/reminderService';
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
  const { setTheme, soundEnabled, activeToast, dismissToast } = useTheme();

  const [authSession, setAuthSession] = useState<AuthSessionState>({
    ready: false,
    user: null,
    isAdmin: false,
    isBootstrappedAdmin: false,
  });

  const [cachedBoot] = useState(() => readCachedChampionshipBundle());
  const [loadingData, setLoadingData] = useState(() => !cachedBoot);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(() => Boolean(cachedBoot));
  const [bootAuthTimedOut, setBootAuthTimedOut] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isPreviewDemo, setIsPreviewDemo] = useState(() => Boolean(cachedBoot?.isPreviewDemo));
  const [matchupsPersisted, setMatchupsPersisted] = useState(() =>
    Boolean(cachedBoot?.matchupsPersisted),
  );
  const [dbConfigured, setDbConfigured] = useState(() => cachedBoot?.dbConfigured !== false);
  const [config, setConfig] = useState<ChampionshipConfig>(
    () => cachedBoot?.config || DEFAULT_CHAMPIONSHIP_CONFIG,
  );
  const [groups, setGroups] = useState<Group[]>(() => cachedBoot?.groups || []);
  const [matchups, setMatchups] = useState<Matchup[]>(() => cachedBoot?.matchups || []);
  const [participants, setParticipants] = useState<Participant[]>(
    () => cachedBoot?.participants || [],
  );
  const [publishedResults, setPublishedResults] = useState<PublishedResult[]>(
    () => cachedBoot?.publishedResults || [],
  );
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState<number>(() =>
    cachedBoot && cachedBoot.serverTimeMs > 0 ? cachedBoot.serverTimeMs - Date.now() : 0,
  );

  // Separated Easter Egg & Unlocked Arcade states (every trigger goes somewhere distinct!)
  const [easterEggOpen, setEasterEggOpen] = useState(false);
  const [easterEggTab, setEasterEggTab] = useState<EasterEggTab>('beatsync');
  const [frameRushOpen, setFrameRushOpen] = useState(false);
  const [uniqueSecretModal, setUniqueSecretModal] = useState<UniqueSecretModalKind>(null);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [liveSyncedCue, setLiveSyncedCue] = useState<ChampionshipConfig['liveStageCue']>(
    () => cachedBoot?.config.liveStageCue,
  );

  useEffect(() => {
    const onOpenArcade = () => {
      setEasterEggTab('beatsync');
      setEasterEggOpen(true);
    };
    const onOpenReminder = () => {
      setReminderOpen(true);
    };
    const onStageCueSync = (ev: Event) => {
      const detail = (ev as CustomEvent<ChampionshipConfig['liveStageCue']>).detail;
      if (detail) {
        setLiveSyncedCue(detail);
      }
    };
    window.addEventListener('campjp:open-arcade', onOpenArcade);
    window.addEventListener('campjp:open-reminder', onOpenReminder);
    window.addEventListener('campjp:stage-cue-sync', onStageCueSync);
    return () => {
      window.removeEventListener('campjp:open-arcade', onOpenArcade);
      window.removeEventListener('campjp:open-reminder', onOpenReminder);
      window.removeEventListener('campjp:stage-cue-sync', onStageCueSync);
    };
  }, []);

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
          setUniqueSecretModal('konami_soundboard');
        }
      } else {
        konamiIdx = keyNormalized === konamiSequence[0] ? 1 : 0;
      }

      if (e.key.length === 1) {
        buffer = (buffer + e.key.toLowerCase()).slice(-12);
        if (buffer.endsWith('jp00') || buffer.endsWith('jpedits')) {
          setUniqueSecretModal('vhs_notes');
          buffer = '';
        } else if (buffer.endsWith('2026') || buffer.endsWith('anonovo')) {
          buffer = '';
          document.documentElement.classList.add('newyear-gold-theme');
        } else if (buffer.endsWith('ouro')) {
          buffer = '';
          setTheme('dourado');
        } else if (buffer.endsWith('cinema') || buffer.endsWith('pb')) {
          buffer = '';
          setTheme('pb');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setTheme, soundEnabled]);

  useEffect(() => {
    return subscribeAuthSession((session) => {
      setAuthSession(session);
    });
  }, []);

  const attemptedAvatarKeysRef = useRef<Set<string>>(new Set());
  const refreshInFlightRef = useRef(false);
  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  const refreshData = useCallback(
    async (options?: { silent?: boolean; forcePublic?: boolean }) => {
      if (!options?.forcePublic && !authSession.ready && !bootAuthTimedOut) return;
      if (options?.silent && refreshInFlightRef.current) return;
      refreshInFlightRef.current = true;
      if (!options?.silent && !hasLoadedOnce) {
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
        setLiveSyncedCue(bundle.config.liveStageCue);
        setGroups(bundle.groups);
        setMatchups(bundle.matchups);
        setParticipants(bundle.participants);
        setPublishedResults(bundle.publishedResults);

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
    [authSession.ready, authSession.isAdmin, bootAuthTimedOut, hasLoadedOnce],
  );

  // Instant public boot fetch so countdown updates without waiting for Firebase Auth
  useEffect(() => {
    void refreshData({ forcePublic: true, silent: Boolean(cachedBoot) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void refreshData({ silent: hasLoadedOnce });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authSession.ready, authSession.isAdmin, bootAuthTimedOut]);

  // Local browser notification watcher when user opted in to mobile alerts
  useEffect(() => {
    if (cleanPath === '/admin' || matchups.length === 0) return;
    const support = getBrowserNotificationSupport();
    if (!support.supported || support.permission !== 'granted') return;

    const prefs = readLocalReminderPrefs();
    const phaseSet = new Set<ReminderPhaseKey>(prefs.phases);
    const notified = new Set<string>(prefs.browserNotifiedIds);
    const nowMs = Date.now() + serverClockOffsetMs;

    const openTargets = matchups.filter((m) => {
      if (!phaseSet.has(m.stage as ReminderPhaseKey)) return false;
      if (!m.participantAId || !m.participantBId) return false;
      if (notified.has(m.id)) return false;
      const opensMs = m.votingOpensAt ? Date.parse(m.votingOpensAt) : 0;
      const closesMs = m.votingClosesAt ? Date.parse(m.votingClosesAt) : 0;
      if (m.votingStatus === 'closed') return false;
      if (closesMs > 0 && nowMs >= closesMs) return false;
      return m.votingStatus === 'open' || (m.votingStatus === 'scheduled' && opensMs > 0 && nowMs >= opensMs);
    });

    if (openTargets.length === 0) return;
    const first = openTargets[0];
    const nextNotified = [...prefs.browserNotifiedIds, ...openTargets.map((m) => m.id)];
    writeLocalReminderPrefs({
      ...prefs,
      browserNotifiedIds: nextNotified,
    });
    const isFinal = first.stage === 'final';
    void showLocalVoteReminderNotification({
      title: isFinal ? 'A Grande Final do CAMP JP abriu!' : 'Votação aberta no CAMP JP!',
      body: `${first.label || 'Novo confronto'} já está liberado para você assistir e votar.`,
      url: `/chaveamento?stage=${encodeURIComponent(first.stage)}`,
      tag: `campjp-open-${first.stage}`,
    });
  }, [cleanPath, matchups, serverClockOffsetMs]);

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

  useEffect(() => {
    const authSafetyTimer = window.setTimeout(() => setBootAuthTimedOut(true), 4500);
    const safetyTimer = window.setTimeout(() => setHasLoadedOnce(true), 6000);
    return () => {
      window.clearTimeout(authSafetyTimer);
      window.clearTimeout(safetyTimer);
    };
  }, []);

  const lazyFallback = (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-20 text-center text-xs text-zinc-400">
      Carregando seção do CAMP JP...
    </div>
  );

  const openEggModal = (tab: EasterEggTab = 'claquete') => {
    setEasterEggTab(tab);
    setEasterEggOpen(true);
  };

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
          onSecretTrigger={() => setUniqueSecretModal('chrono_vault')}
        />
      );
    }

    if (cleanPath === '/grupos') {
      return (
        <div key="grupos">
          <Suspense fallback={lazyFallback}>
            <GroupsPage
              config={config}
              groups={groups}
              participants={participants}
              loading={loadingData}
              isPreviewDemo={isPreviewDemo}
            />
          </Suspense>
        </div>
      );
    }

    if (cleanPath === '/chaveamento') {
      return (
        <div key="chaveamento">
          <Suspense fallback={lazyFallback}>
            <BracketPage
              config={config}
              groups={groups}
              matchups={matchups}
              participants={participants}
              publishedResults={publishedResults}
              isPreviewDemo={isPreviewDemo}
              matchupsPersisted={matchupsPersisted}
              onRefreshData={() => refreshData({ silent: true })}
            />
          </Suspense>
        </div>
      );
    }

    if (cleanPath === '/inscricao') {
      return (
        <div key="inscricao">
          <Suspense fallback={lazyFallback}>
            <RegistrationPage
              config={config}
              groups={groups}
              participants={participants}
              onRefreshData={refreshData}
            />
          </Suspense>
        </div>
      );
    }

    if (cleanPath.startsWith('/grupos/')) {
      const groupId = cleanPath.slice('/grupos/'.length).split('/')[0];
      return (
        <div key={`grupo-${groupId}`}>
          <Suspense fallback={lazyFallback}>
            <GroupDetailPage
              groupId={groupId}
              config={config}
              groups={groups}
              participants={participants}
              publishedResults={publishedResults}
              isPreviewDemo={isPreviewDemo}
              onRefreshData={() => refreshData({ silent: true })}
            />
          </Suspense>
        </div>
      );
    }

    if (cleanPath.startsWith('/participantes/')) {
      const participantId = cleanPath.slice('/participantes/'.length).split('/')[0];
      return (
        <div key={`part-${participantId}`}>
          <Suspense fallback={lazyFallback}>
            <ParticipantDetailPage
              participantId={participantId}
              config={config}
              groups={groups}
              participants={participants}
            />
          </Suspense>
        </div>
      );
    }

    if (cleanPath === '/resultados') {
      return (
        <div key="resultados">
          <Suspense fallback={lazyFallback}>
            <ResultsPage
              config={config}
              groups={groups}
              matchups={matchups}
              publishedResults={publishedResults}
              loading={loadingData}
            />
          </Suspense>
        </div>
      );
    }

    if (cleanPath === '/regulamento') {
      return (
        <div key="regulamento">
          <Suspense fallback={lazyFallback}>
            <RegulationPage config={config} />
          </Suspense>
        </div>
      );
    }

    if (cleanPath === '/configuracoes') {
      return (
        <div key="configuracoes">
          <Suspense fallback={lazyFallback}>
            <SettingsPage />
          </Suspense>
        </div>
      );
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

  const isBootLoading = (!authSession.ready && !bootAuthTimedOut) || !hasLoadedOnce;

  return (
    <div className="min-h-screen flex flex-col studio-backdrop text-zinc-100">
      <AppLoadingScreen visible={isBootLoading} />

      <Navbar onSecretTrigger={() => openEggModal('claquete')} />

      {cleanPath !== '/admin' && config.maintenanceMode && (
        <div
          role="status"
          className="border-b border-amber-400/50 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-200 text-center font-medium"
        >
          {config.maintenanceMessage?.trim() ||
            'CAMP JP em atualização programada — voltamos ao vivo em instantes.'}
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="border-b border-red-900/60 bg-red-950/35 px-4 py-2.5 text-xs text-red-100"
        >
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void refreshData()}
              className="px-3 py-1 bg-red-500/20 hover:bg-red-500/35 border border-red-500/50 rounded-sm font-medium text-red-100 transition-colors"
            >
              Tentar novamente
            </button>
          </div>
        </div>
      )}

      {cleanPath !== '/admin' && (
        <AnnouncementBanner announcement={config.announcement} />
      )}

      {cleanPath !== '/admin' && (
        <ScheduledCueCountdownBanner
          cues={config.scheduledStageCues}
          nowMs={Date.now() + serverClockOffsetMs}
          onAutoLaunchCue={(cue) => {
            setLiveSyncedCue((prev) => (prev?.active && prev.triggeredAtMs >= cue.triggeredAtMs ? prev : cue));
          }}
        />
      )}

      <main className="flex-1 pb-28 md:pb-14">
        <AnimatePresence mode="wait">{renderPage()}</AnimatePresence>
      </main>

      {cleanPath !== '/admin' &&
        cleanPath !== '/' &&
        !cleanPath.startsWith('/grupos/') &&
        !cleanPath.startsWith('/chaveamento') && (
          <PartnerCornerWidget
            partners={config.partnerYoutubers}
            visible={config.showPartnersCorner !== false}
          />
        )}

      <Footer
        customFooterNote={config.customFooterNote}
        onSecretTrigger={() => setFrameRushOpen(true)}
        onOpenArcade={() => openEggModal('beatsync')}
      />

      <MobileBottomNav />

      <JpEditsEasterEgg
        open={easterEggOpen}
        initialTab={easterEggTab}
        onClose={() => setEasterEggOpen(false)}
      />

      <FrameRushSecretGame
        open={frameRushOpen}
        onClose={() => setFrameRushOpen(false)}
      />

      <EasterEggSecretModals
        activeModal={uniqueSecretModal}
        config={config}
        onClose={() => setUniqueSecretModal(null)}
        onOpenArcade={() => openEggModal('beatsync')}
        onOpenFrameRush={() => setFrameRushOpen(true)}
      />

      <VoteReminderModal
        open={reminderOpen}
        onClose={() => setReminderOpen(false)}
      />

      {cleanPath !== '/admin' && <LiveAnnouncementToast />}

      {cleanPath !== '/admin' && (
        <LiveBroadcastStageOverlay cue={liveSyncedCue || config.liveStageCue} />
      )}

      <ThemeSecretFeatures
        config={config}
        groups={groups}
        matchups={matchups}
        participants={participants}
        isPreviewDemo={isPreviewDemo}
      />

      <AnimatePresence>
        {activeToast && (
          <motion.button
            type="button"
            onClick={dismissToast}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed bottom-20 md:bottom-6 right-4 z-50 border border-amber-400/55 bg-[#12110b] px-4 py-3 rounded-sm shadow-2xl text-xs text-amber-100 max-w-xs text-left"
          >
            {activeToast}
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <RouterProvider>
          <AppShell />
        </RouterProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
