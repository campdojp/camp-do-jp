import { handleCommunityModeration, type ApiRequest, type ApiResponse } from '../../src/server/communityHandlers.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  return handleCommunityModeration(req, res);
}