import { handleCommunity, type ApiRequest, type ApiResponse } from '../src/server/apiHandlers.js';
import { handleCommunityChat, handleCommunityModeration } from '../src/server/communityHandlers.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  const url = new URL(req.url || '/', 'http://localhost');
  const route = url.searchParams.get('__handler');
  if (route === 'chat') return handleCommunityChat(req, res);
  if (route === 'moderation') return handleCommunityModeration(req, res);
  return handleCommunity(req, res);
}
