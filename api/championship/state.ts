import { handleChampionshipState, type ApiRequest, type ApiResponse } from '../../src/server/championshipHandlers.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  return handleChampionshipState(req, res);
}