import 'dotenv/config';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../server/app.ts';

const app = createApiApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const parsedUrl = new URL(req.url || '/api/health', 'http://localhost');
  const rewrittenPath = parsedUrl.searchParams.get('__path');

  if (rewrittenPath) {
    parsedUrl.searchParams.delete('__path');
    const qs = parsedUrl.searchParams.toString();
    const normalizedPath = rewrittenPath.startsWith('/api')
      ? rewrittenPath
      : `/api${rewrittenPath.startsWith('/') ? '' : '/'}${rewrittenPath}`;
    req.url = qs ? `${normalizedPath}?${qs}` : normalizedPath;
  } else if (req.url && !req.url.startsWith('/api')) {
    req.url = `/api${req.url.startsWith('/') ? '' : '/'}${req.url}`;
  }

  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
