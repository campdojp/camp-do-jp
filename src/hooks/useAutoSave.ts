import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChampionshipConfig } from '../types/championship';
import { AdminApiError, adminAction } from '../services/adminApiClient';

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'reconnecting';

interface UseAutoSaveOptions {
  enabled: boolean;
  draft: ChampionshipConfig;
  serverConfig: ChampionshipConfig;
  debounceMs?: number;
  onSaved: (savedConfig: ChampionshipConfig) => void;
  onConflict?: (serverConfig: ChampionshipConfig) => void;
}

const MAX_RETRIES = 3;

export function useAutoSave({
  enabled,
  draft,
  serverConfig,
  debounceMs = 650,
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
  const versionRef = useRef<number>(serverConfig.version ?? 1);

  useEffect(() => {
    versionRef.current = serverConfig.version ?? 1;
    lastConfirmedConfigRef.current = serverConfig;
    lastConfirmedJsonRef.current = JSON.stringify(serverConfig);
  }, [serverConfig]);

  const executeSave = useCallback(
    async (target: ChampionshipConfig, forceOverwrite = false) => {
      if (!enabled) return;
      if (inFlightRef.current) {
        queuedDraftRef.current = target;
        return;
      }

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
        setStatus('saved');
        setLastSavedAt(new Date().toISOString());
        setErrorMessage(null);
        onSaved(confirmed);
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
          setErrorMessage(`Reconectando para salvar (tentativa ${retryCountRef.current}/${MAX_RETRIES})...`);
          const delay = 1000 * retryCountRef.current;
          if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
          retryTimerRef.current = window.setTimeout(() => {
            void executeSave(queuedDraftRef.current || target, forceOverwrite);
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
          if (JSON.stringify(pending) !== lastConfirmedJsonRef.current) {
            void executeSave(pending, forceOverwrite);
          }
        }
      }
    },
    [enabled, onConflict, onSaved],
  );

  useEffect(() => {
    if (!enabled) return;
    const serialized = JSON.stringify(draft);
    if (serialized === lastConfirmedJsonRef.current) return;

    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      void executeSave(draft);
    }, debounceMs);

    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [debounceMs, draft, enabled, executeSave]);

  useEffect(() => {
    const onOnline = () => {
      if (status === 'error' || status === 'reconnecting') {
        retryCountRef.current = 0;
        void executeSave(draft);
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [draft, executeSave, status]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    };
  }, []);

  const flushNow = useCallback(
    async (overrideConfig?: ChampionshipConfig, forceOverwrite = true) => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (retryTimerRef.current) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      retryCountRef.current = 0;
      await executeSave(overrideConfig || draft, forceOverwrite);
    },
    [draft, executeSave],
  );

  return {
    status,
    lastSavedAt,
    errorMessage,
    flushNow,
    hasUnsavedChanges: JSON.stringify(draft) !== lastConfirmedJsonRef.current,
  };
}
