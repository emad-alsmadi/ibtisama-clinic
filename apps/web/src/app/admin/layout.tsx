'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AuthGuard } from '@/components/auth/AuthGuard';
import { cn } from '@/lib/utils';
import { LayoutDashboard, Stethoscope, Users, Calendar, UserCircle, ArrowRight } from 'lucide-react';

const adminLinks = [
  { href: '/admin', label: 'لوحة التحكم', icon: LayoutDashboard },
  { href: '/admin/appointments', label: 'المواعيد', icon: Calendar },
  { href: '/admin/services', label: 'الخدمات', icon: Stethoscope },
  { href: '/admin/dentists', label: 'الأطباء', icon: Users },
  { href: '/admin/patients', label: 'المرضى', icon: UserCircle },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <AuthGuard roles={['admin', 'receptionist']}>
      <div className="flex flex-col lg:flex-row gap-6">
        <aside className="lg:w-56 shrink-0">
          <div className="glass-card p-4 sticky top-24">
            <h2 className="font-bold text-trust-navy mb-4 px-2">لوحة العيادة</h2>
            <nav className="space-y-1">
              {adminLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={cn(
                    'flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors',
                    pathname === link.href ? 'bg-medical-teal text-white' : 'text-trust-navy/70 hover:bg-clinic-sky/50'
                  )}
                >
                  <link.icon className="w-4 h-4" />
                  {link.label}
                </Link>
              ))}
            </nav>
            <Link href="/" className="flex items-center gap-1 text-xs text-clinical-blue mt-4 px-3 hover:underline">
              <ArrowRight className="w-3 h-3" /> العودة للموقع
            </Link>
          </div>
        </aside>
        <div className="flex-1 min-w-0">{children}</div>
      </div>
    </AuthGuard>
  );
}
