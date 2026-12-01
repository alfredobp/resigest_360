import { NextResponse } from 'next/server';
import { randomInt } from 'crypto';
import { createClient } from '@/lib/supabase/server';
import { sendSupportTicketEmails, type EmailAttachment } from '@/services/emailService';
import {
  SUPPORT_ATTACHMENT_MAX_FILES,
  stripJpegMetadata,
  supportTicketSchema,
  validateSupportAttachment,
} from '@/lib/validations/publicForms';
import { rateLimit } from '@/lib/rateLimit';

async function verifyServiceOwnership(
  supabase: any,
  userId: string,
  serviceType?: 'deca' | 'di' | 'vehiculo' | 'otro',
  serviceId?: number
): Promise<{ allowed: boolean; resolvedReference?: string }> {
  if (!serviceType || !serviceId || serviceType === 'otro' || typeof supabase?.from !== 'function') {
    return { allowed: true };
  }

  if (serviceType === 'deca') {
    const { data } = await supabase
      .from('deca_documents')
      .select('id, numero_deca, user_id')
      .eq('id', serviceId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!data) return { allowed: false };
    return { allowed: true, resolvedReference: data.numero_deca };
  }

  if (serviceType === 'di') {
    const { data } = await supabase
      .from('identification_documents')
      .select('id, numero_documento, user_id')
      .eq('id', serviceId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!data) return { allowed: false };
    return { allowed: true, resolvedReference: data.numero_documento };
  }

  if (serviceType === 'vehiculo') {
    const { data } = await supabase
      .from('carrier_vehicles')
      .select('id, matricula, user_id')
      .eq('id', serviceId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!data) return { allowed: false };
    return { allowed: true, resolvedReference: data.matricula };
  }

  return { allowed: true };
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: 'No autorizado. Se requiere inicio de sesión.' },
        { status: 401 }
      );
    }

    if (!rateLimit(`ticket:${user.id}`, 5, 60_000)) {
      return NextResponse.json(
        { error: 'Demasiados tickets en poco tiempo. Inténtalo de nuevo en unos minutos.' },
        { status: 429 }
      );
    }

    const contentType = request.headers?.get?.('content-type') || '';
    let rawBody: Record<string, unknown> | null = null;
    const verifiedAttachments: EmailAttachment[] = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData().catch(() => null);
      if (!formData) {
        return NextResponse.json({ error: 'Formulario multipart inválido.' }, { status: 400 });
      }
      const getStr = (k: string) => {
        const val = formData.get(k);
        return typeof val === 'string' && val.trim() !== '' ? val : undefined;
      };
      const route = getStr('contextRoute');
      const viewport = getStr('contextViewport');
      rawBody = {
        name: getStr('name') || '',
        email: getStr('email') || '',
        company: getStr('company'),
        modulo: getStr('modulo'),
        priority: getStr('priority'),
        subject: getStr('subject') || '',
        message: getStr('message') || '',
        serviceType: getStr('serviceType'),
        serviceId: getStr('serviceId'),
        serviceReference: getStr('serviceReference'),
        ...(route || viewport ? { clientContext: { route, viewport } } : {}),
      };

      const rawFiles = formData.getAll('attachments').filter((item): item is File => {
        return typeof item === 'object' && item !== null && typeof (item as File).arrayBuffer === 'function';
      });

      if (rawFiles.length > SUPPORT_ATTACHMENT_MAX_FILES) {
        return NextResponse.json(
          { error: `Se permiten como máximo ${SUPPORT_ATTACHMENT_MAX_FILES} archivos adjuntos.` },
          { status: 400 }
        );
      }

      for (const file of rawFiles) {
        const rawBuffer = Buffer.from(await file.arrayBuffer());
        const check = validateSupportAttachment({
          name: file.name,
          type: file.type,
          size: rawBuffer.byteLength,
          buffer: rawBuffer,
        });
        if (!check.valid) {
          return NextResponse.json({ error: check.error }, { status: 400 });
        }
        const cleanedBuffer = file.type === 'image/jpeg' ? stripJpegMetadata(rawBuffer) : rawBuffer;
        verifiedAttachments.push({
          filename: check.safeFilename,
          content: cleanedBuffer,
          contentType: file.type,
        });
      }
    } else {
      rawBody = await request.json().catch(() => null);
    }

    const parsed = supportTicketSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Por favor, complete todos los campos obligatorios (nombre, correo, asunto y mensaje).' },
        { status: 400 }
      );
    }

    const {
      name,
      email,
      company,
      modulo,
      priority,
      subject,
      message,
      serviceType,
      serviceId,
      serviceReference,
      clientContext,
    } = parsed.data;

    // Verificar pertenencia del servicio al tenant del usuario (TR-08: nunca referenciar datos ajenos)
    const ownership = await verifyServiceOwnership(supabase, user.id, serviceType, serviceId);
    if (!ownership.allowed) {
      return NextResponse.json(
        { error: 'El servicio seleccionado no pertenece a tu empresa o no está disponible.' },
        { status: 403 }
      );
    }

    // Generar código de ticket único con prefijo de año
    const randomCode = randomInt(1000, 10000);
    const ticketId = `TICK-2026-${randomCode}`;

    const effectiveServiceRef = ownership.resolvedReference || serviceReference;

    // Envío del ticket tanto a soporte técnico como al cliente
    const emailResult = await sendSupportTicketEmails({
      ticketId,
      name,
      email,
      company: company || '',
      modulo: modulo || 'General',
      priority: priority || 'media',
      subject,
      message,
      ...(serviceType ? { serviceType } : {}),
      ...(effectiveServiceRef ? { serviceReference: effectiveServiceRef } : {}),
      ...(clientContext ? { clientContext } : {}),
      ...(verifiedAttachments.length > 0 ? { attachments: verifiedAttachments } : {}),
    });

    console.info(`[TICKET SOPORTE CREADO]: ${ticketId} por ${email}`, {
      teamSent: emailResult.teamResult.success,
      userSent: emailResult.userResult.success,
      attachments: verifiedAttachments.length,
    });

    return NextResponse.json({
      success: true,
      ticketId,
      attachmentsCount: verifiedAttachments.length,
      message: `Ticket ${ticketId} generado y enviado correctamente. Te hemos enviado un acuse de recibo a tu correo.`,
    });
  } catch (error) {
    console.error('Error al tramitar ticket de soporte:', error);
    return NextResponse.json(
      { error: 'Ocurrió un error al procesar el ticket de soporte.' },
      { status: 500 }
    );
  }
}
