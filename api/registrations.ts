import { handleRegistrations, type ApiRequest, type ApiResponse } from '../src/server/apiHandlers.js';
import { handleRegistrationsManage } from '../src/server/registrationHandlers.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.searchParams.get('__handler') === 'manage') {
    return handleRegistrationsManage(req, res);
  }
  return handleRegistrations(req, res);
}
