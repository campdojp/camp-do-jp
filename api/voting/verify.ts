import { handleVotingVerify, type ApiRequest, type ApiResponse } from '../../src/server/apiHandlers.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return await handleVotingVerify(req, res);
}
