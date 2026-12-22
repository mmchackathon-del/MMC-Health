import type { NodeHttpRequest, NodeHttpResponse } from '../../server/httpUtils.ts';
import { handlePublicAiStatusRequest } from '../../server/aiHandlers.ts';

export default async function handler(req: NodeHttpRequest, res: NodeHttpResponse): Promise<void> {
  await handlePublicAiStatusRequest(req, res);
}
