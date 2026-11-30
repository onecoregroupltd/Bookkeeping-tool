import { finishConnect } from '@/lib/mailConnect';
import { exchangeGmailCode, gmailUserEmail } from '@/lib/gmail';

export function GET(request) {
  return finishConnect(request, {
    provider: 'gmail',
    cookie: 'gm_state',
    cookiePath: '/api/gmail',
    exchange: exchangeGmailCode,
    getEmail: gmailUserEmail,
  });
}
