import { z } from 'zod';

const text = (max: number) => z.string().trim().max(max);

/** Formulario comercial público (/api/contact). `website` es un honeypot: debe venir vacío. */
export const contactFormSchema = z.object({
  name: text(120).min(1),
  email: z.string().trim().max(254).email(),
  company: text(160).optional(),
  phone: text(40).optional(),
  role: text(80).optional(),
  volume: text(80).optional(),
  message: text(3000).optional(),
  website: z.string().max(0).optional(),
});

export type ContactFormInput = z.infer<typeof contactFormSchema>;

export const SUPPORT_ATTACHMENT_MAX_FILES = 3;
export const SUPPORT_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const SUPPORT_ATTACHMENT_ALLOWED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const supportClientContextSchema = z
  .object({
    route: text(160).optional(),
    viewport: text(40).optional(),
  })
  .optional();

/** Ticket de soporte (/api/support/ticket), solo usuarios autenticados. */
export const supportTicketSchema = z.object({
  name: text(120).min(1),
  email: z.string().trim().max(254).email(),
  company: text(160).optional(),
  modulo: text(80).optional(),
  priority: z.enum(['baja', 'media', 'alta', 'urgente']).optional(),
  subject: text(200).min(1),
  message: text(5000).min(1),
  serviceType: z.enum(['deca', 'di', 'vehiculo', 'otro']).optional(),
  serviceId: z.coerce.number().int().positive().optional(),
  serviceReference: text(80).optional(),
  clientContext: supportClientContextSchema,
});

export type SupportTicketInput = z.infer<typeof supportTicketSchema>;

/**
 * Valida tipo MIME, firma binaria (magic bytes) y tamaño de un adjunto de soporte (TR-08).
 */
export function validateSupportAttachment(file: {
  name: string;
  type: string;
  size: number;
  buffer: Buffer;
}): { valid: boolean; error?: string; safeFilename: string } {
  const safeFilename = (file.name || 'adjunto')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120) || 'adjunto';

  if (file.size <= 0) {
    return { valid: false, error: `El archivo "${safeFilename}" está vacío.`, safeFilename };
  }
  if (file.size > SUPPORT_ATTACHMENT_MAX_BYTES) {
    return {
      valid: false,
      error: `El archivo "${safeFilename}" supera el límite de 5 MB.`,
      safeFilename,
    };
  }
  if (!(SUPPORT_ATTACHMENT_ALLOWED_MIMES as readonly string[]).includes(file.type)) {
    return {
      valid: false,
      error: `Tipo de archivo no permitido (${file.type || 'desconocido'}). Solo JPG, PNG, WebP o PDF.`,
      safeFilename,
    };
  }

  const buf = file.buffer;
  const matchesSignature =
    (file.type === 'image/jpeg' && buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ||
    (file.type === 'image/png' &&
      buf.length >= 4 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47) ||
    (file.type === 'image/webp' &&
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP') ||
    (file.type === 'application/pdf' &&
      buf.length >= 4 &&
      buf.subarray(0, 4).toString('ascii') === '%PDF');

  if (!matchesSignature) {
    return {
      valid: false,
      error: `El contenido binario de "${safeFilename}" no coincide con el formato declarado.`,
      safeFilename,
    };
  }

  return { valid: true, safeFilename };
}

/**
 * Elimina segmentos EXIF/metadatos (APP1-APP15 y COM) de un JPEG antes de reenviarlo (TR-08).
 */
export function stripJpegMetadata(input: Buffer): Buffer {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) {
    return input;
  }
  const chunks: Buffer[] = [input.subarray(0, 2)]; // SOI
  let offset = 2;

  while (offset + 4 <= input.length) {
    if (input[offset] !== 0xff) {
      chunks.push(input.subarray(offset));
      break;
    }
    const marker = input[offset + 1];
    // SOS (0xDA) o EOI (0xD9): copiar resto íntegro de datos de imagen
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(input.subarray(offset));
      break;
    }
    const segLen = input.readUInt16BE(offset + 2);
    if (segLen < 2 || offset + 2 + segLen > input.length) {
      chunks.push(input.subarray(offset));
      break;
    }
    // Conservar APP0 (JFIF, 0xE0) y descartar APP1-APP15 (EXIF/IPTC/XMP) y COM (0xFE)
    const isSensitiveMeta = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isSensitiveMeta) {
      chunks.push(input.subarray(offset, offset + 2 + segLen));
    }
    offset += 2 + segLen;
  }

  return Buffer.concat(chunks);
}
