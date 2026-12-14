import type { ApiRequest, ApiResponse } from '../src/server/apiHandlers.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const { handleHealth } = await import('../src/server/apiHandlers.js');
    return handleHealth(req, res);
  } catch (error) {
    console.error('CAMP JP health handler failed to load:', error);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({
      status: 'error',
      service: 'camp-jp',
      message: 'Falha ao inicializar o backend. Consulte os logs da função.',
    }));
  }
}
