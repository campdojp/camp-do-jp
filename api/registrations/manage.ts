import { handleRegistrationsManage, type ApiRequest, type ApiResponse } from '../../src/server/registrationHandlers.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  return handleRegistrationsManage(req, res);
}