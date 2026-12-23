import Link from 'next/link';
import LegalPage, { COMPANY, Mail } from '../LegalPage';

export const metadata = { title: 'Licence agreement · Bookkeeping Inbox' };

export default function Terms() {
  return (
    <LegalPage title="End-user licence agreement">
      <p>
        This agreement is between you and {COMPANY} (&ldquo;we&rdquo;). It covers your use of Bookkeeping Inbox (the &ldquo;app&rdquo;).
        By using the app you accept it. If you use the app for a business, you confirm you are allowed to accept it for that business.
      </p>

      <h2>1. Your licence</h2>
      <p>
        We give you a non-exclusive, non-transferable right to use the app for your bookkeeping work while this agreement is in force.
        We own the app. You keep ownership of your data.
      </p>

      <h2>2. What you must not do</h2>
      <ul>
        <li>Resell, copy or reverse engineer the app, except where the law allows it.</li>
        <li>Use it for anything unlawful, or try to get into data that is not yours.</li>
        <li>Disrupt the app or get around its security.</li>
      </ul>

      <h2>3. Your responsibilities</h2>
      <ul>
        <li>Keep your login safe.</li>
        <li>Only connect email accounts and QuickBooks companies you have permission to use.</li>
        <li>Make sure you have the right to process your clients&rsquo; data in the app.</li>
      </ul>

      <h2>4. Check the results</h2>
      <p>
        The app uses AI to read invoices and suggest categories and VAT codes. <strong>It can make mistakes.</strong> You must check the results
        before relying on them. You remain responsible for your books, VAT returns and tax filings. The app does not give accounting, tax or legal advice.
      </p>

      <h2>5. Other services</h2>
      <p>
        The app works with services such as QuickBooks Online, Gmail, Outlook and AI providers. Their own terms apply, and we do not control them.
        You are responsible for any charges from accounts you connect, including your AI provider. The app is not made or endorsed by Intuit.
      </p>

      <h2>6. Privacy</h2>
      <p>Our <Link href="/privacy">privacy policy</Link> explains how the app handles data.</p>

      <h2>7. Availability</h2>
      <p>
        We aim to keep the app working, but it is provided &ldquo;as is&rdquo; and we do not promise that it will always be available or free of errors.
        We may change or stop it.
      </p>

      <h2>8. Our liability</h2>
      <p>
        Nothing in this agreement limits liability that cannot be limited by law, including for death or personal injury caused by negligence, or for fraud.
        Otherwise, as far as the law allows, we are not liable for lost profits, lost data, penalties or indirect losses, and our total liability
        is limited to the amount you paid us for the app in the 12 months before the claim, or £100 if that is more.
      </p>

      <h2>9. Ending this agreement</h2>
      <p>
        You can stop using the app at any time. We may suspend or end your access if you break this agreement or if we stop the app.
        To have your data deleted, contact <Mail />.
      </p>

      <h2>10. Changes and law</h2>
      <p>
        If we change this agreement, we will update this page and its date. The law of England and Wales applies, and its courts deal with any dispute.
        If you are a consumer, you keep any rights the law gives you.
      </p>

      <h2>Contact</h2>
      <p>{COMPANY}, <Mail /></p>
    </LegalPage>
  );
}
