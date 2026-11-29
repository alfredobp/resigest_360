"use client";

import { useSidebar } from "@/context/SidebarContext";
import { OnboardingProvider } from "@/context/OnboardingContext";
import ProfileSelectionModal from "@/components/onboarding/ProfileSelectionModal";
import { useTenant } from "@/context/TenantContext";
import { toast } from "@/context/ToastContext";
import { getModuleLabel } from "@/lib/profiles/moduleCatalog";
import { createClient } from "@/lib/supabase/client";
import type { AppModule } from "@/types/wasteManagement";
import AppHeader from "@/layout/AppHeader";
import AppSidebar from "@/layout/AppSidebar";
import Backdrop from "@/layout/Backdrop";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import React, { useEffect, Suspense } from "react";

function AdminGuard() {
  const { tenant, loading, canAccessRoute, isPlatformAdmin } = useTenant();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [trialInfo, setTrialInfo] = React.useState<{
    expiresAt: string;
    remainingDays: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    async function checkTrialMeta() {
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        const meta = (user?.user_metadata || {}) as {
          is_trial_account?: boolean;
          trial_expires_at?: string;
        };
        if (!active || !meta.is_trial_account || !meta.trial_expires_at) return;
        const expiresMs = new Date(meta.trial_expires_at).getTime();
        if (Number.isNaN(expiresMs)) return;
        const remainingDays = Math.ceil((expiresMs - Date.now()) / 86400000);
        setTrialInfo({ expiresAt: meta.trial_expires_at, remainingDays });
      } catch {
        // ignore
      }
    }
    checkTrialMeta();
    return () => {
      active = false;
    };
  }, [tenant?.userId]);

  // Mostrar aviso si el middleware redirigió por módulo denegado
  useEffect(() => {
    const denied = searchParams.get("denied");
    if (!denied) return;
    const label = denied === "restricted" ? "solicitado" : getModuleLabel(denied as AppModule);
    toast.warning(`Acceso restringido: el módulo "${label}" no está habilitado para tu perfil.`);
    router.replace(pathname);
  }, [searchParams, pathname, router]);

  // Defensa en profundidad en cliente (onboarding + módulos)
  useEffect(() => {
    if (loading || !tenant) return;

    if (!tenant.hasCompletedOnboarding && !isPlatformAdmin) {
      router.replace("/onboarding");
      return;
    }

    if (!canAccessRoute(pathname)) {
      toast.warning("Este módulo no forma parte de los servicios activos de tu empresa.");
      router.replace(tenant.homePath);
    }
  }, [loading, tenant, isPlatformAdmin, canAccessRoute, pathname, router]);

  if (!trialInfo) {
    return null;
  }

  const formattedExpiry = new Date(trialInfo.expiresAt).toLocaleDateString("es-ES");
  const isExpired = trialInfo.remainingDays <= 0;

  return (
    <div
      className={`border-b px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
        isExpired
          ? "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/60 text-red-900 dark:text-red-200"
          : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200"
      }`}
    >
      <div className="flex items-center gap-2 flex-wrap">
        <span
          className={`px-2 py-0.5 rounded-full font-bold uppercase tracking-wider text-[10px] ${
            isExpired
              ? "bg-red-200/80 dark:bg-red-900 text-red-950 dark:text-red-100"
              : "bg-amber-200/80 dark:bg-amber-900 text-amber-950 dark:text-amber-100"
          }`}
        >
          Cuenta de prueba
        </span>
        <span className="font-medium">
          {isExpired
            ? `Tu periodo de prueba finalizó el ${formattedExpiry}. Contacta con soporte para activar tu plan.`
            : `Te ${trialInfo.remainingDays === 1 ? "queda" : "quedan"} ${trialInfo.remainingDays} ${trialInfo.remainingDays === 1 ? "día" : "días"} de prueba (válida hasta el ${formattedExpiry}).`}
        </span>
      </div>
      <Link
        href="/soporte"
        className="font-semibold underline hover:opacity-80"
      >
        Contactar soporte →
      </Link>
    </div>
  );
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isExpanded, isHovered, isMobileOpen } = useSidebar();
  const { isAccountBlocked, blockedReason, isPlatformAdmin } = useTenant();
  const router = useRouter();

  const handleBlockedSignOut = async () => {
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/signin");
  };

  if (isAccountBlocked && !isPlatformAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#090d16] p-6">
        <div className="max-w-md w-full rounded-2xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-6 shadow-xl text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto font-bold text-xl">
            !
          </div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Acceso de empresa suspendido
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            El acceso de tu empresa a ResiGest 360 ha sido bloqueado temporalmente por el administrador de la plataforma.
          </p>
          {blockedReason && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50 p-3 text-xs text-red-800 dark:text-red-200">
              <strong>Motivo:</strong> {blockedReason}
            </div>
          )}
          <div className="pt-2 flex flex-col sm:flex-row gap-2 justify-center">
            <Link
              href="/soporte"
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Contactar soporte
            </Link>
            <button
              type="button"
              onClick={handleBlockedSignOut}
              className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Dynamic class for main content margin based on sidebar state (Precisión Industrial)
  const mainContentMargin = isMobileOpen
    ? "ml-0"
    : isExpanded || isHovered
    ? "lg:ml-[252px]"
    : "lg:ml-[76px]";

  return (
    <OnboardingProvider>
      <div className="min-h-screen xl:flex bg-slate-50 dark:bg-[#090d16]">
        {/* Sidebar and Backdrop */}
        <AppSidebar />
        <Backdrop />
        {/* Main Content Area */}
        <div
          className={`flex-1 min-w-0 transition-all duration-200 ease-in-out ${mainContentMargin}`}
        >
          <Suspense fallback={null}>
            <AdminGuard />
          </Suspense>
          {/* Header */}
          <AppHeader />
          {/* Page Content */}
          <div className="p-4 mx-auto max-w-[1520px] md:p-6">{children}</div>
        </div>
      </div>
      <ProfileSelectionModal />
    </OnboardingProvider>
  );
}
