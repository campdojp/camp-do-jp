import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChampionshipConfig } from '../types/championship';
import { AdminApiError, adminAction } from '../services/adminApiClient';

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'reconnecting';

interface UseAutoSaveOptions {
  enabled: boolean;
  draft: ChampionshipConfig;
  serverConfig: ChampionshipConfig;
  debounceMs?: number;
  onSaved: (savedConfig: ChampionshipConfig, hasNewerLocalEdits: boolean) => void;
  onConflict?: (serverConfig: ChampionshipConfig) => void;
}

const MAX_RETRIES = 3;

export function useAutoSave({
  enabled,
  draft,
  serverConfig,
  debounceMs = 5000,
  onSaved,
  onConflict,
}: UseAutoSaveOptions) {
  const [status, setStatus] = useState<AutoSaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);
  const inFlightRef = useRef(false);
  const queuedDraftRef = useRef<ChampionshipConfig | null>(null);
  const lastConfirmedConfigRef = useRef<ChampionshipConfig>(serverConfig);
  const lastConfirmedJsonRef = useRef<string>(JSON.stringify(serverConfig));
  const latestDraftRef = useRef<ChampionshipConfig>(draft);
  const latestDraftJsonRef = useRef<string>(JSON.stringify(draft));
  const versionRef = useRef<number>(serverConfig.version ?? 1);

  latestDraftRef.current = draft;
  latestDraftJsonRef.current = JSON.stringify(draft);

  useEffect(() => {
    versionRef.current = serverConfig.version ?? 1;
    // Only sync the baseline when there is no save in flight and no pending local edit
    if (!inFlightRef.current && latestDraftJsonRef.current === lastConfirmedJsonRef.current) {
      lastConfirmedConfigRef.current = serverConfig;
      lastConfirmedJsonRef.current = JSON.stringify(serverConfig);
    }
  }, [serverConfig]);

  const clearDebounce = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const executeSave = useCallback(
    async (target: ChampionshipConfig, forceOverwrite = false) => {
      if (!enabled) return;
      if (inFlightRef.current) {
        queuedDraftRef.current = target;
        return;
      }

      const targetJson = JSON.stringify(target);
      let configPayload: Partial<ChampionshipConfig> | ChampionshipConfig = target;
      if (!forceOverwrite) {
        const base = lastConfirmedConfigRef.current;
        const diff: Record<string, unknown> = {};
        const keys = new Set([
          ...Object.keys(base || {}),
          ...Object.keys(target || {}),
        ]) as Set<keyof ChampionshipConfig>;
        for (const k of keys) {
          if (k === 'id' || k === 'version' || k === 'updatedAt') continue;
          const prevVal = base?.[k];
          const nextVal = target?.[k];
          if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
            diff[k] = nextVal;
          }
        }
        if (Object.keys(diff).length === 0) {
          return;
        }
        configPayload = diff as Partial<ChampionshipConfig>;
      }

      inFlightRef.current = true;
      setStatus(retryCountRef.current > 0 ? 'reconnecting' : 'saving');
      setErrorMessage(null);

      try {
        const res = await adminAction<{ ok: boolean; config: ChampionshipConfig }>('save-config', {
          config: configPayload,
          expectedVersion: versionRef.current,
          forceOverwrite,
        });

        const confirmed = res.config;
        versionRef.current = confirmed.version ?? versionRef.current + 1;
        lastConfirmedConfigRef.current = confirmed;
        lastConfirmedJsonRef.current = JSON.stringify(confirmed);
        retryCountRef.current = 0;

        // If the user kept typing while this request was in flight, never overwrite their draft
        const hasNewerLocalEdits = latestDraftJsonRef.current !== targetJson;
        setStatus(hasNewerLocalEdits ? 'idle' : 'saved');
        setLastSavedAt(new Date().toISOString());
        setErrorMessage(null);
        onSaved(confirmed, hasNewerLocalEdits);
      } catch (err) {
        if (err instanceof AdminApiError && err.status === 409) {
          const serverCfg = err.details?.['serverConfig'] as ChampionshipConfig | undefined;
          retryCountRef.current = 0;
          setStatus('error');
          setErrorMessage(err.message);
          if (serverCfg && onConflict) {
            onConflict(serverCfg);
          }
          return;
        }

        const isNetworkOrTransient =
          !(err instanceof AdminApiError) || err.status >= 500 || err.status === 429;

        if (isNetworkOrTransient && retryCountRef.current < MAX_RETRIES) {
          retryCountRef.current += 1;
          setStatus('reconnecting');
          setErrorMessage(
            `Reconectando para salvar (tentativa ${retryCountRef.current}/${MAX_RETRIES})...`,
          );
          const delay = 1500 * retryCountRef.current;
          if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
          retryTimerRef.current = window.setTimeout(() => {
            void executeSave(queuedDraftRef.current || latestDraftRef.current, forceOverwrite);
          }, delay);
        } else {
          retryCountRef.current = 0;
          setStatus('error');
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Não foi possível confirmar a gravação no banco de dados.',
          );
        }
      } finally {
        inFlightRef.current = false;
        const pending = queuedDraftRef.current;
        if (pending) {
          queuedDraftRef.current = null;
          const pendingJson = JSON.stringify(pending);
          if (pendingJson !== lastConfirmedJsonRef.current) {
            // Re-debounce gently instead of hammering the server mid-typing
            clearDebounce();
            timerRef.current = window.setTimeout(
              () => {
                void executeSave(latestDraftRef.current, forceOverwrite);
              },
              forceOverwrite ? 120 : debounceMs,
            );
          }
        }
      }
    },
    [debounceMs, enabled, onConflict, onSaved],
  );

  useEffect(() => {
    if (!enabled) return;
    const serialized = latestDraftJsonRef.current;
    if (serialized === lastConfirmedJsonRef.current) return;

    clearDebounce();
    timerRef.current = window.setTimeout(() => {
      void executeSave(latestDraftRef.current);
    }, debounceMs);

    return clearDebounce;
  }, [debounceMs, draft, enabled, executeSave]);

  useEffect(() => {
    const onOnline = () => {
      if (status === 'error' || status === 'reconnecting') {
        retryCountRef.current = 0;
        void executeSave(latestDraftRef.current);
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [executeSave, status]);

  useEffect(() => {
    return () => {
      clearDebounce();
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    };
  }, []);

  const flushNow = useCallback(
    async (overrideConfig?: ChampionshipConfig, forceOverwrite = true) => {
      clearDebounce();
      if (retryTimerRef.current) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      retryCountRef.current = 0;
      await executeSave(overrideConfig || latestDraftRef.current, forceOverwrite);
    },
    [executeSave],
  );

  return {
    status,
    lastSavedAt,
    errorMessage,
    flushNow,
    hasUnsavedChanges: latestDraftJsonRef.current !== lastConfirmedJsonRef.current,
  };
}
