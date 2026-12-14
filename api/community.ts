import { handleCommunity, type ApiRequest, type ApiResponse } from '../src/server/apiHandlers.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  return handleCommunity(req, res);
}
