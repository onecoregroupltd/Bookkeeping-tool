import { startConnect } from '@/lib/mailConnect';
import { outlookAuthorizeUrl } from '@/lib/outlook';

export function GET(request) {
  return startConnect(request, {
    provider: 'outlook',
    cookie: 'ol_state',
    cookiePath: '/api/outlook',
    authorizeUrl: outlookAuthorizeUrl,
  });
}
