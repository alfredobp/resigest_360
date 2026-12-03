'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, PlusCircle, Truck, FileText, UserCircle2 } from 'lucide-react';

const NAV_ITEMS = [
  { label: 'Inicio', href: '/transporte', icon: Home },
  { label: 'Recogida', href: '/residuos/nueva-recogida', icon: PlusCircle },
  { label: 'Servicios', href: '/residuos/deca', icon: Truck },
  { label: 'Documentos', href: '/residuos/documentos-identificacion', icon: FileText },
  { label: 'Mi cuenta', href: '/residuos/mi-empresa', icon: UserCircle2 },
] as const;

/**
 * Barra inferior táctil (>= 44px) propuesta para la navegación móvil del perfil Transportista
 * (TR-02, TR-09).
 */
export default function CarrierMobileNav() {
  const pathname = usePathname() || '';

  return (
    <nav
      aria-label="Navegación principal transportista"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 shadow-lg"
    >
      <div className="max-w-lg mx-auto grid grid-cols-5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`min-h-[56px] flex flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                active
                  ? 'text-brand-600 dark:text-brand-400'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-full">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
