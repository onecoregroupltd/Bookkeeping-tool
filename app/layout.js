import '@fontsource-variable/inter';
import './globals.css';

export const metadata = { title: 'Bookkeeping Inbox' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
