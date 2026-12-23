import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const rawMessage =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : '';
    let readable = rawMessage || 'Ocorreu um erro inesperado na aplicação.';
    try {
      const parsed = JSON.parse(rawMessage);
      if (parsed && typeof parsed.error === 'string') {
        readable = `Erro de permissão ou consulta (${parsed.operationType || 'operação'}): ${parsed.error}`;
      }
    } catch {
      // keep original message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('CAMP JP ErrorBoundary:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#070708] text-zinc-100 flex items-center justify-center px-6">
          <div className="max-w-lg w-full border border-zinc-800 bg-[#0e0e11] p-8 rounded-md">
            <p className="text-xs font-mono-tabular text-red-500 mb-3">Falha de sistema</p>
            <h1 className="font-display text-2xl font-semibold text-white mb-3">
              Não foi possível carregar esta visualização
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed mb-6 break-words">
              {this.state.message}
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.location.href = '/';
                }}
                className="px-5 py-2.5 text-sm font-semibold bg-amber-400 text-zinc-950 rounded-xl hover:bg-amber-300 transition-colors"
              >
                Voltar ao início
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    window.localStorage.removeItem('campjp_public_boot_cache_v1');
                    window.sessionStorage.clear();
                  } catch {
                    // ignore storage errors
                  }
                  window.location.reload();
                }}
                className="px-4 py-2.5 text-sm font-medium border border-zinc-700 bg-zinc-900 text-zinc-200 rounded-xl hover:border-zinc-500 hover:text-white transition-colors"
              >
                Limpar cache e recarregar
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
