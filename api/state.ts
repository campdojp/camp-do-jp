import { handlePublicState, type ApiRequest, type ApiResponse } from '../src/server/apiHandlers.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  return handlePublicState(req, res);
}
