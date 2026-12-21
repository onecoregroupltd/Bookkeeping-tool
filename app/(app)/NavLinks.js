'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Icon from '../Icon';

const LINKS = [
  ['/invoices', 'Invoices', 'inbox'],
  ['/clients', 'Clients', 'building'],
  ['/settings', 'Settings', 'settings'],
];

export default function NavLinks() {
  const path = usePathname();
  return (
    <nav className="nav">
      {LINKS.map(([href, label, icon]) => (
        <Link key={href} href={href} className={path === href || path.startsWith(`${href}/`) ? 'active' : ''}>
          <Icon name={icon} />
          {label}
        </Link>
      ))}
    </nav>
  );
}
