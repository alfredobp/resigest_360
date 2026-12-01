import {
  contactFormSchema,
  stripJpegMetadata,
  supportTicketSchema,
  validateSupportAttachment,
} from '../publicForms';

describe('contactFormSchema', () => {
  it('acepta un contacto válido y recorta espacios', () => {
    const r = contactFormSchema.safeParse({ name: '  Ana ', email: ' ana@empresa.com ' });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.name).toBe('Ana');
      expect(r.data.email).toBe('ana@empresa.com');
    }
  });

  it('rechaza nombre vacío, email inválido y mensajes demasiado largos', () => {
    expect(contactFormSchema.safeParse({ name: '', email: 'a@b.com' }).success).toBe(false);
    expect(contactFormSchema.safeParse({ name: 'A', email: 'no-es-email' }).success).toBe(false);
    expect(contactFormSchema.safeParse({ name: 'A', email: 'a@b.com', message: 'x'.repeat(3001) }).success).toBe(false);
  });

  it('rechaza cuerpos no objeto', () => {
    expect(contactFormSchema.safeParse(null).success).toBe(false);
  });

  it('el honeypot rellenado no pasa la validación estricta de longitud 0', () => {
    expect(contactFormSchema.safeParse({ name: 'A', email: 'a@b.com', website: 'http://spam' }).success).toBe(false);
    expect(contactFormSchema.safeParse({ name: 'A', email: 'a@b.com', website: '' }).success).toBe(true);
  });
});

describe('supportTicketSchema', () => {
  const base = { name: 'Ana', email: 'ana@empresa.com', subject: 'Fallo', message: 'Detalle' };

  it('acepta un ticket válido con prioridad permitida', () => {
    expect(supportTicketSchema.safeParse({ ...base, priority: 'urgente' }).success).toBe(true);
    expect(supportTicketSchema.safeParse(base).success).toBe(true);
  });

  it('rechaza prioridad desconocida y campos obligatorios vacíos', () => {
    expect(supportTicketSchema.safeParse({ ...base, priority: 'critica' }).success).toBe(false);
    expect(supportTicketSchema.safeParse({ ...base, subject: '' }).success).toBe(false);
    expect(supportTicketSchema.safeParse({ ...base, message: '' }).success).toBe(false);
  });

  it('acepta vínculo al servicio y contexto técnico sanitizado (TR-08)', () => {
    const ok = supportTicketSchema.safeParse({
      ...base,
      serviceType: 'deca',
      serviceId: '12',
      serviceReference: 'DECA-2026-00001',
      clientContext: { route: '/transporte', viewport: '390x844' },
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.serviceId).toBe(12);
    }
  });
});

describe('validateSupportAttachment & stripJpegMetadata (TR-08)', () => {
  it('valida firmas binarias de PNG, JPEG, WebP y PDF y rechaza ficheros falsos o grandes', () => {
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(
      validateSupportAttachment({ name: 'captura.png', type: 'image/png', size: pngBuf.length, buffer: pngBuf }).valid
    ).toBe(true);

    const pdfBuf = Buffer.from('%PDF-1.7 test', 'ascii');
    expect(
      validateSupportAttachment({ name: 'doc.pdf', type: 'application/pdf', size: pdfBuf.length, buffer: pdfBuf }).valid
    ).toBe(true);

    const webpBuf = Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'binary');
    expect(
      validateSupportAttachment({ name: 'foto.webp', type: 'image/webp', size: webpBuf.length, buffer: webpBuf }).valid
    ).toBe(true);

    expect(
      validateSupportAttachment({ name: 'vacio.png', type: 'image/png', size: 0, buffer: Buffer.alloc(0) }).valid
    ).toBe(false);
    expect(
      validateSupportAttachment({ name: 'big.png', type: 'image/png', size: 6 * 1024 * 1024, buffer: pngBuf }).valid
    ).toBe(false);
    expect(
      validateSupportAttachment({ name: 'bad.exe', type: 'application/octet-stream', size: 10, buffer: Buffer.from('MZ') }).valid
    ).toBe(false);
    expect(
      validateSupportAttachment({ name: 'fake.pdf', type: 'application/pdf', size: 10, buffer: Buffer.from('NOT_A_PDF') }).valid
    ).toBe(false);
  });

  it('elimina segmentos EXIF APP1 y COM de un JPEG conservando SOI, APP0 y SOS', () => {
    // SOI (FF D8) + APP0 (FF E0, len 4, payload 2B) + APP1 EXIF (FF E1, len 6, payload 4B) + COM (FF FE, len 4, payload 2B) + SOS (FF DA 01 02) + EOI (FF D9)
    const jpegWithExif = Buffer.from([
      0xff, 0xd8,
      0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46,
      0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66,
      0xff, 0xfe, 0x00, 0x04, 0x47, 0x50,
      0xff, 0xda, 0x01, 0x02, 0xff, 0xd9,
    ]);
    const cleaned = stripJpegMetadata(jpegWithExif);
    expect(cleaned.toString('ascii')).not.toContain('Exif');
    expect(cleaned.toString('ascii')).not.toContain('GP');
    expect(cleaned[0]).toBe(0xff);
    expect(cleaned[1]).toBe(0xd8);
    expect(cleaned.includes(Buffer.from([0xff, 0xe0]))).toBe(true);
    expect(cleaned.includes(Buffer.from([0xff, 0xda]))).toBe(true);

    // No-JPEG pasa intacto
    const nonJpeg = Buffer.from('hello');
    expect(stripJpegMetadata(nonJpeg)).toEqual(nonJpeg);
  });
});
