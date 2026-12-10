import {
  handlePublicYouTubeChannelPreview,
  type ApiRequest,
  type ApiResponse,
} from '../../src/server/apiHandlers.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return await handlePublicYouTubeChannelPreview(req, res);
}
