import { startConnect } from '@/lib/mailConnect';
import { gmailAuthorizeUrl } from '@/lib/gmail';

export function GET(request) {
  return startConnect(request, {
    provider: 'gmail',
    cookie: 'gm_state',
    cookiePath: '/api/gmail',
    authorizeUrl: gmailAuthorizeUrl,
  });
}
