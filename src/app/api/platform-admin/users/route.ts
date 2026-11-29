import { NextRequest, NextResponse } from 'next/server';
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';

const ADMIN_EMAILS = [
  'alfredobape@gmail.com',
  process.env.NEXT_PUBLIC_ADMIN_EMAIL || '',
  process.env.NOTIFICATION_ADMIN_EMAIL || '',
]
  .filter(Boolean)
  .map((e) => e.toLowerCase().trim());

async function requirePlatformAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  }

  const email = (user.email || '').toLowerCase().trim();
  let isAdmin = ADMIN_EMAILS.includes(email);

  if (!isAdmin) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();
    isAdmin = profile?.role === 'admin' || profile?.role === 'superadmin';
  }

  if (!isAdmin) {
    return { error: NextResponse.json({ error: 'Acceso restringido a administradores' }, { status: 403 }) };
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return {
      error: NextResponse.json(
        { error: 'Falta configurar SUPABASE_SERVICE_ROLE_KEY en el servidor.' },
        { status: 503 }
      ),
    };
  }

  const supabaseAdmin = createSupabaseAdmin(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  return { supabaseAdmin };
}

/**
 * Devuelve un mapa { [userId]: last_sign_in_at } desde auth.users.
 */
export async function GET() {
  try {
    const auth = await requirePlatformAdmin();
    if (auth.error) return auth.error;

    const { data, error } = await auth.supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const lastSignInByUserId: Record<string, string | null> = {};
    const trialByUserId: Record<string, { isTrial: boolean; expiresAt: string | null }> = {};
    for (const u of data?.users || []) {
      lastSignInByUserId[u.id] = u.last_sign_in_at || null;
      const meta = (u.user_metadata || {}) as {
        is_trial_account?: boolean;
        trial_expires_at?: string | null;
      };
      if (meta.is_trial_account) {
        trialByUserId[u.id] = {
          isTrial: true,
          expiresAt: meta.trial_expires_at || null,
        };
      }
    }

    return NextResponse.json({ lastSignInByUserId, trialByUserId });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error interno del servidor';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * Crea un nuevo usuario en Supabase Auth con email y contraseña (confirmado).
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requirePlatformAdmin();
    if (auth.error) return auth.error;

    const body = (await request.json().catch(() => ({}))) as {
      email?: string;
      password?: string;
      firstName?: string;
      lastName?: string;
      role?: 'user' | 'admin';
      isTrial?: boolean;
      trialDays?: number;
    };

    const email = (body.email || '').trim().toLowerCase();
    const password = body.password || '';
    const firstName = (body.firstName || '').trim();
    const lastName = (body.lastName || '').trim();
    const role = body.role === 'admin' ? 'admin' : 'user';
    const isTrial = role === 'user' && Boolean(body.isTrial);
    const trialDays = Math.max(1, Math.min(365, Math.round(Number(body.trialDays) || 15)));
    const trialExpiresAt = isTrial
      ? new Date(Date.now() + trialDays * 86400000).toISOString()
      : null;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: 'Introduce un correo electrónico válido.' },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: 'La contraseña debe tener al menos 6 caracteres.' },
        { status: 400 }
      );
    }

    const { data: created, error: createError } =
      await auth.supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          first_name: firstName || undefined,
          last_name: lastName || undefined,
          ...(isTrial
            ? {
              is_trial_account: true,
              trial_days: trialDays,
              trial_expires_at: trialExpiresAt,
            }
            : {}),
        },
      });

    if (createError || !created?.user) {
      return NextResponse.json(
        { error: createError?.message || 'No se pudo crear el usuario.' },
        { status: 400 }
      );
    }

    await auth.supabaseAdmin.from('profiles').upsert(
      {
        id: created.user.id,
        email,
        first_name: firstName || null,
        last_name: lastName || null,
        role,
      },
      { onConflict: 'id' }
    );

    return NextResponse.json(
      {
        ok: true,
        user: {
          id: created.user.id,
          email: created.user.email,
          created_at: created.user.created_at,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error interno del servidor';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
