import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

interface RouterContextValue {
  pathname: string;
  search: string;
  navigate: (to: string) => void;
}

const RouterContext = createContext<RouterContextValue>({
  pathname: '/',
  search: '',
  navigate: () => {},
});

function splitPathAndSearch(raw: string): { pathname: string; search: string } {
  const qIndex = raw.indexOf('?');
  const pathPart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const searchPart = qIndex >= 0 ? raw.slice(qIndex) : '';
  const cleanPath = pathPart.replace(/\/+$/, '') || '/';
  return { pathname: cleanPath, search: searchPart };
}

export function RouterProvider({ children }: { children: React.ReactNode }) {
  const [loc, setLoc] = useState<{ pathname: string; search: string }>(() =>
    splitPathAndSearch(`${window.location.pathname || '/'}${window.location.search || ''}`),
  );

  useEffect(() => {
    const onPopState = () => {
      setLoc(splitPathAndSearch(`${window.location.pathname || '/'}${window.location.search || ''}`));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string) => {
    const currentFull = `${window.location.pathname || '/'}${window.location.search || ''}`;
    if (to === currentFull) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    window.history.pushState({}, '', to);
    setLoc(splitPathAndSearch(to));
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  return (
    <RouterContext.Provider value={{ pathname: loc.pathname, search: loc.search, navigate }}>
      {children}
    </RouterContext.Provider>
  );
}

export function useRouter() {
  return useContext(RouterContext);
}
