import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import { AppLoadingScreen, type BootPhase } from './components/AppLoadingScreen';
import type { UniqueSecretModalKind } from './components/EasterEggSecretModals';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import type { EasterEggTab } from './components/JpEditsEasterEgg';
import { LiveAnnouncementToast } from './components/LiveAnnouncementToast';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Navbar } from './components/Navbar';
import { PartnerCornerWidget } from './components/PartnerCornerWidget';
import { ScheduledCueCountdownBanner } from './components/ScheduledCueCountdownBanner';
import { SeasonalAtmosphere, triggerFireworksBurst } from './components/SeasonalAtmosphere';
import { SeasonalHolidayBanner } from './components/SeasonalHolidayBanner';
import { DEFAULT_CHAMPIONSHIP_CONFIG } from './config/constants';
import { RouterProvider, useRouter } from './context/RouterContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import {
  buildCacheBustedUrl,
  canAttemptAutoRecoverReload,
  clearBrowserCachesOnly,
  hardResetCacheAndReload,
} from './lib/cacheRecovery';
import { HomePage } from './pages/HomePage';
import { prewarmVoterSession } from './services/votingService';
import { subscribeLiveSync } from './utils/liveSyncBus';

function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): ReturnType<typeof lazy<T>> {
  return lazy(async () => {
    try {
      return await factory();
    } catch (firstErr) {
      await new Promise((resolve) => window.setTimeout(resolve, 350));
      try {
        return await factory();
      } catch (secondErr) {
        if (canAttemptAutoRecoverReload()) {
          const nextUrl = buildCacheBustedUrl();
          void Promise.race([
            clearBrowserCachesOnly(),
            new Promise<void>((resolve) => window.setTimeout(resolve, 300)),
          ]).finally(() => {
            window.location.replace(nextUrl);
          });
          return new Promise<{ default: T }>(() => {});
        }
        throw secondErr ?? firstErr;
      }
    }
  });
}

const AdminPage = lazyWithRetry(() =>
  import('./pages/AdminPage').then((mod) => ({ default: mod.AdminPage })),
);
const BracketPage = lazyWithRetry(() =>
  import('./pages/BracketPage').then((mod) => ({ default: mod.BracketPage })),
);
const GroupsPage = lazyWithRetry(() =>
  import('./pages/GroupsPage').then((mod) => ({ default: mod.GroupsPage })),
);
const GroupDetailPage = lazyWithRetry(() =>
  import('./pages/GroupDetailPage').then((mod) => ({ default: mod.GroupDetailPage })),
);
const ParticipantDetailPage = lazyWithRetry(() =>
  import('./pages/ParticipantDetailPage').then((mod) => ({ default: mod.ParticipantDetailPage })),
);
const RegistrationPage = lazyWithRetry(() =>
  import('./pages/RegistrationPage').then((mod) => ({ default: mod.RegistrationPage })),
);
const RegulationPage = lazyWithRetry(() =>
  import('./pages/RegulationPage').then((mod) => ({ default: mod.RegulationPage })),
);
const ResultsPage = lazyWithRetry(() =>
  import('./pages/ResultsPage').then((mod) => ({ default: mod.ResultsPage })),
);
const SettingsPage = lazyWithRetry(() =>
  import('./pages/SettingsPage').then((mod) => ({ default: mod.SettingsPage })),
);

const JpEditsEasterEgg = lazyWithRetry(() =>
  import('./components/JpEditsEasterEgg').then((mod) => ({ default: mod.JpEditsEasterEgg })),
);
const FrameRushSecretGame = lazyWithRetry(() =>
  import('./components/FrameRushSecretGame').then((mod) => ({ default: mod.FrameRushSecretGame })),
);
const EasterEggSecretModals = lazyWithRetry(() =>
  import('./components/EasterEggSecretModals').then((mod) => ({ default: mod.EasterEggSecretModals })),
);
const QuickCenterSheet = lazyWithRetry(() =>
  import('./components/QuickCenterSheet').then((mod) => ({ default: mod.QuickCenterSheet })),
);
const LiveBroadcastStageOverlay = lazyWithRetry(() =>
  import('./components/LiveBroadcastStageOverlay').then((mod) => ({ default: mod.LiveBroadcastStageOverlay })),
);
const ThemeSecretFeatures = lazyWithRetry(() =>
  import('./components/ThemeSecretFeatures').then((mod) => ({ default: mod.ThemeSecretFeatures })),
);

import { subscribeAuthSession } from './services/authService';
import {
  fetchChampionshipBundle,
  readCachedChampionshipBundle,
  type LoadedChampionshipBundle,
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
  const { setTheme, syncDynamicThemes, soundEnabled, activeToast, dismissToast } = useTheme();

  const [authSession, setAuthSession] = useState<AuthSessionState>({
    ready: false,
    user: null,
    isAdmin: false,
    isBootstrappedAdmin: false,
  });

  const [cachedBoot] = useState(() => readCachedChampionshipBundle());
  const [loadingData, setLoadingData] = useState(() => !cachedBoot);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(() => Boolean(cachedBoot));
  const [networkSyncedOnce, setNetworkSyncedOnce] = useState(false);
  const [bootAuthTimedOut, setBootAuthTimedOut] = useState(false);
  const [bootSlow, setBootSlow] = useState(false);
  const [bootDismissed, setBootDismissed] = useState(() => Boolean(cachedBoot));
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
  const [liveSyncedCue, setLiveSyncedCue] = useState<ChampionshipConfig['liveStageCue']>(
    () => cachedBoot?.config.liveStageCue,
  );

  useEffect(() => {
    syncDynamicThemes(config.customThemes, config.disabledThemeIds);
  }, [config.customThemes, config.disabledThemeIds, syncDynamicThemes]);

  useEffect(() => {
    const onOpenArcade = () => {
      setEasterEggTab('beatsync');
      setEasterEggOpen(true);
    };
    const onStageCueSync = (ev: Event) => {
      const detail = (ev as CustomEvent<ChampionshipConfig['liveStageCue']>).detail;
      if (detail) {
        setLiveSyncedCue(detail);
      }
    };
    window.addEventListener('campjp:open-arcade', onOpenArcade);
    window.addEventListener('campjp:stage-cue-sync', onStageCueSync);
    return () => {
      window.removeEventListener('campjp:open-arcade', onOpenArcade);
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
          setTheme('anonovo');
          window.setTimeout(() => triggerFireworksBurst(4), 180);
        } else if (buffer.endsWith('natal')) {
          buffer = '';
          setTheme('natal');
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
  const pendingRefreshRef = useRef<{ silent?: boolean; forcePublic?: boolean } | null>(null);
  const latestAuthRef = useRef(authSession);
  latestAuthRef.current = authSession;
  const latestBootAuthTimedOutRef = useRef(bootAuthTimedOut);
  latestBootAuthTimedOutRef.current = bootAuthTimedOut;
  const latestHasLoadedOnceRef = useRef(hasLoadedOnce);
  latestHasLoadedOnceRef.current = hasLoadedOnce;

  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  const applyBundleToState = useCallback((bundle: LoadedChampionshipBundle) => {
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
    setLoadError(null);
    setBootSlow(false);
    setNetworkSyncedOnce(true);
    setHasLoadedOnce(true);
  }, []);

  const refreshData = useCallback(
    async (options?: { silent?: boolean; forcePublic?: boolean }) => {
      const currentAuth = latestAuthRef.current;
      if (!options?.forcePublic && !currentAuth.ready && !latestBootAuthTimedOutRef.current) {
        return;
      }
      if (refreshInFlightRef.current) {
        const prev = pendingRefreshRef.current;
        pendingRefreshRef.current = prev
          ? {
              silent: Boolean(prev.silent && options?.silent),
              forcePublic: Boolean(prev.forcePublic && options?.forcePublic),
            }
          : { silent: options?.silent, forcePublic: options?.forcePublic };
        return;
      }
      refreshInFlightRef.current = true;
      const showSpinner = !options?.silent && !latestHasLoadedOnceRef.current;
      if (showSpinner) {
        setLoadingData(true);
      }
      if (!options?.silent) {
        setLoadError(null);
      }
      try {
        const bundle = await fetchChampionshipBundle(latestAuthRef.current.isAdmin);
        applyBundleToState(bundle);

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
        setLoadingData(false);
        const queued = pendingRefreshRef.current;
        if (queued) {
          pendingRefreshRef.current = null;
          void refreshData(queued);
        }
      }
    },
    [],
  );

  // Instant public boot fetch + non-blocking background voter session prewarm
  useEffect(() => {
    void refreshData({ forcePublic: true, silent: Boolean(cachedBoot) });
    if (cleanPath !== '/admin') {
      const prewarmTimer = window.setTimeout(() => prewarmVoterSession(), 280);
      return () => window.clearTimeout(prewarmTimer);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Only re-fetch when admin status turns active (avoid duplicate /api/state on public startup)
  useEffect(() => {
    if (!authSession.ready || !authSession.isAdmin) return;
    void refreshData({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authSession.ready, authSession.isAdmin]);

  // Listen to cross-tab & same-tab admin/kroma mutations so every open tab reflects changes immediately
  useEffect(() => {
    return subscribeLiveSync((event) => {
      if (event.type === 'state-changed') {
        void refreshData({ forcePublic: !latestAuthRef.current.isAdmin, silent: true });
      } else if (event.type === 'stage-cue') {
        setLiveSyncedCue(event.cue);
      }
    });
  }, [refreshData]);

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
      const delayMs = document.visibilityState === 'visible' ? 10000 : 30000;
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
    const authSafetyTimer = window.setTimeout(() => setBootAuthTimedOut(true), 1400);
    const slowTimer = window.setTimeout(() => setBootSlow(true), 4200);
    return () => {
      window.clearTimeout(authSafetyTimer);
      window.clearTimeout(slowTimer);
    };
  }, []);

  const bootDataReady = hasLoadedOnce && (Boolean(cachedBoot) || networkSyncedOnce);

  useEffect(() => {
    if (bootDismissed || !bootDataReady || (loadError && !hasLoadedOnce)) return;
    setBootDismissed(true);
  }, [bootDismissed, bootDataReady, loadError, hasLoadedOnce]);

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
          publishedResults={publishedResults}
          isPreviewDemo={isPreviewDemo}
          serverClockOffsetMs={serverClockOffsetMs}
          onRefreshData={() => refreshData({ silent: true })}
          onSecretTrigger={() => setUniqueSecretModal('chrono_vault')}
        />
      );
    }

    if (cleanPath === '/grupos') {
      return (
        <Suspense fallback={null}>
          <GroupsPage
            key="grupos"
            config={config}
            groups={groups}
            participants={participants}
            loading={loadingData}
            isPreviewDemo={isPreviewDemo}
          />
        </Suspense>
      );
    }

    if (cleanPath === '/chaveamento') {
      return (
        <Suspense fallback={null}>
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
        </Suspense>
      );
    }

    if (cleanPath === '/inscricao') {
      return (
        <Suspense fallback={null}>
          <RegistrationPage
            key="inscricao"
            config={config}
            groups={groups}
            participants={participants}
            onRefreshData={refreshData}
          />
        </Suspense>
      );
    }

    if (cleanPath.startsWith('/grupos/')) {
      const groupId = cleanPath.slice('/grupos/'.length).split('/')[0];
      return (
        <Suspense fallback={null}>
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
        </Suspense>
      );
    }

    if (cleanPath.startsWith('/participantes/')) {
      const participantId = cleanPath.slice('/participantes/'.length).split('/')[0];
      return (
        <Suspense fallback={null}>
          <ParticipantDetailPage
            key={`part-${participantId}`}
            participantId={participantId}
            config={config}
            groups={groups}
            matchups={matchups}
            participants={participants}
            publishedResults={publishedResults}
          />
        </Suspense>
      );
    }

    if (cleanPath === '/resultados') {
      return (
        <Suspense fallback={null}>
          <ResultsPage
            key="resultados"
            config={config}
            groups={groups}
            matchups={matchups}
            participants={participants}
            publishedResults={publishedResults}
            loading={loadingData}
          />
        </Suspense>
      );
    }

    if (cleanPath === '/regulamento') {
      return (
        <Suspense fallback={null}>
          <RegulationPage key="regulamento" config={config} />
        </Suspense>
      );
    }

    if (cleanPath === '/configuracoes') {
      return (
        <Suspense fallback={null}>
          <SettingsPage key="configuracoes" />
        </Suspense>
      );
    }

    if (cleanPath === '/admin') {
      return (
        <Suspense
          fallback={
            <div className="min-h-[60vh] flex items-center justify-center px-6 text-xs text-zinc-400">
              Abrindo painel administrativo…
            </div>
          }
        >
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
            onSyncBundle={applyBundleToState}
          />
        </Suspense>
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

  const bootPhase: BootPhase = bootDataReady
    ? 'ready'
    : authSession.ready || bootAuthTimedOut || cachedBoot
      ? 'syncing'
      : 'connecting';

  const bootProgress = bootDataReady
    ? 100
    : cachedBoot
      ? 84
      : authSession.ready || bootAuthTimedOut
        ? 64
        : 32;

  const isBootLoading = !bootDismissed;
  const bootColdError = !hasLoadedOnce ? loadError : null;

  return (
    <div className="min-h-screen flex flex-col studio-backdrop text-zinc-100">
      <AppLoadingScreen
        visible={isBootLoading}
        phase={bootPhase}
        progress={bootProgress}
        slow={bootSlow && !bootDataReady}
        error={bootColdError}
        canSkip={Boolean(bootSlow || bootColdError || cachedBoot)}
        onRetry={() => {
          setBootSlow(false);
          setLoadError(null);
          void refreshData({ forcePublic: true });
        }}
        onEnterNow={() => setBootDismissed(true)}
        onResetCache={() => {
          hardResetCacheAndReload({ clearBootCache: true });
        }}
      />

      {cleanPath !== '/admin' && <SeasonalAtmosphere />}

      {cleanPath !== '/admin' && (
        <Navbar onSecretTrigger={() => openEggModal('claquete')} />
      )}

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
        <SeasonalHolidayBanner
          config={config}
          nowMs={Date.now() + serverClockOffsetMs}
        />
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

      <main className={cleanPath === '/admin' ? 'flex-1 min-w-0' : 'flex-1 pb-28 md:pb-14'}>
        {renderPage()}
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

      {cleanPath !== '/admin' && (
        <Footer
          customFooterNote={config.customFooterNote}
          onSecretTrigger={() => setFrameRushOpen(true)}
          onOpenArcade={() => openEggModal('beatsync')}
        />
      )}

      {cleanPath !== '/admin' && <MobileBottomNav />}

      {easterEggOpen && (
        <Suspense fallback={null}>
          <JpEditsEasterEgg
            open={easterEggOpen}
            initialTab={easterEggTab}
            onClose={() => setEasterEggOpen(false)}
          />
        </Suspense>
      )}

      {frameRushOpen && (
        <Suspense fallback={null}>
          <FrameRushSecretGame
            open={frameRushOpen}
            onClose={() => setFrameRushOpen(false)}
          />
        </Suspense>
      )}

      {uniqueSecretModal && (
        <Suspense fallback={null}>
          <EasterEggSecretModals
            activeModal={uniqueSecretModal}
            config={config}
            onClose={() => setUniqueSecretModal(null)}
            onOpenArcade={() => openEggModal('beatsync')}
            onOpenFrameRush={() => setFrameRushOpen(true)}
          />
        </Suspense>
      )}

      {cleanPath !== '/admin' && (
        <Suspense fallback={null}>
          <QuickCenterSheet
            isAdmin={authSession.isAdmin}
            groups={groups}
            matchups={matchups}
            participants={participants}
          />
        </Suspense>
      )}

      {cleanPath !== '/admin' && <LiveAnnouncementToast />}

      {cleanPath !== '/admin' && (liveSyncedCue?.active || config.liveStageCue?.active) && (
        <Suspense fallback={null}>
          <LiveBroadcastStageOverlay cue={liveSyncedCue || config.liveStageCue} />
        </Suspense>
      )}

      <Suspense fallback={null}>
        <ThemeSecretFeatures
          config={config}
          groups={groups}
          matchups={matchups}
          participants={participants}
          isPreviewDemo={isPreviewDemo}
        />
      </Suspense>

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
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <ThemeProvider>
          <RouterProvider>
            <AppShell />
          </RouterProvider>
        </ThemeProvider>
      </ErrorBoundary>
    </MotionConfig>
  );
}
