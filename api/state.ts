import { handlePublicState, type ApiRequest, type ApiResponse } from '../src/server/apiHandlers.js';
import { handleChampionshipState } from '../src/server/championshipHandlers.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.searchParams.get('__handler') === 'championship') {
    return handleChampionshipState(req, res);
  }
  return handlePublicState(req, res);
}
