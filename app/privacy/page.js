import LegalPage, { COMPANY, Mail } from '../LegalPage';

export const metadata = { title: 'Privacy policy · Bookkeeping Inbox' };

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy">
      <p>
        Bookkeeping Inbox (the &ldquo;app&rdquo;) is run by {COMPANY} (&ldquo;we&rdquo;), in the United Kingdom. It collects supplier
        invoices from email, reads them and prepares them for QuickBooks Online. This page explains what data the app uses and why.
        Questions or requests: <Mail />.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Your account:</strong> email address, password (stored only in scrambled form by our login provider) and firm name.</li>
        <li>
          <strong>Email accounts you connect (Gmail or Outlook):</strong> read-only access. The app searches for emails with attachments in the dates
          you choose, or on a schedule if you turn that on. It saves PDF attachments with the sender, subject, date and message ID.
          It does not save the text of the email, and it cannot send, change or delete email.
        </li>
        <li>
          <strong>QuickBooks companies you connect:</strong> company name and ID, suppliers (names and email addresses), chart of accounts and VAT codes.
        </li>
        <li><strong>Invoice details:</strong> supplier, invoice number, dates, amounts, VAT and suggested category.</li>
        <li><strong>Access keys:</strong> the keys that let the app reach your email, QuickBooks and AI provider. These are encrypted.</li>
        <li><strong>Activity log:</strong> actions taken in the app, such as fetching invoices or creating a supplier, and who did them.</li>
      </ul>

      <h2>How we use it</h2>
      <p>
        Only to run the app: to collect and read invoices, spot duplicates, match suppliers, suggest categories, and create suppliers
        or other records in QuickBooks when you ask. We do not sell your data or use it for advertising.
      </p>

      <h2>AI reading</h2>
      <p>
        To read an invoice, the app sends the PDF, with the list of account categories and VAT codes, to the AI provider chosen in
        Settings (Anthropic, OpenAI or Google), using that firm&rsquo;s own AI key. The provider handles it under its own terms. We do not use your data to train AI models.
      </p>

      <h2>Who else handles the data</h2>
      <ul>
        <li><strong>Supabase:</strong> database, file storage and login. Data is stored in London, UK.</li>
        <li><strong>Vercel:</strong> runs the app.</li>
        <li><strong>The AI provider chosen in Settings:</strong> reads invoices.</li>
        <li><strong>Intuit, Google and Microsoft:</strong> when you connect QuickBooks, Gmail or Outlook.</li>
      </ul>
      <p>Some of these companies may process data outside the UK. We may also share data if the law requires it.</p>

      <h2>Google user data</h2>
      <p>
        The app&rsquo;s use and transfer of information received from Google APIs follows the{' '}
        <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>,
        including the Limited Use requirements.
      </p>

      <h2>Legal basis</h2>
      <p>
        For your account and the activity log, we use the data to provide the service you signed up for and for our legitimate interest in
        keeping it secure. For client documents, the bookkeeping firm using the app decides why they are used, and we handle them on its behalf.
      </p>

      <h2>How long we keep it, and deleting it</h2>
      <ul>
        <li>We keep data while your account is in use, unless you delete it or ask us to.</li>
        <li>Removing an email account deletes its access keys. Invoices already collected stay.</li>
        <li>
          Deleting a client deletes its connections, access keys and invoice records from the app. To have its stored PDF files, activity log
          entries or your whole account deleted, contact <Mail />.
        </li>
        <li>You can also remove the app&rsquo;s access at any time in your QuickBooks, Google or Microsoft account.</li>
      </ul>

      <h2>Security</h2>
      <p>
        Connections use HTTPS, access keys are encrypted, invoice files are private, and each firm can only see its own data.
        No system is completely secure, so please use a strong password.
      </p>

      <h2>Cookies</h2>
      <p>We only use cookies needed to log you in and connect your accounts. There are no advertising or tracking cookies.</p>

      <h2>Your rights</h2>
      <p>
        Under UK data protection law you can ask to see, correct, delete, restrict or move your data, or object to its use. Contact <Mail />.
        If the data belongs to a client of a bookkeeping firm, we may pass the request to that firm. You can also complain to the
        Information Commissioner&rsquo;s Office at <a href="https://ico.org.uk">ico.org.uk</a>.
      </p>

      <h2>Changes</h2>
      <p>If we change this policy, we will update this page and its date.</p>
    </LegalPage>
  );
}
