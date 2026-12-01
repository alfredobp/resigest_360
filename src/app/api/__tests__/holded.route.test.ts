/**
 * @jest-environment node
 */
import { GET, POST } from '../holded/route';

const mockGetUser = jest.fn();
const mockLimit = jest.fn();
const mockFrom = jest.fn();

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    from: (...args: any[]) => mockFrom(...args),
  }),
}));

const req = (url: string, init?: RequestInit) => new Request(url, init) as any;

describe('/api/holded', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    mockLimit.mockResolvedValue({ data: [{ holded_api_key: 'srv-key' }], error: null });
    mockFrom.mockImplementation(() => {
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        not: () => chain,
        order: () => chain,
        limit: mockLimit,
      };
      return chain;
    });
    global.fetch = jest.fn().mockResolvedValue({ status: 200, json: async () => ({ ok: true }) }) as any;
  });

  it('devuelve 401 sin sesión', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const res = await GET(req('http://x/api/holded?action=listContacts'));
    expect(res.status).toBe(401);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('devuelve 400 si la empresa no tiene clave', async () => {
    mockLimit.mockResolvedValue({ data: [], error: null });
    const res = await GET(req('http://x/api/holded?action=listContacts'));
    expect(res.status).toBe(400);
  });

  it('ignora el header x-holded-key y usa la clave del servidor', async () => {
    await GET(req('http://x/api/holded?action=listContacts', { headers: { 'x-holded-key': 'atacante' } }));
    const init = (global.fetch as jest.Mock).mock.calls[0][1];
    expect(init.headers.key).toBe('srv-key');
  });

  it('rechaza ids con caracteres de ruta', async () => {
    const res = await GET(req('http://x/api/holded?action=getContact&id=..%2F..%2Fx'));
    expect(res.status).toBe(400);
    const res2 = await POST(req('http://x/api/holded?action=updateContact&id=a/b', { method: 'POST', body: '{}' }));
    expect(res2.status).toBe(400);
  });

  it('acepta id válido y acción desconocida devuelve 400', async () => {
    expect((await GET(req('http://x/api/holded?action=getContact&id=abc-123'))).status).toBe(200);
    expect((await GET(req('http://x/api/holded?action=foo'))).status).toBe(400);
    expect((await POST(req('http://x/api/holded?action=foo', { method: 'POST', body: '{}' }))).status).toBe(400);
  });

  it('POST crea contacto, factura y recurrente; falla con JSON inválido', async () => {
    for (const a of ['createContact', 'createInvoice', 'createRecurringInvoice']) {
      const r = await POST(req(`http://x/api/holded?action=${a}`, { method: 'POST', body: '{"a":1}' }));
      expect(r.status).toBe(200);
    }
    const bad = await POST(req('http://x/api/holded?action=createContact', { method: 'POST', body: 'no-json' }));
    expect(bad.status).toBe(400);
  });

  it('POST updateContact con id válido', async () => {
    const r = await POST(req('http://x/api/holded?action=updateContact&id=c1', { method: 'POST', body: '{}' }));
    expect(r.status).toBe(200);
  });

  it('devuelve 502 sin filtrar el error upstream', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    (global.fetch as jest.Mock).mockRejectedValue(new Error('secreto interno'));
    const res = await GET(req('http://x/api/holded?action=listContacts'));
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain('secreto');
    const res2 = await POST(req('http://x/api/holded?action=createContact', { method: 'POST', body: '{}' }));
    expect(res2.status).toBe(502);
  });

  it('usa la API Key de la empresa activa si el usuario es propietario', async () => {
    mockLimit.mockResolvedValueOnce({
      data: [{ id: 42, user_id: 'u1', holded_api_key: 'active-company-key' }],
      error: null,
    });
    const res = await GET(req('http://x/api/holded?action=listContacts', {
      headers: { cookie: 'resigest_active_company_id=42' },
    }));
    expect(res.status).toBe(200);
    const init = (global.fetch as jest.Mock).mock.calls[0][1];
    expect(init.headers.key).toBe('active-company-key');
  });

  it('permite usar la API Key de empresa activa mediante company_memberships activa', async () => {
    mockLimit
      .mockResolvedValueOnce({
        data: [{ id: 55, user_id: 'other-owner', holded_api_key: 'client-key' }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [{ id: 99 }],
        error: null,
      });
    const res = await GET(req('http://x/api/holded?action=listContacts', {
      headers: { cookie: 'resigest_active_company_id=55' },
    }));
    expect(res.status).toBe(200);
    const init = (global.fetch as jest.Mock).mock.calls[0][1];
    expect(init.headers.key).toBe('client-key');
  });

  it('devuelve 403 si la cookie resigest_active_company_id apunta a empresa ajena sin membresía', async () => {
    mockLimit
      .mockResolvedValueOnce({
        data: [{ id: 99, user_id: 'victim-user', holded_api_key: 'victim-key' }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [],
        error: null,
      });
    const res = await GET(req('http://x/api/holded?action=listContacts', {
      headers: { cookie: 'resigest_active_company_id=99' },
    }));
    expect(res.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('devuelve 400 si la empresa activa autorizada no tiene Holded API Key', async () => {
    mockLimit.mockResolvedValueOnce({
      data: [{ id: 42, user_id: 'u1', holded_api_key: null }],
      error: null,
    });
    const res = await GET(req('http://x/api/holded?action=listContacts', {
      headers: { cookie: 'resigest_active_company_id=42' },
    }));
    expect(res.status).toBe(400);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('Fase 2B: soporta getInvoice, getCreditNote, getInvoicePdf, createCreditNote y payInvoice con validación de IDs', async () => {
    expect((await GET(req('http://x/api/holded?action=getInvoice&id=inv-1'))).status).toBe(200);
    expect((await GET(req('http://x/api/holded?action=getInvoice&id=../bad'))).status).toBe(400);

    expect((await GET(req('http://x/api/holded?action=getCreditNote&id=cn-1'))).status).toBe(200);
    expect((await GET(req('http://x/api/holded?action=getCreditNote'))).status).toBe(400);

    expect((await GET(req('http://x/api/holded?action=getInvoicePdf&id=inv-1&docType=invoice'))).status).toBe(200);
    expect((await GET(req('http://x/api/holded?action=getInvoicePdf&id=cn-1&docType=creditnote'))).status).toBe(200);
    expect((await GET(req('http://x/api/holded?action=getInvoicePdf&id=inv-1&docType=evil'))).status).toBe(400);

    expect(
      (await POST(req('http://x/api/holded?action=createCreditNote', { method: 'POST', body: '{"approveDoc":false}' }))).status
    ).toBe(200);
    expect(
      (await POST(req('http://x/api/holded?action=payInvoice&id=inv-1', { method: 'POST', body: '{"amount":50}' }))).status
    ).toBe(200);
    expect(
      (await POST(req('http://x/api/holded?action=payInvoice&id=a/b', { method: 'POST', body: '{"amount":50}' }))).status
    ).toBe(400);
  });
});
