'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import { Menu, X, Sparkles, LogOut, LayoutDashboard } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { cn, isStaff } from '@/lib/utils';

const links = [
  { href: '/', label: 'الرئيسية' },
  { href: '/services', label: 'الخدمات' },
  { href: '/dentists', label: 'الأطباء' },
  { href: '/book', label: 'احجز موعداً' },
  { href: '/appointments', label: 'مواعيدي', auth: true },
  { href: '/profile', label: 'حسابي', auth: true },
];

export function Navbar() {
  const pathname = usePathname();
  const { user, isAuthenticated, logout, isLoading } = useAuth();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const showAuth = mounted && !isLoading;
  const visibleLinks = links.filter((l) => !l.auth || (showAuth && isAuthenticated));

  return (
    <motion.nav
      initial={false}
      animate={{ y: 0, opacity: 1 }}
      className="sticky top-0 z-50 glass-card border-b border-border-soft/50 mx-4 mt-4 rounded-2xl"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between h-16">
          <Link href="/" className="flex items-center gap-2 group">
            <div className="w-10 h-10 rounded-xl bg-medical-teal flex items-center justify-center glow-teal">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="font-bold text-trust-navy text-lg block leading-tight">عيادة ابتسامة</span>
              <span className="text-xs text-clinical-blue">Ibtisama Dental</span>
            </div>
          </Link>

          <div className="hidden lg:flex items-center gap-1">
            {visibleLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  'px-3 py-2 rounded-lg text-sm font-medium transition-colors',
                  pathname === link.href
                    ? 'bg-medical-teal/10 text-medical-teal'
                    : 'text-trust-navy/70 hover:text-medical-teal hover:bg-clinic-sky/50'
                )}
              >
                {link.label}
              </Link>
            ))}
            {showAuth && isAuthenticated && isStaff(user?.roles || []) && (
              <Link
                href="/admin"
                className="px-3 py-2 rounded-lg text-sm font-medium text-clinical-blue hover:bg-clinic-sky/50 flex items-center gap-1"
              >
                <LayoutDashboard className="w-4 h-4" />
                لوحة التحكم
              </Link>
            )}
          </div>

          <div className="hidden lg:flex items-center gap-3">
            {showAuth && (
              isAuthenticated ? (
                <div className="flex items-center gap-3">
                  <span className="text-sm text-trust-navy/70">{user?.fullName}</span>
                  <button
                    onClick={() => logout()}
                    className="flex items-center gap-1 text-sm text-red-600 hover:text-red-700 px-3 py-2 rounded-lg hover:bg-red-50"
                  >
                    <LogOut className="w-4 h-4" />
                    خروج
                  </button>
                </div>
              ) : (
                <Link
                  href="/login"
                  className="px-5 py-2.5 bg-medical-teal text-white rounded-xl text-sm font-semibold hover:bg-medical-teal/90 transition-colors glow-teal"
                >
                  تسجيل الدخول
                </Link>
              )
            )}
          </div>

          <button className="lg:hidden p-2" onClick={() => setOpen(!open)}>
            {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>

        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            className="lg:hidden pb-4 border-t border-border-soft/30"
          >
            {visibleLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="block px-4 py-3 text-sm font-medium text-trust-navy hover:bg-clinic-sky/50 rounded-lg"
              >
                {link.label}
              </Link>
            ))}
            {showAuth && (
              !isAuthenticated ? (
                <Link href="/login" onClick={() => setOpen(false)} className="block px-4 py-3 text-medical-teal font-semibold">
                  تسجيل الدخول
                </Link>
              ) : (
                <button onClick={() => { logout(); setOpen(false); }} className="block w-full text-start px-4 py-3 text-red-600">
                  تسجيل الخروج
                </button>
              )
            )}
          </motion.div>
        )}
      </div>
    </motion.nav>
  );
}
