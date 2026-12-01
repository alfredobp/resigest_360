/**
 * @jest-environment node
 */
import { POST } from '../support/ticket/route';
import { rateLimit } from '@/lib/rateLimit';
import { sendSupportTicketEmails } from '@/services/emailService';

const mockGetUser = jest.fn();
const mockFrom = jest.fn();

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  }),
}));

jest.mock('@/lib/rateLimit', () => ({
  rateLimit: jest.fn(() => true),
}));

jest.mock('@/services/emailService', () => ({
  sendSupportTicketEmails: jest.fn(),
}));

const mockResolveTenantContext = jest.fn();
jest.mock('@/services/tenantContextService', () => {
  const actual = jest.requireActual('@/services/tenantContextService');
  return {
    ...actual,
    resolveTenantContext: (...args: any[]) => mockResolveTenantContext(...args),
  };
});

const makeReq = (body: any) =>
  new Request('http://localhost/api/support/ticket', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('POST /api/support/ticket', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'info').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    (rateLimit as jest.Mock).mockReturnValue(true);
    (sendSupportTicketEmails as jest.Mock).mockResolvedValue({
      teamResult: { success: true },
      userResult: { success: true },
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('devuelve 401 si el usuario no está autenticado', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const res = await POST(makeReq({}));
    expect(res.status).toBe(401);
  });

  it('devuelve 429 si el usuario supera el rate limit de creación de tickets', async () => {
    (rateLimit as jest.Mock).mockReturnValue(false);
    const res = await POST(makeReq({}));
    expect(res.status).toBe(429);
  });

  it('devuelve 400 si faltan campos obligatorios en el ticket', async () => {
    const resBadJson = await POST(makeReq('bad-json'));
    expect(resBadJson.status).toBe(400);

    const resInvalid = await POST(makeReq({ name: 'Ana', email: 'ana@test.com' }));
    expect(resInvalid.status).toBe(400);
  });

  it('crea el ticket de soporte, envía emails y devuelve código TICK-2026-XXXX', async () => {
    const res = await POST(
      makeReq({
        name: 'Carlos Ruiz',
        email: 'carlos@empresa.es',
        company: 'Residuos Sur S.L.',
        modulo: 'SIRA',
        priority: 'alta',
        subject: 'Error en envío SOAP SIRA',
        message: 'El certificado devuelve código JA000018 al enviar el DI.',
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.ticketId).toMatch(/^TICK-2026-\d{4}$/);
    expect(sendSupportTicketEmails).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Carlos Ruiz',
        email: 'carlos@empresa.es',
        subject: 'Error en envío SOAP SIRA',
      })
    );
  });

  it('usa valores por defecto para company, modulo y priority y maneja errores 500', async () => {
    const resOk = await POST(
      makeReq({
        name: 'Carlos Ruiz',
        email: 'carlos@empresa.es',
        subject: 'Consulta general',
        message: 'Pregunta sobre memorias anuales de productor.',
      })
    );
    expect(resOk.status).toBe(200);

    (sendSupportTicketEmails as jest.Mock).mockRejectedValueOnce(new Error('SMTP error'));
    const resErr = await POST(
      makeReq({
        name: 'Carlos Ruiz',
        email: 'carlos@empresa.es',
        subject: 'Consulta general',
        message: 'Pregunta sobre memorias anuales de productor.',
      })
    );
    expect(resErr.status).toBe(500);
  });

  it('TR-08: acepta multipart/form-data con servicio propio y adjunto JPEG saneado, y bloquea servicio ajeno (403)', async () => {
    const maybeSingleMock = jest.fn().mockResolvedValue({
      data: { id: 77, numero_deca: 'DECA-2026-00077', user_id: 'user-1' },
    });
    mockFrom.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({ maybeSingle: maybeSingleMock }),
        }),
      }),
    });

    const jpegBytes = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66,
      0xff, 0xda, 0x01, 0x02, 0xff, 0xd9,
    ]);
    const fd = new FormData();
    fd.append('name', 'Miguel');
    fd.append('email', 'miguel@transporte.es');
    fd.append('subject', 'Foto incidencia muelle');
    fd.append('message', 'Adjunto evidencia del servicio.');
    fd.append('serviceType', 'deca');
    fd.append('serviceId', '77');
    fd.append('contextRoute', '/transporte');
    fd.append('contextViewport', '390x844');
    fd.append('attachments', new File([jpegBytes], 'muelle.jpg', { type: 'image/jpeg' }));

    const req = new Request('http://localhost/api/support/ticket', {
      method: 'POST',
      body: fd,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.attachmentsCount).toBe(1);
    expect(sendSupportTicketEmails).toHaveBeenCalledWith(
      expect.objectContaining({
        serviceType: 'deca',
        serviceReference: 'DECA-2026-00077',
        attachments: [
          expect.objectContaining({
            filename: 'muelle.jpg',
            contentType: 'image/jpeg',
          }),
        ],
      })
    );

    // Servicio de otra empresa -> 403
    maybeSingleMock.mockResolvedValueOnce({ data: null });
    const resForbidden = await POST(
      makeReq({
        name: 'Miguel',
        email: 'miguel@transporte.es',
        subject: 'Acceso ajeno',
        message: 'Intento referenciar servicio ajeno.',
        serviceType: 'di',
        serviceId: 999,
      })
    );
    expect(resForbidden.status).toBe(403);
  });

  it('TR-08: rechaza adjuntos no permitidos o más de 3 archivos con 400', async () => {
    const fdInvalid = new FormData();
    fdInvalid.append('name', 'Miguel');
    fdInvalid.append('email', 'miguel@transporte.es');
    fdInvalid.append('subject', 'Adjunto inválido');
    fdInvalid.append('message', 'Intento adjuntar ejecutable.');
    fdInvalid.append('attachments', new File([new Uint8Array([1, 2, 3])], 'virus.exe', { type: 'application/octet-stream' }));

    const resBad = await POST(new Request('http://localhost/api/support/ticket', { method: 'POST', body: fdInvalid }));
    expect(resBad.status).toBe(400);

    const fdTooMany = new FormData();
    fdTooMany.append('name', 'Miguel');
    fdTooMany.append('email', 'miguel@transporte.es');
    fdTooMany.append('subject', 'Demasiados');
    fdTooMany.append('message', 'Cuatro archivos.');
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    for (let i = 0; i < 4; i++) {
      fdTooMany.append('attachments', new File([pdfBytes], `f${i}.pdf`, { type: 'application/pdf' }));
    }
    const resTooMany = await POST(new Request('http://localhost/api/support/ticket', { method: 'POST', body: fdTooMany }));
    expect(resTooMany.status).toBe(400);
  });

  it('permite notificar incidencia sobre servicio de empresa activa delegada y devuelve 502 si Resend falla', async () => {
    const maybeSingleMock = jest
      .fn()
      .mockResolvedValueOnce({ data: null }) // no coincide por user_id
      .mockResolvedValueOnce({ data: { id: 26, numero_deca: 'DECA-2026-00026', company_id: 42 } }); // sí pertenece a empresa delegada 42

    mockFrom.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({ maybeSingle: maybeSingleMock }),
        }),
      }),
    });
    mockResolveTenantContext.mockResolvedValueOnce({ activeCompanyId: 42 });

    const reqDelegated = new Request('http://localhost/api/support/ticket', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        cookie: 'resigest_active_company_id=42',
      },
      body: JSON.stringify({
        name: 'Admin Delegado',
        email: 'admin@resigest.es',
        subject: 'Incidencia en DECA-2026-00026',
        message: 'Probando reporte en empresa delegada.',
        serviceType: 'deca',
        serviceId: 26,
      }),
    });
    const resDelegated = await POST(reqDelegated);
    expect(resDelegated.status).toBe(200);

    // Si falla la entrega real al equipo (Resend 403/500) -> devuelve 502 explícito
    (sendSupportTicketEmails as jest.Mock).mockResolvedValueOnce({
      teamResult: { success: false, error: 'Domain not verified in Resend' },
      userResult: { success: false, error: 'Domain not verified in Resend' },
    });
    const resMailErr = await POST(
      makeReq({
        name: 'Carlos',
        email: 'carlos@empresa.es',
        subject: 'Fallo correo',
        message: 'Debe devolver 502 si Resend rechaza el envío.',
      })
    );
    expect(resMailErr.status).toBe(502);
  });
});

