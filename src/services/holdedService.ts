/**
 * SERVICIO DE INTEGRACIÓN CON HOLDED
 * Proporciona métodos para interactuar con la API de Holded a través del proxy interno.
 */

export const holdedService = {
    /**
     * Obtiene el API Key de Holded para la empresa del usuario
     */
    async getApiKey() {
        // Esta lógica podría estar aquí o en el proxy. Para mayor seguridad,
        // el proxy de la API interna debería obtener la clave directamente de Supabase.
        // Pero por ahora, permitiremos que el servicio la maneje si es necesario.
    },

    /**
     * Crea un contacto en Holded
     */
    async createContact(contactData: {
        name: string;
        email?: string;
        type: string | number; // 'client', 'supplier', or numeric 0, 1
        isSupplier?: number; // 1 = yes
        code?: string; // Contact ID/Code
        vatnumber?: string; // CIF/NIF
        address?: string;
        city?: string;
        postalCode?: string;
        province?: string;
        billAddress?: {
            address?: string;
            city?: string;
            postalCode?: string;
            province?: string;
            country?: string;
            countryCode?: string;
        };
        country?: string;
        countryCode?: string;
        phone?: string;
    }, apiKey?: string) {
        if (!apiKey) {
            console.warn('Holded: No hay API Key configurada para esta empresa. Saltando sincronización.');
            return null;
        }

        try {
            const response = await fetch('/api/holded?action=createContact', {
                method: 'POST',
                // La clave se resuelve en el servidor (no se envía desde el cliente)
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(contactData),
            });

            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Error al crear contacto en Holded');
            return result;
        } catch (error: any) {
            console.error('Holded Service Error (createContact):', error);
            throw error;
        }
    },

    /**
     * Actualiza un contacto en Holded
     */
    async updateContact(contactId: string, contactData: Partial<{
        name: string;
        email?: string;
        type: string | number;
        isSupplier?: number;
        code?: string;
        vatnumber?: string;
        address?: string;
        city?: string;
        postalCode?: string;
        province?: string;
        billAddress?: {
            address?: string;
            city?: string;
            postalCode?: string;
            province?: string;
            country?: string;
            countryCode?: string;
        };
        country?: string;
        countryCode?: string;
        phone?: string;
    }>, apiKey?: string) {
        if (!apiKey || !contactId) return null;

        try {
            const response = await fetch(`/api/holded?action=updateContact&id=${contactId}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(contactData),
            });

            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Error al actualizar contacto en Holded');
            return result;
        } catch (error: any) {
            console.error('Holded Service Error (updateContact):', error);
            throw error;
        }
    },

    /**
     * Lista los contactos de Holded
     */
    async listContacts(apiKey?: string) {
        if (!apiKey) return [];
        try {
            const response = await fetch('/api/holded?action=listContacts');
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Error al listar contactos de Holded');
            return result;
        } catch (error: any) {
            console.error('Holded Service Error (listContacts):', error);
            throw error;
        }
    },

    /**
     * Crea una factura en Holded
     */
    async createInvoice(invoiceData: any, apiKey?: string) {
        if (!apiKey) throw new Error('API Key de Holded no configurada');
        try {
            const response = await fetch('/api/holded?action=createInvoice', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(invoiceData),
            });

            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Error al crear factura en Holded');
            return result;
        } catch (error: any) {
            console.error('Holded Service Error (createInvoice):', error);
            throw error;
        }
    },

    /**
     * Crea una factura recurrente (Contrato) en Holded
     */
    async createRecurringInvoice(recurringData: {
        contact: string; // contact ID in Holded
        desc: string;
        date: number; // timestamp
        frequency: 'monthly' | 'quarterly' | 'yearly';
        items: any[];
        enddate?: number;
    }, apiKey?: string) {
        if (!apiKey) throw new Error('API Key de Holded no configurada');
        try {
            const response = await fetch('/api/holded?action=createRecurringInvoice', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(recurringData),
            });

            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Error al crear contrato en Holded');
            return result;
        } catch (error: any) {
            console.error('Holded Service Error (createRecurringInvoice):', error);
            throw error;
        }
    },

    /**
     * Fase 2B: Envía un borrador de factura a Holded usando la API Key resuelta en servidor.
     * Por defecto fuerza approveDoc=false para exigir revisión humana antes de emisión fiscal SIF/VERI*FACTU.
     */
    async createDraftInvoice(invoiceData: Record<string, unknown>) {
        const safePayload = {
            ...invoiceData,
            approveDoc: Boolean(invoiceData.approveDoc ?? false),
        };
        const response = await fetch('/api/holded?action=createInvoice', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(safePayload),
        });
        const result = await response.json();
        if (!response.ok) {
            throw new Error(result?.error || result?.info || 'Error al sincronizar borrador de factura en Holded');
        }
        return result;
    },

    /**
     * Fase 2B: Envía una factura rectificativa (credit note) a Holded como borrador por defecto.
     */
    async createCreditNote(creditNoteData: Record<string, unknown>) {
        const safePayload = {
            ...creditNoteData,
            approveDoc: Boolean(creditNoteData.approveDoc ?? false),
        };
        const response = await fetch('/api/holded?action=createCreditNote', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(safePayload),
        });
        const result = await response.json();
        if (!response.ok) {
            throw new Error(result?.error || result?.info || 'Error al sincronizar rectificativa en Holded');
        }
        return result;
    },

    /**
     * Fase 2B: Consulta el estado actual de una factura o rectificativa en Holded.
     */
    async getDocument(documentId: string, docType: 'invoice' | 'creditnote' = 'invoice') {
        if (!documentId?.trim()) {
            throw new Error('ID de documento de Holded obligatorio');
        }
        const action = docType === 'creditnote' ? 'getCreditNote' : 'getInvoice';
        const response = await fetch(`/api/holded?action=${action}&id=${encodeURIComponent(documentId.trim())}`);
        const result = await response.json();
        if (!response.ok) {
            throw new Error(result?.error || 'Error al consultar documento en Holded');
        }
        return result;
    },

    /**
     * Fase 2B: Obtiene el PDF fiscal (base64) de un documento emitido en Holded.
     */
    async getDocumentPdf(documentId: string, docType: 'invoice' | 'creditnote' = 'invoice') {
        if (!documentId?.trim()) {
            throw new Error('ID de documento de Holded obligatorio');
        }
        const response = await fetch(
            `/api/holded?action=getInvoicePdf&id=${encodeURIComponent(documentId.trim())}&docType=${docType}`
        );
        const result = await response.json();
        if (!response.ok) {
            throw new Error(result?.error || 'Error al descargar PDF fiscal de Holded');
        }
        return result;
    },

    /**
     * Fase 2B: Registra un cobro en Holded vinculado a una factura existente.
     */
    async payInvoice(
        invoiceId: string,
        payment: { date: number; amount: number; desc?: string }
    ) {
        if (!invoiceId?.trim()) {
            throw new Error('ID de factura de Holded obligatorio');
        }
        const response = await fetch(`/api/holded?action=payInvoice&id=${encodeURIComponent(invoiceId.trim())}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payment),
        });
        const result = await response.json();
        if (!response.ok) {
            throw new Error(result?.error || 'Error al registrar cobro en Holded');
        }
        return result;
    },
};

export default holdedService;
