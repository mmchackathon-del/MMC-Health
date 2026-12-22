import type { NodeHttpRequest, NodeHttpResponse } from '../../server/httpUtils.ts';
import { handleAdminIntegrationsStatusRequest } from '../../server/integrationsService.ts';

export default async function handler(req: NodeHttpRequest, res: NodeHttpResponse): Promise<void> {
  await handleAdminIntegrationsStatusRequest(req, res);
}
