// ==============================================================================
// RESIGEST 360 - GENERADOR PDF DE FACTURAS Y RECTIFICATIVAS DE TRANSPORTE (FASE 2B)
// RD 1619/2012 (contenido obligatorio + recapitulativas + rectificativas serie R),
// Ley 15/2009 art. 41 (vencimientos), Art. 30 CCom (conservación 6 años).
// Sello visible BORRADOR / MODO PRUEBA para no confundir pruebas con emisión fiscal.
// ==============================================================================

import jsPDF from 'jspdf';
import type { CarrierInvoice } from '@/types/carrierBilling';
import { roundCurrency } from '@/lib/validations/carrierBilling';
import { PDF_COLORS, PDF_LAYOUT } from './pdfTheme';
import {
  applyDeterministicMetadata,
  drawDocumentHeader,
  drawMetadataStrip,
  drawPageFooters,
  drawSectionHeader,
  drawTwoColumnCards,
  ensurePageSpace,
  fitText,
  formatSafeDate,
  setDraw,
  setFill,
  setText,
} from './pdfComponents';

function formatMoney(amount: number): string {
  const safe = roundCurrency(Number(amount) || 0);
  return `${safe.toFixed(2).replace('.', ',')} EUR`;
}

export function buildCarrierInvoiceFilename(invoice: CarrierInvoice): string {
  const safeNum = (invoice.invoice_number || 'BORRADOR').replace(/[^A-Za-z0-9_-]/g, '_');
  const prefix = invoice.invoice_type === 'rectificativa' ? 'Rectificativa' : 'Factura';
  const suffix = invoice.is_test_mode || invoice.invoice_status === 'borrador' ? '_PRUEBA' : '';
  return `${prefix}_${safeNum}${suffix}.pdf`;
}

export function generateCarrierInvoicePDF(invoice: CarrierInvoice): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const createdIso =
    invoice.created_at ||
    (invoice.issue_date ? `${invoice.issue_date}T08:00:00Z` : '2026-01-01T08:00:00Z');
  const updatedIso = invoice.updated_at || createdIso;

  const isRectificative = invoice.invoice_type === 'rectificativa';
  const isDraftOrTest = Boolean(invoice.is_test_mode) || invoice.invoice_status === 'borrador';

  applyDeterministicMetadata(doc, {
    title: `${isRectificative ? 'Factura Rectificativa' : 'Factura de Transporte'} ${invoice.invoice_number}`,
    subject: 'Facturación de servicios de transporte de residuos · RD 1619/2012',
    author: invoice.issuer_name || 'ResiGest 360',
    creator: 'ResiGest 360 — Módulo Facturación Transporte',
    createdIso,
    updatedIso,
    fileIdSeed: `carrier-invoice-${invoice.id}-${invoice.invoice_number}`,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = PDF_LAYOUT.marginX;
  const contentW = pageWidth - marginX * 2;

  const title = isRectificative
    ? 'FACTURA RECTIFICATIVA DE TRANSPORTE (SERIE R)'
    : invoice.invoice_type === 'recapitulativa_mensual'
      ? `FACTURA RECAPITULATIVA MENSUAL (${invoice.period_month || ''})`
      : 'FACTURA DE SERVICIOS DE TRANSPORTE';

  const subtitle = isDraftOrTest
    ? 'DOCUMENTO DE PRUEBA / BORRADOR NO FISCAL — SIN ENVÍO AEAT NI VALIDEZ TRIBUTARIA'
    : 'RD 1619/2012 · Ley 15/2009 art. 41 · Conservación mercantil 6 años (Art. 30 CCom)';

  let yPos = drawDocumentHeader(doc, {
    title,
    subtitle,
    refLabel: isRectificative ? 'Nº RECTIFICATIVA' : 'Nº FACTURA',
    refValue: invoice.invoice_number || 'BORRADOR',
    versionText: invoice.is_test_mode ? 'MODO PRUEBA' : `SERIE ${invoice.series || 'F'}`,
    statusText: (invoice.invoice_status || 'borrador').toUpperCase(),
    statusTone: isDraftOrTest ? 'warning' : 'success',
  });

  // Banner explícito de modo prueba o rectificación
  if (isDraftOrTest) {
    setFill(doc, [254, 243, 199]);
    setDraw(doc, [217, 119, 6]);
    doc.roundedRect(marginX, yPos, contentW, 9, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    setText(doc, [146, 64, 14]);
    doc.text(
      'AVISO: BORRADOR / MODO PRUEBA — Este documento no ha sido remitido a la AEAT/SIF ni genera cargo real.',
      marginX + 3,
      yPos + 5.7
    );
    yPos += 12;
  }

  if (isRectificative) {
    setFill(doc, [254, 226, 226]);
    setDraw(doc, [220, 38, 38]);
    doc.roundedRect(marginX, yPos, contentW, 11, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    setText(doc, [153, 27, 27]);
    doc.text(
      `Rectifica a factura original: ${invoice.rectifies_invoice_number || 'N/A'}`,
      marginX + 3,
      yPos + 4.5
    );
    doc.setFont('helvetica', 'normal');
    doc.text(
      fitText(doc, `Motivo: ${invoice.rectification_reason || 'No especificado'}`, contentW - 6),
      marginX + 3,
      yPos + 8.8
    );
    yPos += 14;
  }

  // Tira de metadatos (estados de factura y cobro estrictamente separados)
  yPos = drawMetadataStrip(
    doc,
    [
      { label: 'Fecha Emisión', value: formatSafeDate(invoice.issue_date) },
      { label: 'Fecha Vencimiento', value: formatSafeDate(invoice.due_date), highlight: true },
      { label: 'Estado Factura', value: (invoice.invoice_status || 'borrador').toUpperCase() },
      { label: 'Estado Cobro', value: (invoice.collection_status || 'sin_facturar').toUpperCase() },
    ],
    yPos
  );

  // 1. Partes (Emisor transportista y Cliente pagador)
  yPos = drawSectionHeader(doc, '1. Datos Fiscales del Emisor y del Cliente Pagador', yPos);
  yPos = drawTwoColumnCards(
    doc,
    {
      title: 'Emisor (Transportista)',
      rows: [
        { label: 'Razón Social', value: invoice.issuer_name || '-', boldValue: true },
        { label: 'NIF / CIF', value: invoice.issuer_nif || '-' },
        { label: 'Domicilio', value: invoice.issuer_address || 'No consignado' },
      ],
    },
    {
      title: 'Cliente Pagador',
      rows: [
        { label: 'Razón Social', value: invoice.payer_name || '-', boldValue: true },
        { label: 'NIF / CIF', value: invoice.payer_nif || '-' },
        { label: 'Domicilio', value: invoice.payer_address || 'No consignado' },
      ],
    },
    yPos,
    22
  );

  // 2. Líneas conciliadas con servicios de transporte
  yPos = drawSectionHeader(doc, '2. Detalle de Servicios y Conceptos Facturados', yPos);

  const colRefX = marginX + 2;
  const colDescX = marginX + 32;
  const colQtyX = marginX + 108;
  const colPriceX = marginX + 123;
  const colVatX = marginX + 146;
  const colTotalX = marginX + contentW - 2;

  setFill(doc, PDF_COLORS.inkPrimary);
  doc.rect(marginX, yPos, contentW, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  setText(doc, PDF_COLORS.white);
  doc.text('Servicio', colRefX, yPos + 4.8);
  doc.text('Concepto / Descripción', colDescX, yPos + 4.8);
  doc.text('Cant.', colQtyX, yPos + 4.8, { align: 'right' });
  doc.text('P. Unit.', colPriceX + 12, yPos + 4.8, { align: 'right' });
  doc.text('IVA %', colVatX + 8, yPos + 4.8, { align: 'right' });
  doc.text('Base', colTotalX, yPos + 4.8, { align: 'right' });
  yPos += 7;

  const lines = invoice.lines || [];
  if (lines.length === 0) {
    setDraw(doc, PDF_COLORS.border);
    doc.rect(marginX, yPos, contentW, 8, 'S');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    setText(doc, PDF_COLORS.inkMuted);
    doc.text('Sin líneas desglosadas registradas.', marginX + 3, yPos + 5.2);
    yPos += 10;
  } else {
    lines.forEach((line, idx) => {
      yPos = ensurePageSpace(doc, yPos, 10);
      if (idx % 2 === 1) {
        setFill(doc, PDF_COLORS.surfaceMuted);
        doc.rect(marginX, yPos, contentW, 7, 'F');
      }
      setDraw(doc, PDF_COLORS.border);
      doc.line(marginX, yPos + 7, marginX + contentW, yPos + 7);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      setText(doc, PDF_COLORS.inkPrimary);
      doc.text(fitText(doc, line.service_reference || '-', 28), colRefX, yPos + 4.7);
      doc.text(fitText(doc, line.description || '-', 68), colDescX, yPos + 4.7);
      doc.text(String(Number(line.quantity) || 0), colQtyX, yPos + 4.7, { align: 'right' });
      doc.text(formatMoney(Number(line.unit_price) || 0), colPriceX + 12, yPos + 4.7, {
        align: 'right',
      });
      doc.text(`${Number(line.vat_rate || 0).toFixed(0)}%`, colVatX + 8, yPos + 4.7, {
        align: 'right',
      });
      doc.setFont('helvetica', 'bold');
      doc.text(formatMoney(Number(line.taxable_base) || 0), colTotalX, yPos + 4.7, {
        align: 'right',
      });
      yPos += 7;
    });
    yPos += 4;
  }

  // 3. Desglose fiscal por tipo de IVA y totales
  yPos = ensurePageSpace(doc, yPos, 36);
  yPos = drawSectionHeader(doc, '3. Desglose Fiscal (IVA) y Situación de Cobro', yPos);

  const vatMap = new Map<number, { base: number; vat: number }>();
  for (const line of lines) {
    const rate = roundCurrency(Number(line.vat_rate) || 0);
    const prev = vatMap.get(rate) || { base: 0, vat: 0 };
    prev.base = roundCurrency(prev.base + (Number(line.taxable_base) || 0));
    prev.vat = roundCurrency(prev.vat + (Number(line.vat_amount) || 0));
    vatMap.set(rate, prev);
  }
  if (vatMap.size === 0) {
    vatMap.set(21, {
      base: roundCurrency(Number(invoice.taxable_base) || 0),
      vat: roundCurrency(Number(invoice.vat_amount) || 0),
    });
  }

  const leftW = contentW * 0.54;
  const rightX = marginX + leftW + 4;
  const rightW = contentW - leftW - 4;
  const startTotalsY = yPos;

  // Tabla izquierda: desglose IVA
  setFill(doc, PDF_COLORS.surfaceMuted);
  setDraw(doc, PDF_COLORS.border);
  const vatRows = Array.from(vatMap.entries()).sort((a, b) => a[0] - b[0]);
  const vatBoxH = 8 + vatRows.length * 6;
  doc.roundedRect(marginX, startTotalsY, leftW, vatBoxH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  setText(doc, PDF_COLORS.inkSecondary);
  doc.text('Tipo IVA', marginX + 3, startTotalsY + 5);
  doc.text('Base Imponible', marginX + leftW * 0.56, startTotalsY + 5, { align: 'right' });
  doc.text('Cuota IVA', marginX + leftW - 3, startTotalsY + 5, { align: 'right' });

  let vatY = startTotalsY + 10.5;
  doc.setFont('helvetica', 'normal');
  for (const [rate, entry] of vatRows) {
    doc.text(`${rate.toFixed(2)}%`, marginX + 3, vatY);
    doc.text(formatMoney(entry.base), marginX + leftW * 0.56, vatY, { align: 'right' });
    doc.text(formatMoney(entry.vat), marginX + leftW - 3, vatY, { align: 'right' });
    vatY += 6;
  }

  // Caja derecha: totales + estado de cobro separado
  const boxH = Math.max(vatBoxH, 30);
  setFill(doc, PDF_COLORS.surfaceMuted);
  setDraw(doc, PDF_COLORS.borderStrong);
  doc.roundedRect(rightX, startTotalsY, rightW, boxH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  setText(doc, PDF_COLORS.inkSecondary);
  doc.text('Base Imponible:', rightX + 3, startTotalsY + 6);
  doc.text(formatMoney(invoice.taxable_base), rightX + rightW - 3, startTotalsY + 6, {
    align: 'right',
  });
  doc.text('Total IVA:', rightX + 3, startTotalsY + 11.5);
  doc.text(formatMoney(invoice.vat_amount), rightX + rightW - 3, startTotalsY + 11.5, {
    align: 'right',
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  setText(doc, PDF_COLORS.inkPrimary);
  doc.text('TOTAL FACTURA:', rightX + 3, startTotalsY + 18.5);
  doc.text(formatMoney(invoice.total_amount), rightX + rightW - 3, startTotalsY + 18.5, {
    align: 'right',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  setText(doc, PDF_COLORS.inkMuted);
  doc.text(
    `Cobrado: ${formatMoney(invoice.paid_amount)} · Pendiente: ${formatMoney(invoice.pending_amount)}`,
    rightX + 3,
    startTotalsY + 25.5
  );

  yPos = startTotalsY + boxH + 6;

  // 4. Trazabilidad, sincronización externa (Holded/SIF) y cobros registrados
  yPos = ensurePageSpace(doc, yPos, 28);
  yPos = drawSectionHeader(doc, '4. Trazabilidad Documental, Revisión Humana y Cobros', yPos);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  setText(doc, PDF_COLORS.inkSecondary);
  const reviewLine = invoice.human_reviewed_by
    ? `Revisión humana registrada por: ${invoice.human_reviewed_by} (${formatSafeDate(invoice.human_reviewed_at)})`
    : 'Pendiente de revisión humana antes de emisión definitiva.';
  doc.text(fitText(doc, reviewLine, contentW), marginX, yPos + 4);
  yPos += 5.5;

  const syncLine =
    invoice.external_sync_status === 'enviada' && invoice.external_invoice_id
      ? `Sincronización externa (${(invoice.external_provider || 'holded').toUpperCase()}): ENVIADA · ID ${invoice.external_invoice_id}`
      : `Sincronización externa (SIF / Holded): ${(invoice.external_sync_status || 'no_enviada').toUpperCase()}${invoice.external_sync_error ? ` — ${invoice.external_sync_error}` : ''}`;
  doc.text(fitText(doc, syncLine, contentW), marginX, yPos + 4);
  yPos += 6;

  const payments = invoice.payments || [];
  if (payments.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.text('Movimientos de cobro/devolución registrados:', marginX, yPos + 4);
    yPos += 5.5;
    doc.setFont('helvetica', 'normal');
    for (const p of payments) {
      yPos = ensurePageSpace(doc, yPos, 8);
      const sign = p.entry_type === 'devolucion' ? '-' : '+';
      const pLine = `• ${formatSafeDate(p.payment_date)} | ${p.entry_type.toUpperCase()} | ${sign}${formatMoney(p.amount)} | ${p.method}${p.reference ? ` | Ref: ${p.reference}` : ''}`;
      doc.text(fitText(doc, pLine, contentW), marginX + 2, yPos + 3.5);
      yPos += 5;
    }
  }

  drawPageFooters(doc, {
    legalText: `ResiGest 360 · ${invoice.invoice_number} · Conservación mínima 6 años (Art. 30 CCom)`,
    rightText: isDraftOrTest ? 'MODO PRUEBA — NO FISCAL' : 'RD 1619/2012',
  });

  return doc;
}
