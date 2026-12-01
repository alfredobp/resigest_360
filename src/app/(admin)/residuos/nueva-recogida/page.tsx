import React, { Suspense } from 'react';
import NewPickupWizard from '@/components/residuos/NewPickupWizard';

export const metadata = {
  title: 'Nueva Recogida',
};

export default function NuevaRecogidaPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-3xl mx-auto py-12 text-center text-sm text-slate-500">
          Cargando asistente de nueva recogida...
        </div>
      }
    >
      <NewPickupWizard />
    </Suspense>
  );
}
