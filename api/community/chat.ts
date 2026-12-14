import { handleCommunityChat, type ApiRequest, type ApiResponse } from '../../src/server/communityHandlers.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  return handleCommunityChat(req, res);
}