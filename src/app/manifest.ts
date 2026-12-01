import type { MetadataRoute } from 'next';

/**
 * Manifiesto Web App (PWA) global para /transporte y la plataforma ResiGest 360 (P25).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ResiGest 360 — Gestión y Transporte de Residuos',
    short_name: 'ResiGest 360',
    description:
      'Plataforma integral de trazabilidad de residuos, control DeCA, flota y portal móvil para transportistas.',
    start_url: '/transporte',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f8fafc',
    theme_color: '#0f172a',
    lang: 'es',
    icons: [
      {
        src: '/images/logo/pwa-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/images/logo/pwa-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
