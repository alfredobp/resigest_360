/**
 * @jest-environment node
 */
const mockGetUser = jest.fn();
const mockProfileMaybeSingle = jest.fn();
const mockListUsers = jest.fn();
const mockCreateUser = jest.fn();
const mockUpsertProfile = jest.fn();

jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: () => ({
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      maybeSingle: mockProfileMaybeSingle,
    }),
  })),
}));

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({
    auth: {
      admin: {
        listUsers: mockListUsers,
        createUser: mockCreateUser,
      },
    },
    from: () => ({
      upsert: mockUpsertProfile,
    }),
  })),
}));

import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/platform-admin/users/route';

describe('API /api/platform-admin/users', () => {
  const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
    mockUpsertProfile.mockResolvedValue({ error: null });
  });

  afterAll(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
    process.env.SUPABASE_SERVICE_ROLE_KEY = origKey;
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('returns 403 when user is not platform admin', async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'u-normal', email: 'normal@empresa.es' } },
    });
    mockProfileMaybeSingle.mockResolvedValue({ data: { role: 'user' } });

    const res = await GET();
    expect(res.status).toBe(403);
  });

  it('returns 503 when SUPABASE_SERVICE_ROLE_KEY is missing', async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'u-admin', email: 'alfredobape@gmail.com' } },
    });

    const res = await GET();
    expect(res.status).toBe(503);
  });

  it('returns lastSignInByUserId map for admin users', async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'u-admin', email: 'other@admin.es' } },
    });
    mockProfileMaybeSingle.mockResolvedValue({ data: { role: 'superadmin' } });
    mockListUsers.mockResolvedValue({
      data: {
        users: [
          { id: 'u1', last_sign_in_at: '2026-11-28T10:00:00Z', user_metadata: { is_trial_account: true, trial_expires_at: '2026-12-14T10:00:00Z' } },
          { id: 'u2', last_sign_in_at: null },
        ],
      },
      error: null,
    });

    const res = await GET();
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.lastSignInByUserId).toEqual({
      u1: '2026-11-28T10:00:00Z',
      u2: null,
    });
    expect(json.trialByUserId).toEqual({
      u1: { isTrial: true, expiresAt: '2026-12-14T10:00:00Z' },
    });
  });

  it('validates email and password on POST', async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'u-admin', email: 'alfredobape@gmail.com' } },
    });

    const badEmailReq = new NextRequest('https://localhost/api/platform-admin/users', {
      method: 'POST',
      body: JSON.stringify({ email: 'invalido', password: 'secret123' }),
    });
    expect((await POST(badEmailReq)).status).toBe(400);

    const shortPwdReq = new NextRequest('https://localhost/api/platform-admin/users', {
      method: 'POST',
      body: JSON.stringify({ email: 'nuevo@empresa.es', password: '123' }),
    });
    expect((await POST(shortPwdReq)).status).toBe(400);
  });

  it('creates confirmed user and upserts profile on POST', async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'u-admin', email: 'alfredobape@gmail.com' } },
    });
    mockCreateUser.mockResolvedValue({
      data: {
        user: {
          id: 'u-new',
          email: 'nuevo@empresa.es',
          created_at: '2026-11-29T16:00:00Z',
        },
      },
      error: null,
    });

    const req = new NextRequest('https://localhost/api/platform-admin/users', {
      method: 'POST',
      body: JSON.stringify({
        email: 'Nuevo@Empresa.es',
        password: 'Password123!',
        firstName: 'Ana',
        lastName: 'Pérez',
        isTrial: true,
        trialDays: 15,
      }),
    });
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.ok).toBe(true);
    expect(json.user.email).toBe('nuevo@empresa.es');
    expect(mockCreateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'nuevo@empresa.es',
        password: 'Password123!',
        email_confirm: true,
        user_metadata: expect.objectContaining({
          is_trial_account: true,
          trial_days: 15,
        }),
      })
    );
    expect(mockUpsertProfile).toHaveBeenCalled();
  });

  it('handles listUsers error on GET and createUser error on POST', async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'u-admin', email: 'alfredobape@gmail.com' } },
    });
    mockListUsers.mockResolvedValueOnce({ data: null, error: { message: 'Auth list error' } });
    const getRes = await GET();
    expect(getRes.status).toBe(500);

    mockCreateUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'User already exists' } });
    const postReq = new NextRequest('https://localhost/api/platform-admin/users', {
      method: 'POST',
      body: JSON.stringify({ email: 'dup@empresa.es', password: 'Password123!', isTrial: false }),
    });
    const postRes = await POST(postReq);
    expect(postRes.status).toBe(400);
  });
});
