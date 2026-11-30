import { finishConnect } from '@/lib/mailConnect';
import { exchangeOutlookCode, graph } from '@/lib/outlook';

export function GET(request) {
  return finishConnect(request, {
    provider: 'outlook',
    cookie: 'ol_state',
    cookiePath: '/api/outlook',
    exchange: exchangeOutlookCode,
    getEmail: async (token) => {
      const me = await graph(token, '/me?$select=mail,userPrincipalName');
      return (me.mail || me.userPrincipalName || '').toLowerCase();
    },
  });
}
