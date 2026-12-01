const mockStorageFrom = {
  upload: jest.fn(),
  getPublicUrl: jest.fn(),
};

const mockSupabase = {
  auth: {
    getUser: jest.fn(),
  },
  from: jest.fn(),
  rpc: jest.fn(),
  storage: {
    from: jest.fn(() => mockStorageFrom),
  },
};

jest.mock('@/lib/supabase/client', () => ({
  createClient: () => mockSupabase,
}));

if (typeof atob === 'undefined') {
  (global as any).atob = (str: string) => Buffer.from(str, 'base64').toString('binary');
}

const mockSyncEntryFromDI = jest.fn();
jest.mock('@/services/chronologicalRegistryService', () => ({
  syncEntryFromDI: (...args: any[]) => mockSyncEntryFromDI(...args),
}));

jest.mock('@/services/companyService', () => ({
  companyService: {
    getUserCompany: jest.fn().mockResolvedValue({ tipo_empresa: 'gestor', roles: ['gestor'] }),
    getAllContacts: jest.fn().mockResolvedValue([]),
  },
}));

import {
  identificationDocumentService,
  getTrackingStatusMeta,
} from '../identificationDocumentService';
import { companyService } from '@/services/companyService';
import type { IdentificationDocument } from '@/types/wasteManagement';

describe('identificationDocumentService - Entidad Documentos de Identificación (DI)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('generateDocumentNumber', () => {
      it('debe generar un número de documento E3L 3.3 (DCS + origen + NIMA + AÑO + 7 DÍGITOS)', () => {
        const nima = '2800000001';
        const docNumber = identificationDocumentService.generateDocumentNumber(nima);
        const currentYear = new Date().getFullYear().toString();

        expect(docNumber).toBe(`DCS10${nima}${currentYear}0000001`);
        expect(docNumber.length).toBe(26);
      });
    });

    describe('getAll', () => {
      it('debe lanzar error si el usuario no está autenticado', async () => {
        mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null } });

        await expect(identificationDocumentService.getAll()).rejects.toThrow(
          'Usuario no autenticado'
        );
      });

      it('debe devolver todos los documentos del usuario ordenados por fecha', async () => {
        mockSupabase.auth.getUser.mockResolvedValue({
          data: { user: { id: 'user-uuid-1' } },
        });

        const mockDocs = [
          { id: 1, numero_documento: 'DI-001', user_id: 'user-uuid-1' },
          { id: 2, numero_documento: 'DI-002', user_id: 'user-uuid-1' },
        ];

        const orderMock = jest.fn().mockResolvedValue({ data: mockDocs, error: null });
        const eqMock = jest.fn().mockReturnValue({ order: orderMock });
        const selectMock = jest.fn().mockReturnValue({ eq: eqMock });
        mockSupabase.from.mockReturnValue({ select: selectMock });

        const result = await identificationDocumentService.getAll();

        expect(mockSupabase.from).toHaveBeenCalledWith('identification_documents');
        expect(eqMock).toHaveBeenCalledWith('user_id', 'user-uuid-1');
        expect(orderMock).toHaveBeenCalledWith('fecha_documento', { ascending: false });
        expect(result).toEqual(mockDocs);
      });

      it('debe lanzar error si la consulta a Supabase falla', async () => {
        mockSupabase.auth.getUser.mockResolvedValue({
          data: { user: { id: 'user-uuid-1' } },
        });

        const orderMock = jest.fn().mockResolvedValue({
          data: null,
          error: { message: 'Database query failed' },
        });
        const eqMock = jest.fn().mockReturnValue({ order: orderMock });
        const selectMock = jest.fn().mockReturnValue({ eq: eqMock });
        mockSupabase.from.mockReturnValue({ select: selectMock });

        await expect(identificationDocumentService.getAll()).rejects.toThrow(
          'Error al obtener documentos: Database query failed'
        );
      });
    });

    describe('getById', () => {
      it('debe devolver un documento por su ID filtrando por user_id', async () => {
        mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-uuid-1' } } });
        const mockDoc = { id: 10, numero_documento: 'DI-010' };

        const singleMock = jest.fn().mockResolvedValue({ data: mockDoc, error: null });
        const eqUserMock = jest.fn().mockReturnValue({ single: singleMock });
        const eqMock = jest.fn().mockReturnValue({ eq: eqUserMock });
        const selectMock = jest.fn().mockReturnValue({ eq: eqMock });
        mockSupabase.from.mockReturnValue({ select: selectMock });

        const result = await identificationDocumentService.getById(10);

        expect(eqMock).toHaveBeenCalledWith('id', 10);
        expect(eqUserMock).toHaveBeenCalledWith('user_id', 'user-uuid-1');
        expect(result).toEqual(mockDoc);
      });

      it('debe lanzar error si no hay usuario o si falla al obtener el documento', async () => {
        mockSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
        await expect(identificationDocumentService.getById(99)).rejects.toThrow('Usuario no autenticado');

        mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-uuid-1' } } });
        const singleMock = jest.fn().mockResolvedValue({
          data: null,
          error: { message: 'Doc not found' },
        });
        const eqUserMock = jest.fn().mockReturnValue({ single: singleMock });
        const eqMock = jest.fn().mockReturnValue({ eq: eqUserMock });
        const selectMock = jest.fn().mockReturnValue({ eq: eqMock });
        mockSupabase.from.mockReturnValue({ select: selectMock });

        await expect(identificationDocumentService.getById(99)).rejects.toThrow(
          'Error al obtener documento: Doc not found'
        );
      });

      it('debe rechazar ID inválido o NaN con error amigable sin coerción técnica (RES6-I14)', async () => {
        await expect(identificationDocumentService.getById(0)).rejects.toThrow(
          'Identificador de documento de identificación no válido.'
        );
        await expect(identificationDocumentService.getById(NaN)).rejects.toThrow(
          'Identificador de documento de identificación no válido.'
        );
      });

      it('debe lanzar mensaje de negocio comprensible si el DI no existe o no tiene permisos (RES6-I14)', async () => {
        mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-uuid-1' } } });
        const maybeSingleMock = jest.fn().mockResolvedValue({
          data: null,
          error: null,
        });
        const eqUserMock = jest.fn().mockReturnValue({ maybeSingle: maybeSingleMock, single: maybeSingleMock });
        const eqMock = jest.fn().mockReturnValue({ eq: eqUserMock, maybeSingle: maybeSingleMock, single: maybeSingleMock });
        const selectMock = jest.fn().mockReturnValue({ eq: eqMock });
        mockSupabase.from.mockReturnValue({ select: selectMock });

        await expect(identificationDocumentService.getById(999)).rejects.toThrow(
          'Documento de identificación no encontrado o sin permisos de acceso para tu organización.'
        );
      });
    });

    describe('getByContract', () => {
      it('debe devolver documentos filtrados por contrato y user_id', async () => {
        mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-uuid-1' } } });
        const mockDocs = [{ id: 1, contract_id: 5 }];

        const orderMock = jest.fn().mockResolvedValue({ data: mockDocs, error: null });
        const eqUserMock = jest.fn().mockReturnValue({ order: orderMock });
        const eqMock = jest.fn().mockReturnValue({ eq: eqUserMock });
        const selectMock = jest.fn().mockReturnValue({ eq: eqMock });
        mockSupabase.from.mockReturnValue({ select: selectMock });

        const result = await identificationDocumentService.getByContract(5);

        expect(eqMock).toHaveBeenCalledWith('contract_id', 5);
        expect(eqUserMock).toHaveBeenCalledWith('user_id', 'user-uuid-1');
        expect(result).toEqual(mockDocs);
      });

      it('debe lanzar error si no hay usuario o si falla la consulta por contrato', async () => {
        mockSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
        await expect(identificationDocumentService.getByContract(5)).rejects.toThrow('Usuario no autenticado');

        mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-uuid-1' } } });
        const orderMock = jest.fn().mockResolvedValue({
          data: null,
          error: { message: 'Contract query error' },
        });
        const eqUserMock = jest.fn().mockReturnValue({ order: orderMock });
        const eqMock = jest.fn().mockReturnValue({ eq: eqUserMock });
        const selectMock = jest.fn().mockReturnValue({ eq: eqMock });
        mockSupabase.from.mockReturnValue({ select: selectMock });

        await expect(identificationDocumentService.getByContract(5)).rejects.toThrow(
          'Error al obtener documentos: Contract query error'
        );
      });
    });

    describe('create, update y delete', () => {
      it('create debe fallar si no hay usuario autenticado', async () => {
        mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null } });

        await expect(identificationDocumentService.create({})).rejects.toThrow(
          'Usuario no autenticado'
        );
      });

      it('create debe insertar el documento asignando user_id e ignorando numero_documento manual', async () => {
        mockSupabase.auth.getUser.mockResolvedValue({
          data: { user: { id: 'user-uuid-1' } },
        });

        const payload = { numero_documento: 'DI-NEW', cantidad: 100 };
        const createdDoc = { id: 15, cantidad: 100, numero_documento: 'DCS01999999999920260000001', user_id: 'user-uuid-1' };

        const singleMock = jest.fn().mockResolvedValue({ data: createdDoc, error: null });
        const selectMock = jest.fn().mockReturnValue({ single: singleMock });
        const insertMock = jest.fn().mockReturnValue({ select: selectMock });
        mockSupabase.from.mockReturnValue({ insert: insertMock });

        const result = await identificationDocumentService.create(payload);

        expect(insertMock).toHaveBeenCalledWith(
          expect.objectContaining({
            cantidad: 100,
            numero_documento: expect.stringMatching(/^DCS019999999999\d{4}0000001$/),
            user_id: 'user-uuid-1',
          })
        );
        expect(result).toEqual(createdDoc);
      });

        it('create debe lanzar error si Supabase falla', async () => {
          mockSupabase.auth.getUser.mockResolvedValue({
            data: { user: { id: 'user-uuid-1' } },
          });

          const singleMock = jest.fn().mockResolvedValue({
            data: null,
            error: { message: 'Insert failed' },
          });
          const selectMock = jest.fn().mockReturnValue({ single: singleMock });
          const insertMock = jest.fn().mockReturnValue({ select: selectMock });
          mockSupabase.from.mockReturnValue({ insert: insertMock });

          await expect(identificationDocumentService.create({})).rejects.toThrow(
            'Error al crear documento: Insert failed'
          );
        });

        it('update debe actualizar los campos del documento filtrando por user_id', async () => {
          mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-uuid-1' } } });
          const updateData = { cantidad: 200 };
          const updatedDoc = { id: 5, cantidad: 200 };

          const singleMock = jest.fn().mockResolvedValue({ data: updatedDoc, error: null });
          const selectMock = jest.fn().mockReturnValue({ single: singleMock });
          const eqUserMock = jest.fn().mockReturnValue({ select: selectMock });
          const eqMock = jest.fn().mockReturnValue({ eq: eqUserMock });
          const updateMock = jest.fn().mockReturnValue({ eq: eqMock });
          mockSupabase.from.mockReturnValue({ update: updateMock });

          const result = await identificationDocumentService.update(5, updateData);

          expect(updateMock).toHaveBeenCalledWith(updateData);
          expect(eqMock).toHaveBeenCalledWith('id', 5);
          expect(eqUserMock).toHaveBeenCalledWith('user_id', 'user-uuid-1');
          expect(result).toEqual(updatedDoc);
        });

        it('update debe lanzar error si no hay usuario o si falla en Supabase', async () => {
          mockSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
          await expect(identificationDocumentService.update(5, {})).rejects.toThrow('Usuario no autenticado');

          mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-uuid-1' } } });
          const singleMock = jest.fn().mockResolvedValue({
            data: null,
            error: { message: 'Update error' },
          });
          const selectMock = jest.fn().mockReturnValue({ single: singleMock });
          const eqUserMock = jest.fn().mockReturnValue({ select: selectMock });
          const eqMock = jest.fn().mockReturnValue({ eq: eqUserMock });
          const updateMock = jest.fn().mockReturnValue({ eq: eqMock });
          mockSupabase.from.mockReturnValue({ update: updateMock });

          await expect(identificationDocumentService.update(5, {})).rejects.toThrow(
            'Error al actualizar documento: Update error'
          );
        });

        it('delete debe eliminar el documento filtrando por user_id', async () => {
          mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-uuid-1' } } });
          const eqUserMock = jest.fn().mockResolvedValue({ error: null });
          const eqMock = jest.fn().mockReturnValue({ eq: eqUserMock });
          const deleteMock = jest.fn().mockReturnValue({ eq: eqMock });
          mockSupabase.from.mockReturnValue({ delete: deleteMock });

          await expect(identificationDocumentService.delete(7)).resolves.toBeUndefined();
          expect(deleteMock).toHaveBeenCalled();
          expect(eqMock).toHaveBeenCalledWith('id', 7);
          expect(eqUserMock).toHaveBeenCalledWith('user_id', 'user-uuid-1');
        });

        it('delete debe lanzar error si no hay usuario o si falla', async () => {
          mockSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
          await expect(identificationDocumentService.delete(7)).rejects.toThrow('Usuario no autenticado');

          mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-uuid-1' } } });
          const eqUserMock = jest.fn().mockResolvedValue({ error: { message: 'Delete constraint' } });
          const eqMock = jest.fn().mockReturnValue({ eq: eqUserMock });
          const deleteMock = jest.fn().mockReturnValue({ eq: eqMock });
          mockSupabase.from.mockReturnValue({ delete: deleteMock });

          await expect(identificationDocumentService.delete(7)).rejects.toThrow(
            'Error al eliminar documento: Delete constraint'
          );
        });
      });

      describe('updateStatus y signDocument', () => {
        it('updateStatus debe delegar en update pasando el estado', async () => {
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 1 } as any);

          await identificationDocumentService.updateStatus(1, 'completado');

          expect(spyUpdate).toHaveBeenCalledWith(1, { estado: 'completado' });
          spyUpdate.mockRestore();
        });

        it.each([
          ['productor', 'firmado_productor', 'fecha_firma_productor'],
          ['gestor', 'firmado_gestor', 'fecha_firma_gestor'],
          ['transportista', 'firmado_transportista', 'fecha_firma_transportista'],
        ])('signDocument debe firmar como %s registrando booleano y fecha', async (role, flagKey, dateKey) => {
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 1 } as any);

          await identificationDocumentService.signDocument(1, role as any);

          expect(spyUpdate).toHaveBeenCalledWith(1, expect.objectContaining({
            [flagKey]: true,
            [dateKey]: expect.any(String),
          }));
          spyUpdate.mockRestore();
        });

        it('uploadSignatureImage debe subir la imagen a storage y devolver la url publica', async () => {
          mockStorageFrom.upload.mockResolvedValue({ error: null });
          mockStorageFrom.getPublicUrl.mockReturnValue({ data: { publicUrl: 'https://example.com/sig.png' } });

          const url = await identificationDocumentService.uploadSignatureImage(
            1,
            'productor',
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY44YAAAAASUVORK5CYII='
          );

          expect(url).toBe('https://example.com/sig.png');
          expect(mockStorageFrom.upload).toHaveBeenCalled();
        });

        it('uploadSignatureImage debe lanzar error si storage falla', async () => {
          mockStorageFrom.upload.mockResolvedValue({ error: { message: 'Bucket not found' } });

          await expect(
            identificationDocumentService.uploadSignatureImage(1, 'gestor', 'data:image/png;base64,abc')
          ).rejects.toThrow('Error al subir firma: Bucket not found');
        });

        it('signDocument con signatureBase64 y signerInfo debe registrar URL y datos de intervinientes', async () => {
          jest.spyOn(identificationDocumentService, 'uploadSignatureImage').mockResolvedValue('https://example.com/sig-prod.png');
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 1 } as any);

          await identificationDocumentService.signDocument(
            1,
            'productor',
            'data:image/png;base64,dummy',
            { nombre: 'Juan Productor', dni: '12345678A' }
          );

          expect(spyUpdate).toHaveBeenCalledWith(1, expect.objectContaining({
            firmado_productor: true,
            firma_productor_url: 'https://example.com/sig-prod.png',
            nombre_productor: 'Juan Productor',
            dni_productor: '12345678A',
          }));

          await identificationDocumentService.signDocument(
            1,
            'gestor',
            'data:image/png;base64,dummy',
            { nombre: 'Pedro Gestor', dni: '87654321B' }
          );
          expect(spyUpdate).toHaveBeenCalledWith(1, expect.objectContaining({
            firmado_gestor: true,
            firma_gestor_url: 'https://example.com/sig-prod.png',
            nombre_gestor: 'Pedro Gestor',
            dni_gestor: '87654321B',
          }));

          await identificationDocumentService.signDocument(
            1,
            'transportista',
            'data:image/png;base64,dummy',
            { nombre: 'Carlos Chofer', dni: '11223344C' }
          );
          expect(spyUpdate).toHaveBeenCalledWith(1, expect.objectContaining({
            firmado_transportista: true,
            firma_transportista_url: 'https://example.com/sig-prod.png',
            nombre_transportista: 'Carlos Chofer',
            dni_transportista: '11223344C',
          }));

          spyUpdate.mockRestore();
        });

        it('A04-06: signDocument como gestor debe denegar el permiso si el usuario es exclusivamente transportista', async () => {
          const { companyService } = await import('@/services/companyService');
          jest.spyOn(companyService, 'getUserCompany').mockResolvedValueOnce({
            id: 99,
            tipo_empresa: 'transportista',
            roles: ['transportista'],
          } as any);

          await expect(
            identificationDocumentService.signDocument(1, 'gestor')
          ).rejects.toThrow('Permiso denegado: El transportista no puede firmar como Gestor Destinatario.');
        });

        it('A04-06: recordReception debe denegar el permiso si el usuario es exclusivamente transportista', async () => {
          const { companyService } = await import('@/services/companyService');
          jest.spyOn(companyService, 'getUserCompany').mockResolvedValueOnce({
            id: 99,
            tipo_empresa: 'transportista',
            roles: ['transportista'],
          } as any);

          await expect(
            identificationDocumentService.recordReception(1, {
              fecha_llegada_destino: '2026-10-24T12:00:00Z',
              peso_destino_kg: 1000,
              resultado_recepcion: 'aceptado',
            })
          ).rejects.toThrow('Permiso denegado: El transportista no puede registrar la recepción en báscula del gestor.');
        });
      });

      describe('Ciclo de vida del traslado (departure, reception, incident, treatment)', () => {
        it('recordDeparture debe marcar traslado en_transito y firma de transportista', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 1,
            codigo_ler: '15 01 01',
            operacion_tratamiento: 'R13',
            contract_id: 10,
            contract: {
              id: 10,
              estado: 'vigente',
              cantidad_maxima_anual: 1000,
              contract_waste_codes: [{ codigo_ler: '15 01 01', operacion_tratamiento: 'R13' }],
            },
          } as any);
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 1 } as any);

          await identificationDocumentService.recordDeparture(1, {
            fecha_salida: '2026-10-24T08:00:00Z',
            transportista_matricula: '1234-XYZ',
          });

          expect(spyUpdate).toHaveBeenCalledWith(1, expect.objectContaining({
            transportista_matricula: '1234-XYZ',
            estado_traslado: 'en_transito',
            firmado_transportista: true,
          }));
          spyUpdate.mockRestore();
        });

        it('recordDeparture con signatureBase64 debe subir firma y guardarla', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 1,
            codigo_ler: '15 01 01',
            operacion_tratamiento: 'R13',
            contract_id: 10,
            contract: {
              id: 10,
              estado: 'vigente',
              cantidad_maxima_anual: 1000,
              contract_waste_codes: [{ codigo_ler: '15 01 01', operacion_tratamiento: 'R13' }],
            },
          } as any);
          jest.spyOn(identificationDocumentService, 'uploadSignatureImage').mockResolvedValue('https://example.com/sig-trans.png');
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 1 } as any);

          await identificationDocumentService.recordDeparture(1, {
            fecha_salida: '2026-10-24T08:00:00Z',
            transportista_matricula: '1234-XYZ',
            signatureBase64: 'data:image/png;base64,transp',
          });

          expect(spyUpdate).toHaveBeenCalledWith(1, expect.objectContaining({
            firma_transportista_url: 'https://example.com/sig-trans.png',
            estado_traslado: 'en_transito',
            firmado_transportista: true,
          }));
          spyUpdate.mockRestore();
        });

        it('recordReception debe calcular discrepancias y disparar sincronización con Archivo Cronológico si es aceptado', async () => {
          const mockDoc = {
            id: 1,
            unidad: 'toneladas',
            cantidad: 2, // 2 toneladas = 2000 kg
          } as any;

          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue(mockDoc);
          const updatedDoc = { id: 1, estado_traslado: 'aceptado' } as any;
          jest.spyOn(identificationDocumentService, 'update').mockResolvedValue(updatedDoc);

          const result = await identificationDocumentService.recordReception(1, {
            fecha_llegada_destino: '2026-10-24T12:00:00Z',
            peso_destino_kg: 1950,
            resultado_recepcion: 'aceptado',
          });

          expect(identificationDocumentService.update).toHaveBeenCalledWith(1, expect.objectContaining({
            peso_origen_kg: 2000,
            diferencia_peso_kg: -50,
            porcentaje_discrepancia: -2.5,
            estado_traslado: 'aceptado',
            firmado_gestor: true,
          }));
          expect(mockSyncEntryFromDI).toHaveBeenCalledWith(updatedDoc);
          expect(result).toEqual(updatedDoc);
        });

        it('recordReception con signatureBase64 debe subir firma y guardarla', async () => {
          jest.spyOn(identificationDocumentService, 'uploadSignatureImage').mockResolvedValue('https://example.com/sig-gestor.png');
          const mockDoc = { id: 1, peso_origen_kg: 500, cantidad: 500 } as any;
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue(mockDoc);
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 1, estado_traslado: 'aceptado' } as any);

          await identificationDocumentService.recordReception(1, {
            fecha_llegada_destino: '2026-10-24T12:00:00Z',
            peso_destino_kg: 500,
            resultado_recepcion: 'aceptado',
            signatureBase64: 'data:image/png;base64,gest',
          });

          expect(spyUpdate).toHaveBeenCalledWith(1, expect.objectContaining({
            firma_gestor_url: 'https://example.com/sig-gestor.png',
            firmado_gestor: true,
          }));
          spyUpdate.mockRestore();
        });

        it('recordReception debe manejar rechazos parciales y sincronización fallida sin propagar error', async () => {
          const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => { });
          mockSyncEntryFromDI.mockRejectedValueOnce(new Error('Sync failed'));

          const mockDoc = {
            id: 1,
            peso_origen_kg: 1000,
            cantidad: 1000,
          } as any;

          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue(mockDoc);
          jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 1, estado_traslado: 'aceptado' } as any);

          // Prueba con sync fallido en aceptado
          await identificationDocumentService.recordReception(1, {
            fecha_llegada_destino: '2026-10-24T12:00:00Z',
            peso_destino_kg: 950,
            resultado_recepcion: 'aceptado',
          });
          expect(consoleWarnSpy).toHaveBeenCalledWith(
            expect.stringContaining('no se pudo sincronizar automáticamente'),
            expect.anything()
          );

          // Prueba con rechazado_total
          jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 1, estado_traslado: 'rechazado_total' } as any);
          const resTotal = await identificationDocumentService.recordReception(1, {
            fecha_llegada_destino: '2026-10-24T12:00:00Z',
            peso_destino_kg: 0,
            resultado_recepcion: 'rechazado_total',
          });
          expect(resTotal.estado_traslado).toBe('rechazado_total');

          // Prueba con resultado_recepcion 'recepcionado' genérico
          jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 1, estado_traslado: 'recepcionado' } as any);
          const resGenerico = await identificationDocumentService.recordReception(1, {
            fecha_llegada_destino: '2026-10-24T12:00:00Z',
            peso_destino_kg: 500,
            resultado_recepcion: 'otro' as any,
          });
          expect(resGenerico.estado_traslado).toBe('recepcionado');

          consoleWarnSpy.mockRestore();
        });

        it('completeTreatment debe capturar error si la sincronización falla sin detener el flujo', async () => {
          const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => { });
          mockSyncEntryFromDI.mockRejectedValueOnce(new Error('Sync failed in completeTreatment'));

          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 1,
            codigo_ler: '15 01 01',
            operacion_tratamiento: 'R13',
            estado: 'activo',
            estado_traslado: 'aceptado',
            tipo_notificacion: 'sin-notificacion',
          } as any);

          const updatedDoc = { id: 1, estado_traslado: 'tratado', estado: 'completado' } as any;
          jest.spyOn(identificationDocumentService, 'update').mockResolvedValue(updatedDoc);

          const result = await identificationDocumentService.completeTreatment(1, {
            operacion_tratamiento: 'R03',
            descripcion_tratamiento: 'Reciclado de papel',
          });

          expect(result).toEqual(updatedDoc);
          expect(consoleWarnSpy).toHaveBeenCalled();
          consoleWarnSpy.mockRestore();
        });

        it('recordIncident debe registrar la incidencia y actualizar el estado', async () => {
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 1 } as any);

          await identificationDocumentService.recordIncident(1, {
            tipo_incidencia: 'discrepancia_peso',
            motivo_incidencia: 'Exceso de agua en residuo',
            resultado_recepcion: 'rechazado_parcial',
            cantidad_rechazada_kg: 150,
          });

          expect(spyUpdate).toHaveBeenCalledWith(1, {
            tipo_incidencia: 'discrepancia_peso',
            motivo_incidencia: 'Exceso de agua en residuo',
            resultado_recepcion: 'rechazado_parcial',
            cantidad_rechazada_kg: 150,
            estado_traslado: 'rechazado_parcial',
          });
          spyUpdate.mockRestore();
        });

        it('completeTreatment debe certificar tratamiento y cerrar documento con sync', async () => {
          // Mock de empresa como gestor para autorizar la certificación
          (companyService.getUserCompany as jest.Mock).mockResolvedValueOnce({
            tipo_empresa: 'gestor',
            roles: ['gestor'],
          });

          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 1,
            codigo_ler: '15 01 01',
            operacion_tratamiento: 'R13',
            estado: 'activo',
            estado_traslado: 'aceptado',
            tipo_notificacion: 'sin-notificacion',
          } as any);

          const updatedDoc = { id: 1, estado_traslado: 'tratado', estado: 'completado' } as any;
          jest.spyOn(identificationDocumentService, 'update').mockResolvedValue(updatedDoc);

          await identificationDocumentService.completeTreatment(1, {
            operacion_tratamiento: 'R03',
            descripcion_tratamiento: 'Reciclado de papel',
          });

          expect(identificationDocumentService.update).toHaveBeenCalledWith(1, expect.objectContaining({
            operacion_tratamiento: 'R13',
            operacion_tratamiento_ejecutada: 'R03',
            estado_traslado: 'tratado',
            estado: 'completado',
          }));
          expect(mockSyncEntryFromDI).toHaveBeenCalledWith(updatedDoc);
        });

        it('RES6-I05: completeTreatment debe denegar el permiso a un productor exclusivo', async () => {
          (companyService.getUserCompany as jest.Mock).mockResolvedValueOnce({
            tipo_empresa: 'productor',
            roles: ['productor'],
          });

          await expect(
            identificationDocumentService.completeTreatment(1, {
              operacion_tratamiento: 'R03',
            })
          ).rejects.toThrow('Permiso denegado: Un productor no puede certificar operaciones de tratamiento como gestor');
        });

        it('RES6-I05: recordExternalReceptionProof debe permitir al productor registrar peso final y justificante externo', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 99,
            company_id: 1,
            codigo_ler: '15 01 01',
            cantidad: 10,
            unidad: 'kg',
            peso_origen_kg: 10,
            estado_traslado: 'en_transito',
          } as any);

          const updatedDoc = {
            id: 99,
            company_id: 1,
            peso_destino_kg: 8,
            diferencia_peso_kg: -2,
            porcentaje_discrepancia: -20,
            resultado_recepcion: 'aceptado',
            estado_traslado: 'aceptado',
            ticket_pesada_url: 'https://storage/justificante.pdf',
          } as any;

          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue(updatedDoc);

          const result = await identificationDocumentService.recordExternalReceptionProof(99, {
            peso_destino_kg: 8,
            fecha_llegada_destino: '2026-11-20T11:00:00Z',
            numero_albaran_gestor: 'ALB-EXT-998',
            ticket_pesada_url: 'https://storage/justificante.pdf',
            observaciones: 'Entrega en punto de gestión',
          });

          expect(spyUpdate).toHaveBeenCalledWith(
            99,
            expect.objectContaining({
              peso_destino_kg: 8,
              diferencia_peso_kg: -2,
              resultado_recepcion: 'aceptado',
              estado_traslado: 'aceptado',
              numero_albaran_gestor: 'ALB-EXT-998',
              ticket_pesada_url: 'https://storage/justificante.pdf',
            })
          );
          expect(result.estado_traslado).toBe('aceptado');

          // Prueba con discrepancia justificada y notas previas
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 100,
            company_id: 1,
            codigo_ler: '15 01 01',
            peso_origen_kg: 5000,
            notas: 'Nota previa existente',
            estado_traslado: 'en_transito',
          } as any);

          await identificationDocumentService.recordExternalReceptionProof(100, {
            peso_destino_kg: 4200,
            causa_discrepancia: 'merma_humedad',
            justificacion_discrepancia: 'Pérdida por secado en acopio temporal',
          });

          expect(spyUpdate).toHaveBeenCalledWith(
            100,
            expect.objectContaining({
              peso_destino_kg: 4200,
              causa_discrepancia: 'merma_humedad',
              notas: expect.stringContaining('Nota previa existente'),
            })
          );

          spyUpdate.mockRestore();
        });

        it('recordDeparture debe bloquear la salida sin contrato vinculado ni acreditación externa y validar contratos/autorizaciones', async () => {
          mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });

          // 1. Sin contrato ni acreditación externa
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 50,
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'R13',
            tipo_notificacion: 'sin-notificacion',
          } as any);

          await expect(
            identificationDocumentService.recordDeparture(50, {
              fecha_salida: '2026-11-10T12:40',
            })
          ).rejects.toThrow('art. 5 RD 553/2020');

          // 2. Contrato vinculado no encontrado
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 51,
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'R13',
            contract_id: 999,
          } as any);
          mockSupabase.from.mockImplementation(() => ({
            select: jest.fn().mockReturnValue({
              eq: jest.fn().mockReturnValue({
                maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
              }),
            }),
          }));
          await expect(
            identificationDocumentService.recordDeparture(51, { fecha_salida: '2026-11-10T12:40' })
          ).rejects.toThrow('no existe o no es accesible');

          // 3. Contrato en borrador / vencido / LER no incluido
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 52,
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'R13',
            contract_id: 10,
            contract: { id: 10, numero_contrato: 'CT-1', estado: 'borrador', contract_waste_codes: [{ codigo_ler: '17 04 05' }] },
          } as any);
          await expect(
            identificationDocumentService.recordDeparture(52, { fecha_salida: '2026-11-10T12:40' })
          ).rejects.toThrow("estado 'borrador'");

          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 53,
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'R13',
            contract_id: 10,
            contract: { id: 10, numero_contrato: 'CT-1', estado: 'vigente', fecha_fin: '2020-01-01', contract_waste_codes: [{ codigo_ler: '17 04 05' }] },
          } as any);
          await expect(
            identificationDocumentService.recordDeparture(53, { fecha_salida: '2026-11-10T12:40' })
          ).rejects.toThrow('venció');

          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 54,
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'R13',
            contract_id: 10,
            contract: { id: 10, numero_contrato: 'CT-1', estado: 'vigente', codigos_ler: ['20 01 01'], contract_waste_codes: [{ codigo_ler: '20 01 01' }] },
          } as any);
          await expect(
            identificationDocumentService.recordDeparture(54, { fecha_salida: '2026-11-10T12:40' })
          ).rejects.toThrow('no está incluido en el contrato');

          // N10: Contrato sin cantidad definida rechaza la salida
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 541,
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'R13',
            contract_id: 10,
            contract: { id: 10, numero_contrato: 'CT-52-SIN-CANTIDAD', estado: 'vigente', codigos_ler: ['17 04 05'], contract_waste_codes: [{ codigo_ler: '17 04 05' }] },
          } as any);
          await expect(
            identificationDocumentService.recordDeparture(541, { fecha_salida: '2026-11-10T12:40' })
          ).rejects.toThrow('cantidad contractual no definida');

          // 4. Con contrato externo acreditado debe permitir salida y preservar fecha_salida ISO
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 55,
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'R13',
            tipo_notificacion: 'sin-notificacion',
          } as any);
          const spyUpd = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 55, estado_traslado: 'en_transito' } as any);
          await identificationDocumentService.recordDeparture(55, {
            fecha_salida: '2026-11-10T12:40',
            contrato_externo_referencia: 'EXT-2026-01',
            contrato_externo_evidencia_url: 'https://storage/ext.pdf',
          });
          expect(spyUpd).toHaveBeenCalledWith(55, expect.objectContaining({
            estado_traslado: 'en_transito',
            contrato_externo_referencia: 'EXT-2026-01',
          }));
          spyUpd.mockRestore();
        });

        it('completeTreatment debe bloquear operaciones no autorizadas (D01), conservar prevista/ejecutada y soportar idempotencia', async () => {
          mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });

          // 1. Código inválido
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 60,
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'R13',
          } as any);
          await expect(
            identificationDocumentService.completeTreatment(60, { operacion_tratamiento: 'INVALID' })
          ).rejects.toThrow('Operación de tratamiento inválida');

          // 2. Idempotencia en re-cierre con misma operación vs bloqueo en operación distinta
          const alreadyClosed = {
            id: 61,
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'R13',
            operacion_tratamiento_ejecutada: 'R04',
            estado_traslado: 'tratado',
            estado: 'completado',
          } as any;
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue(alreadyClosed);
          jest.spyOn(identificationDocumentService, 'update').mockResolvedValue(alreadyClosed);
          await expect(
            identificationDocumentService.completeTreatment(61, { operacion_tratamiento: 'R4' })
          ).resolves.toEqual(alreadyClosed);
          await expect(
            identificationDocumentService.completeTreatment(61, { operacion_tratamiento: 'R13' })
          ).rejects.toThrow('no puede sobrescribirse');

          // 2b. Rectificación de notas en DI cerrado (N08)
          const updateSpy = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({
            ...alreadyClosed,
            notas: 'PRUEBA-RECTIFICACION-02',
            descripcion_tratamiento: 'PRUEBA-RECTIFICACION-02',
          });
          const rectResult = await identificationDocumentService.completeTreatment(61, {
            operacion_tratamiento: 'R4',
            notas: 'PRUEBA-RECTIFICACION-02',
          });
          expect(rectResult.notas).toBe('PRUEBA-RECTIFICACION-02');
          expect(updateSpy).toHaveBeenCalledWith(
            61,
            expect.objectContaining({
              notas: 'PRUEBA-RECTIFICACION-02',
              descripcion_tratamiento: 'PRUEBA-RECTIFICACION-02',
            })
          );

          // 3. Bloqueo D01 cuando DI es sin-notificacion
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 62,
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'R13',
            tipo_notificacion: 'sin-notificacion',
          } as any);
          await expect(
            identificationDocumentService.completeTreatment(62, { operacion_tratamiento: 'D01' })
          ).rejects.toThrow('requieren Notificación Previa');

          // 4. Bloqueo de operación no autorizada en autorización ambiental del gestor (con-notificacion-previa)
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 63,
            user_id: 'user-1',
            codigo_ler: '17 04 05',
            gestor_cif: 'B11111111',
            operacion_tratamiento: 'R13',
            tipo_notificacion: 'con-notificacion-previa',
          } as any);
          mockSupabase.from.mockImplementation((table: string) => {
            if (table === 'companies') {
              return {
                select: jest.fn().mockReturnValue({
                  eq: jest.fn().mockResolvedValue({ data: [{ id: 88, cif: 'B11111111' }], error: null }),
                }),
              };
            }
            if (table === 'environmental_authorizations') {
              return {
                select: jest.fn().mockReturnValue({
                  eq: jest.fn().mockReturnValue({
                    eq: jest.fn().mockReturnValue({
                      eq: jest.fn().mockResolvedValue({
                        data: [{
                          id: 1,
                          activo: true,
                          es_indefinida: true,
                          waste_codes: [{ codigo_ler: '17 04 05', operaciones_tratamiento: ['R04', 'R13'] }],
                        }],
                        error: null,
                      }),
                    }),
                  }),
                }),
              };
            }
            return {};
          });

          await expect(
            identificationDocumentService.completeTreatment(63, { operacion_tratamiento: 'D01' })
          ).rejects.toThrow('solo contempla R04, R13');

          // 5. Permitir R04 autorizado conservando R13 como prevista
          const spyUpd = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({
            id: 63,
            operacion_tratamiento: 'R13',
            operacion_tratamiento_ejecutada: 'R04',
            estado_traslado: 'tratado',
            estado: 'completado',
          } as any);

          await identificationDocumentService.completeTreatment(63, {
            operacion_tratamiento: 'R4',
            fecha_tratamiento: '2026-11-10T12:40',
          });
          expect(spyUpd).toHaveBeenCalledWith(63, expect.objectContaining({
            operacion_tratamiento: 'R13',
            operacion_tratamiento_ejecutada: 'R04',
          }));
          spyUpd.mockRestore();
        });

        it('debe cubrir validación de fecha inválida/vacía, D01 en salida, contrato sin operación amparada y autorización caducada', async () => {
          mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
          const { normalizeLocalDateTimeToIso, normalizeOperationCode } = await import('../identificationDocumentService');
          expect(normalizeOperationCode(null)).toBe('');
          expect(normalizeOperationCode('custom')).toBe('CUSTOM');
          expect(normalizeLocalDateTimeToIso(null)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
          expect(normalizeLocalDateTimeToIso('fecha-invalida')).toMatch(/^\d{4}-\d{2}-\d{2}T/);

          // Salida con D01 sin notificación previa
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 70,
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'D01',
            tipo_notificacion: 'sin-notificacion',
          } as any);
          await expect(
            identificationDocumentService.recordDeparture(70, {
              fecha_salida: '2026-11-10T12:40',
              contrato_externo_referencia: 'EXT-1',
              supuesto_excepcion_contrato: 'Operación exenta',
            })
          ).rejects.toThrow('exige Notificación Previa');

          // Autorización caducada en completeTreatment y bloqueo contractual
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 71,
            user_id: 'user-1',
            codigo_ler: '17 04 05',
            operacion_tratamiento: 'R13',
            tipo_notificacion: 'con-notificacion-previa',
            contract_id: 9,
            contract: {
              id: 9,
              numero_contrato: 'CT-9',
              gestor_company_id: 20,
              operaciones_tratamiento: ['R13'],
              contract_waste_codes: [],
            },
          } as any);

          mockSupabase.from.mockImplementation((table: string) => {
            if (table === 'contract_waste_codes') {
              return { select: jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ data: [], error: null }) }) };
            }
            return {};
          });
          await expect(
            identificationDocumentService.completeTreatment(71, { operacion_tratamiento: 'R04' })
          ).rejects.toThrow('no está amparada por el contrato');
        });

        it('debe exigir NT en residuos peligrosos (*), LER 20 03 01 y R01 (Art. 3.2 RD 553/2020) y soportar R14/R15/R1201', async () => {
          mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
          const { normalizeOperationCode } = await import('../identificationDocumentService');
          expect(normalizeOperationCode('R4')).toBe('R04');
          expect(normalizeOperationCode('R14')).toBe('R14');
          expect(normalizeOperationCode('R1201')).toBe('R1201');

          // Residuo peligroso (*) sin NT en salida
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 80,
            codigo_ler: '15 01 10*',
            operacion_tratamiento: 'R13',
            tipo_notificacion: 'sin-notificacion',
          } as any);
          await expect(
            identificationDocumentService.recordDeparture(80, {
              fecha_salida: '2026-11-10T12:40',
              contrato_externo_referencia: 'EXT-1',
              supuesto_excepcion_contrato: 'Operación exenta',
            })
          ).rejects.toThrow('exige Notificación Previa');

          // LER 20 03 01 sin NT en salida
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 81,
            codigo_ler: '20 03 01',
            operacion_tratamiento: 'R13',
            tipo_notificacion: 'sin-notificacion',
          } as any);
          await expect(
            identificationDocumentService.recordDeparture(81, {
              fecha_salida: '2026-11-10T12:40',
              contrato_externo_referencia: 'EXT-1',
              supuesto_excepcion_contrato: 'Operación exenta',
            })
          ).rejects.toThrow('exige Notificación Previa');

          // R01 sin NT en salida
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 82,
            codigo_ler: '15 01 01',
            operacion_tratamiento: 'R01',
            tipo_notificacion: 'sin-notificacion',
          } as any);
          await expect(
            identificationDocumentService.recordDeparture(82, {
              fecha_salida: '2026-11-10T12:40',
              contrato_externo_referencia: 'EXT-1',
              supuesto_excepcion_contrato: 'Operación exenta',
            })
          ).rejects.toThrow('exige Notificación Previa');

          // Peligroso sin NT en completeTreatment
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 83,
            codigo_ler: '15 01 10*',
            peligrosidad: 'peligroso',
            operacion_tratamiento: 'R13',
            tipo_notificacion: 'sin-notificacion',
          } as any);
          await expect(
            identificationDocumentService.completeTreatment(83, { operacion_tratamiento: 'R13' })
          ).rejects.toThrow('requieren Notificación Previa');

          // Soportar R14 y subcódigo R1201 en cierre de tratamiento
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 84,
            codigo_ler: '15 01 01',
            operacion_tratamiento: 'R14',
            tipo_notificacion: 'sin-notificacion',
          } as any);
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockImplementation(
            async (_id, payload) => ({ id: 84, ...payload } as any)
          );
          const resR14 = await identificationDocumentService.completeTreatment(84, { operacion_tratamiento: 'R14' });
          expect(resR14.operacion_tratamiento_ejecutada).toBe('R14');

          const resSub = await identificationDocumentService.completeTreatment(84, { operacion_tratamiento: 'R1201' });
          expect(resSub.operacion_tratamiento_ejecutada).toBe('R1201');
          spyUpdate.mockRestore();
        });

        it('INC02: bloquea salida peligrosa con NT en borrador, futura, caducada o inexistente y permite NT aceptada vigente', async () => {
          const { validatePriorNotificationForDeparture } = await import('../identificationDocumentService');
          const baseDangerDoc = {
            id: 164,
            company_id: 1,
            user_id: 'user-1',
            codigo_ler: '15 01 10*',
            peligrosidad: 'peligroso' as const,
            operacion_tratamiento: 'R13',
            tipo_notificacion: 'con-notificacion-previa' as const,
            numero_notificacion: 'NT10410000000020260000001',
          };

          const mockNtLookup = (ntData: any) => {
            mockSupabase.from.mockImplementation((table: string) => {
              if (table === 'prior_notifications') {
                const chain: any = {
                  select: jest.fn().mockReturnThis(),
                  eq: jest.fn().mockReturnThis(),
                  maybeSingle: jest.fn().mockResolvedValue({ data: ntData, error: null }),
                };
                return chain;
              }
              return { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }) };
            });
          };

          // 1. Sin código ni ID de NT
          await expect(
            validatePriorNotificationForDeparture({ ...baseDangerDoc, numero_notificacion: '' }, 'user-1', '2026-11-23T16:18:00Z')
          ).rejects.toThrow('falta una Notificación Previa (NT) acreditada');

          // 2. Código manual inexistente / ajeno al tenant
          mockNtLookup(null);
          await expect(
            validatePriorNotificationForDeparture(baseDangerDoc, 'user-1', '2026-11-23T16:18:00Z')
          ).rejects.toThrow('no existe o no pertenece a tu organización');

          // 3. NT en estado borrador (caso real DI 164 / NT 16)
          mockNtLookup({
            id: 16,
            numero_notificacion: 'NT10410000000020260000001',
            estado: 'borrador',
            fecha_inicio: '2026-12-03',
            fecha_fin: '2027-12-03',
          });
          await expect(
            validatePriorNotificationForDeparture(baseDangerDoc, 'user-1', '2026-11-23T16:18:00Z')
          ).rejects.toThrow("está en estado 'borrador'");

          // 4. NT aceptada pero con fecha de vigencia futura (03/12/2026 > 23/11/2026)
          mockNtLookup({
            id: 16,
            numero_notificacion: 'NT10410000000020260000001',
            estado: 'aceptada',
            fecha_inicio: '2026-12-03',
            fecha_fin: '2027-12-03',
          });
          await expect(
            validatePriorNotificationForDeparture(baseDangerDoc, 'user-1', '2026-11-23T16:18:00Z')
          ).rejects.toThrow('no inicia su vigencia hasta el 2026-12-03');

          // 5. NT caducada
          mockNtLookup({
            id: 16,
            numero_notificacion: 'NT10410000000020260000001',
            estado: 'aceptada',
            fecha_inicio: '2025-01-01',
            fecha_fin: '2026-01-01',
          });
          await expect(
            validatePriorNotificationForDeparture(baseDangerDoc, 'user-1', '2026-11-23T16:18:00Z')
          ).rejects.toThrow('caducó el 2026-01-01');

          // 6. NT aceptada y vigente en la fecha de salida -> pasa
          mockNtLookup({
            id: 16,
            numero_notificacion: 'NT10410000000020260000001',
            estado: 'aceptada',
            fecha_inicio: '2026-11-01',
            fecha_fin: '2027-11-01',
          });
          await expect(
            validatePriorNotificationForDeparture(baseDangerDoc, 'user-1', '2026-11-23T16:18:00Z')
          ).resolves.toBeUndefined();

          // 7. Búsqueda por prior_notification_id sin company_id (fallback user_id) y enviada_sira -> pasa
          mockNtLookup({
            id: 17,
            numero_notificacion: 'NT10410000000020260000002',
            estado: 'enviada_sira',
            fecha_inicio: '2026-11-01',
            fecha_fin: '2027-11-01',
          });
          await expect(
            validatePriorNotificationForDeparture(
              { ...baseDangerDoc, company_id: undefined, prior_notification_id: 17, numero_notificacion: undefined },
              'user-1',
              '2026-11-23T16:18:00Z'
            )
          ).resolves.toBeUndefined();
        });
      });

      describe('getStats', () => {
        it('debe calcular métricas y totales agrupados por estado de traslado', async () => {
          const mockDocs: any[] = [
            { id: 1, estado_traslado: 'borrador' },
            { id: 2, estado_traslado: null },
            { id: 3, estado_traslado: 'en_transito' },
            { id: 4, estado_traslado: 'recepcionado' },
            { id: 5, estado_traslado: 'aceptado' },
            { id: 6, estado_traslado: 'rechazado_parcial' },
            { id: 7, estado_traslado: 'rechazado_total' },
            { id: 8, estado_traslado: 'tratado' },
          ];

          jest.spyOn(identificationDocumentService, 'getAll').mockResolvedValue(mockDocs);

          const stats = await identificationDocumentService.getStats();

          expect(stats.total).toBe(8);
          expect(stats.borradores).toBe(2);
          expect(stats.enTransito).toBe(1);
          expect(stats.recepcionados).toBe(1);
          expect(stats.aceptados).toBe(1);
          expect(stats.incidencias).toBe(2);
          expect(stats.tratados).toBe(1);
        });
      });

      describe('validación de fechas recogida/entrega', () => {
        it('rechaza crear o actualizar un DI si fecha_entrega es anterior a fecha_recogida', async () => {
          mockSupabase.auth.getUser.mockResolvedValue({
            data: { user: { id: 'user-1' } },
          });

          await expect(
            identificationDocumentService.create({
              company_id: 1,
              fecha_documento: '2026-11-21',
              fecha_recogida: '2026-11-25',
              fecha_entrega: '2026-11-20',
              codigo_ler: '15 01 01',
            })
          ).rejects.toThrow('La fecha de entrega no puede ser anterior a la fecha de recogida.');

          await expect(
            identificationDocumentService.update(1, {
              fecha_recogida: '2026-11-25',
              fecha_entrega: '2026-11-20',
            })
          ).rejects.toThrow('La fecha de entrega no puede ser anterior a la fecha de recogida.');
        });
      });

      describe('getTrackingStatusMeta', () => {
        it.each([
          ['borrador', 'Borrador / Registrado', 'light', 1],
          ['en_transito', 'En Tránsito', 'info', 2],
          ['recepcionado', 'Recepcionado en Báscula', 'warning', 3],
          ['aceptado', 'Aceptado por Gestor', 'success', 4],
          ['rechazado_parcial', 'Aceptado Parcial / Rechazo', 'warning', 4],
          ['rechazado_total', 'Rechazo Total en Destino', 'error', 4],
          ['tratado', 'Tratado y Cerrado', 'success', 5],
        ])('debe devolver metadatos correctos para estado %s', (estado, label, color, step) => {
          const meta = getTrackingStatusMeta({
            estado_traslado: estado as any,
            cantidad: 100,
            peso_destino_kg: 100,
          } as IdentificationDocument);

          expect(meta.label).toBe(label);
          expect(meta.badgeColor).toBe(color);
          expect(meta.step).toBe(step);
          expect(meta.hasDiscrepancy).toBe(false);
        });

        it('debe alertar discrepancia cuando la diferencia de peso supera el 5% o 200 kg', () => {
          const meta = getTrackingStatusMeta({
            estado_traslado: 'recepcionado',
            peso_origen_kg: 1000,
            peso_destino_kg: 850, // 15% de diferencia (> 5%)
            diferencia_peso_kg: -150,
            porcentaje_discrepancia: -15,
          } as IdentificationDocument);

          expect(meta.hasDiscrepancy).toBe(true);
          expect(meta.discrepancyMessage).toContain('Discrepancia de peso');

          // Caso de diferencia absoluta > 200 kg con porcentaje <= 5%
          const metaLarge = getTrackingStatusMeta({
            estado_traslado: 'recepcionado',
            peso_origen_kg: 10000,
            peso_destino_kg: 9750, // diff = 250 kg (> 200), pct = 2.5% (<= 5%)
            diferencia_peso_kg: 250,
            porcentaje_discrepancia: 2.5,
          } as IdentificationDocument);
          expect(metaLarge.hasDiscrepancy).toBe(true);

          // Caso sin pesoDestino definido o sin pesoOrigen
          const metaNoDestino = getTrackingStatusMeta({
            estado_traslado: 'en_transito',
            cantidad: 0,
          } as IdentificationDocument);
          expect(metaNoDestino.hasDiscrepancy).toBe(false);

          // Estado no contemplado usa default 'borrador'
          const metaDefault = getTrackingStatusMeta({
            estado_traslado: 'desconocido' as any,
            cantidad: 50,
          } as IdentificationDocument);
          expect(metaDefault.key).toBe('borrador');
        });

        it('signDocument no debe modificar datos si se pasa un rol desconocido', async () => {
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 1 } as any);

          await identificationDocumentService.signDocument(1, 'otro_rol' as any);

          expect(spyUpdate).toHaveBeenCalledWith(1, {});
          spyUpdate.mockRestore();
        });
      });

      describe('Justificación de discrepancias de báscula', () => {
        const baseDoc = {
          id: 117,
          company_id: 5,
          estado_traslado: 'aceptado',
          peso_origen_kg: 3,
          peso_destino_kg: 2.5,
          diferencia_peso_kg: -0.5,
          porcentaje_discrepancia: -16.67,
        } as any;
        const validPayload = { causa: 'merma_humedad' as const, texto: 'Merma por escurrido del residuo húmedo en planta.' };

        beforeEach(() => {
          mockSupabase.auth.getUser.mockResolvedValue({
            data: { user: { id: 'user-123', email: 'gestor@example.com', user_metadata: {} } },
          });
          mockSupabase.from.mockReturnValue({
            insert: jest.fn().mockReturnThis(),
            select: jest.fn().mockReturnThis(),
            single: jest.fn().mockResolvedValue({ data: {}, error: null }),
          });
        });

        afterEach(() => {
          jest.restoreAllMocks();
        });

        it('getTrackingStatusMeta marca la discrepancia como justificada solo si hay texto', () => {
          expect(getTrackingStatusMeta(baseDoc).isDiscrepancyJustified).toBe(false);
          expect(getTrackingStatusMeta({ ...baseDoc, justificacion_discrepancia: '   ' }).isDiscrepancyJustified).toBe(false);
          const meta = getTrackingStatusMeta({ ...baseDoc, justificacion_discrepancia: validPayload.texto });
          expect(meta.hasDiscrepancy).toBe(true);
          expect(meta.isDiscrepancyJustified).toBe(true);
          // Sin discrepancia nunca se considera justificada
          expect(getTrackingStatusMeta({ ...baseDoc, peso_destino_kg: 3, justificacion_discrepancia: 'x' }).isDiscrepancyJustified).toBe(false);
        });

        it('justifyDiscrepancy guarda causa, texto, autoría y fecha', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue(baseDoc);
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ ...baseDoc } as any);

          await identificationDocumentService.justifyDiscrepancy(117, { ...validPayload, texto: `  ${validPayload.texto}  ` });

          expect(spyUpdate).toHaveBeenCalledWith(117, expect.objectContaining({
            causa_discrepancia: 'merma_humedad',
            justificacion_discrepancia: validPayload.texto,
            justificacion_discrepancia_by: 'user-123',
            justificacion_discrepancia_by_nombre: 'gestor@example.com',
            justificacion_discrepancia_at: expect.any(String),
          }));
          expect(mockSupabase.from).toHaveBeenCalledWith('audit_logs');
        });

        it('justifyDiscrepancy usa el nombre completo del usuario si existe', async () => {
          mockSupabase.auth.getUser.mockResolvedValue({
            data: { user: { id: 'user-123', email: 'g@example.com', user_metadata: { full_name: 'Ana Gestora' } } },
          });
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue(baseDoc);
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ ...baseDoc } as any);

          await identificationDocumentService.justifyDiscrepancy(117, validPayload);

          expect(spyUpdate).toHaveBeenCalledWith(117, expect.objectContaining({ justificacion_discrepancia_by_nombre: 'Ana Gestora' }));
        });

        it('justifyDiscrepancy permite añadir la justificación en un DI cerrado sin justificar', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({ ...baseDoc, estado_traslado: 'tratado' });
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ ...baseDoc } as any);

          await identificationDocumentService.justifyDiscrepancy(117, validPayload);
          expect(spyUpdate).toHaveBeenCalled();
        });

        it('justifyDiscrepancy permite editar si el DI no está cerrado', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({ ...baseDoc, justificacion_discrepancia: 'Texto previo suficientemente largo' });
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ ...baseDoc } as any);

          await identificationDocumentService.justifyDiscrepancy(117, validPayload);
          expect(spyUpdate).toHaveBeenCalled();
        });

        it('justifyDiscrepancy impide modificar una justificación en un DI cerrado', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            ...baseDoc,
            estado_traslado: 'tratado',
            justificacion_discrepancia: 'Texto previo suficientemente largo',
          });
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update');

          await expect(identificationDocumentService.justifyDiscrepancy(117, validPayload)).rejects.toThrow('no puede modificarse');
          expect(spyUpdate).not.toHaveBeenCalled();
        });

        it('justifyDiscrepancy rechaza DIs sin discrepancia', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({ ...baseDoc, peso_destino_kg: 3 });
          await expect(identificationDocumentService.justifyDiscrepancy(117, validPayload)).rejects.toThrow('no presenta una discrepancia');
        });

        it('justifyDiscrepancy valida el contenido de la justificación', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue(baseDoc);
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update');
          await expect(identificationDocumentService.justifyDiscrepancy(117, { causa: 'otro', texto: 'corto' })).rejects.toThrow('al menos 20');
          expect(spyUpdate).not.toHaveBeenCalled();
        });

        it('justifyDiscrepancy exige usuario autenticado', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue(baseDoc);
          mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null } });
          await expect(identificationDocumentService.justifyDiscrepancy(117, validPayload)).rejects.toThrow('Usuario no autenticado');
        });

        it('recordReception guarda la justificación si hay discrepancia y se aporta', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({ id: 117, peso_origen_kg: 3 } as any);
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 117, estado_traslado: 'aceptado' } as any);

          await identificationDocumentService.recordReception(117, {
            fecha_llegada_destino: '2026-11-12T13:35:00Z',
            peso_destino_kg: 2.5,
            resultado_recepcion: 'aceptado',
            causa_discrepancia: 'merma_humedad',
            justificacion_discrepancia: validPayload.texto,
          });

          const sent = spyUpdate.mock.calls[0][1];
          expect(sent).toEqual(expect.objectContaining({
            causa_discrepancia: 'merma_humedad',
            justificacion_discrepancia: validPayload.texto,
            justificacion_discrepancia_by: 'user-123',
          }));
        });

        it('recordReception ignora la justificación si no hay discrepancia', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({ id: 117, peso_origen_kg: 1000 } as any);
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({ id: 117, estado_traslado: 'aceptado' } as any);

          await identificationDocumentService.recordReception(117, {
            fecha_llegada_destino: '2026-11-12T13:35:00Z',
            peso_destino_kg: 990,
            resultado_recepcion: 'aceptado',
            causa_discrepancia: 'otro',
            justificacion_discrepancia: validPayload.texto,
          });

          const sent = spyUpdate.mock.calls[0][1];
          expect(sent).not.toHaveProperty('justificacion_discrepancia');
          expect(sent).not.toHaveProperty('causa_discrepancia');
        });

        it('recordReception rechaza una justificación incompleta', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({ id: 117, peso_origen_kg: 3 } as any);
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update');

          await expect(identificationDocumentService.recordReception(117, {
            fecha_llegada_destino: '2026-11-12T13:35:00Z',
            peso_destino_kg: 2.5,
            resultado_recepcion: 'aceptado',
            justificacion_discrepancia: validPayload.texto,
          })).rejects.toThrow('causa válida');
          expect(spyUpdate).not.toHaveBeenCalled();
        });
      });

      describe('Firma pública por token (getBySigningToken y signDocumentByToken)', () => {
        const mockPublicDI = {
          id: 205,
          company_id: 9,
          numero_documento: '410001234520260000001',
          signing_token: 'uuid-di-token-123',
        } as any;

        it('getBySigningToken debe invocar la RPC get_di_by_signing_token y devolver el DI', async () => {
          mockSupabase.rpc.mockResolvedValue({ data: mockPublicDI, error: null });

          const res = await identificationDocumentService.getBySigningToken('uuid-di-token-123');

          expect(mockSupabase.rpc).toHaveBeenCalledWith('get_di_by_signing_token', {
            p_token: 'uuid-di-token-123',
          });
          expect(res).toEqual(mockPublicDI);
        });

        it('getBySigningToken debe retornar null inmediatamente si el token está vacío', async () => {
          const res = await identificationDocumentService.getBySigningToken('   ');
          expect(res).toBeNull();
        });

        it('getBySigningToken debe realizar fallback a consulta directa si la RPC falla con código 42883', async () => {
          mockSupabase.rpc.mockResolvedValueOnce({
            data: null,
            error: { code: '42883', message: 'function get_di_by_signing_token does not exist' },
          });

          const maybeSingleMock = jest.fn().mockResolvedValue({ data: mockPublicDI, error: null });
          const eqMock = jest.fn().mockReturnValue({ maybeSingle: maybeSingleMock });
          const selectMock = jest.fn().mockReturnValue({ eq: eqMock });
          mockSupabase.from.mockReturnValueOnce({ select: selectMock });

          const res = await identificationDocumentService.getBySigningToken('uuid-fallback-token');
          expect(res).toEqual(mockPublicDI);
          expect(eqMock).toHaveBeenCalledWith('signing_token', 'uuid-fallback-token');
        });

        it('getBySigningToken debe devolver null cuando la RPC devuelve null', async () => {
          mockSupabase.rpc.mockResolvedValue({ data: null, error: null });

          const res = await identificationDocumentService.getBySigningToken('token-inexistente');
          expect(res).toBeNull();
        });

        it('getBySigningToken debe lanzar error descriptivo si falla la RPC', async () => {
          mockSupabase.rpc.mockResolvedValue({ data: null, error: { message: 'RPC timeout' } });

          await expect(
            identificationDocumentService.getBySigningToken('uuid-di-token-123')
          ).rejects.toThrow('Error al obtener DI por token: RPC timeout');
        });

        it('signDocumentByToken debe subir la imagen, llamar a sign_di_by_signing_token y registrar auditoría', async () => {
          mockSupabase.rpc
            .mockResolvedValueOnce({ data: mockPublicDI, error: null })
            .mockResolvedValueOnce({
              data: { ...mockPublicDI, firmado_transportista: true },
              error: null,
            });
          mockStorageFrom.upload.mockResolvedValue({ error: null });
          mockStorageFrom.getPublicUrl.mockReturnValue({
            data: { publicUrl: 'https://storage/sig-trans.png' },
          });

          const res = await identificationDocumentService.signDocumentByToken(
            'uuid-di-token-123',
            'transportista',
            'data:image/png;base64,iVBORw0KGgo=',
            { nombre: 'Juan Conductor', dni: '12345678Z' }
          );

          expect(mockSupabase.rpc).toHaveBeenNthCalledWith(1, 'get_di_by_signing_token', {
            p_token: 'uuid-di-token-123',
          });
          expect(mockSupabase.rpc).toHaveBeenNthCalledWith(2, 'sign_di_by_signing_token', {
            p_token: 'uuid-di-token-123',
            p_role: 'transportista',
            p_signature_url: 'https://storage/sig-trans.png',
            p_signer_name: 'Juan Conductor',
            p_signer_dni: '12345678Z',
          });
          expect(res.firmado_transportista).toBe(true);
        });

        it('signDocumentByToken debe lanzar error si el token no corresponde a ningún DI', async () => {
          mockSupabase.rpc.mockResolvedValueOnce({ data: null, error: null });

          await expect(
            identificationDocumentService.signDocumentByToken(
              'token-invalido',
              'productor',
              'data:image/png;base64,iVBORw0KGgo='
            )
          ).rejects.toThrow('Documento de Identificación no encontrado o token inválido');
        });

        it('signDocumentByToken debe lanzar error si la RPC sign_di_by_signing_token devuelve error', async () => {
          mockSupabase.rpc
            .mockResolvedValueOnce({ data: mockPublicDI, error: null })
            .mockResolvedValueOnce({
              data: null,
              error: { message: 'El Documento de Identificación ya fue firmado por este rol' },
            });
          mockStorageFrom.upload.mockResolvedValue({ error: null });
          mockStorageFrom.getPublicUrl.mockReturnValue({
            data: { publicUrl: 'https://storage/sig-prod.png' },
          });

          await expect(
            identificationDocumentService.signDocumentByToken(
              'uuid-di-token-123',
              'productor',
              'data:image/png;base64,iVBORw0KGgo='
            )
          ).rejects.toThrow('Error al registrar firma pública del DI: El Documento de Identificación ya fue firmado por este rol');
        });

        it('signDocumentByToken debe rechazar si el rol ya firmó el documento previamente', async () => {
          // Productor ya firmado
          mockSupabase.rpc.mockResolvedValueOnce({
            data: { ...mockPublicDI, firmado_productor: true, firma_productor_url: 'https://sig' },
            error: null,
          });
          await expect(
            identificationDocumentService.signDocumentByToken('uuid-di-token-123', 'productor', 'sig')
          ).rejects.toThrow('La parte Productor ya ha firmado este documento');

          // Transportista ya firmado
          mockSupabase.rpc.mockResolvedValueOnce({
            data: { ...mockPublicDI, firmado_transportista: true, firma_transportista_url: 'https://sig' },
            error: null,
          });
          await expect(
            identificationDocumentService.signDocumentByToken('uuid-di-token-123', 'transportista', 'sig')
          ).rejects.toThrow('La parte Transportista ya ha firmado este documento');

          // Gestor ya firmado
          mockSupabase.rpc.mockResolvedValueOnce({
            data: { ...mockPublicDI, firmado_gestor: true, firma_gestor_url: 'https://sig' },
            error: null,
          });
          await expect(
            identificationDocumentService.signDocumentByToken('uuid-di-token-123', 'gestor', 'sig')
          ).rejects.toThrow('La parte Gestor ya ha firmado este documento');
        });

        it('signDocumentByToken debe utilizar fallback a Data URI si el upload en Storage falla', async () => {
          mockSupabase.rpc
            .mockResolvedValueOnce({ data: mockPublicDI, error: null })
            .mockResolvedValueOnce({
              data: { ...mockPublicDI, firmado_productor: true },
              error: null,
            });
          mockStorageFrom.upload.mockRejectedValueOnce(new Error('Storage RLS row security violation'));

          const res = await identificationDocumentService.signDocumentByToken(
            'uuid-di-token-123',
            'productor',
            'iVBORw0KGgoAAAANSUhEUg=='
          );

          expect(mockSupabase.rpc).toHaveBeenNthCalledWith(2, 'sign_di_by_signing_token', expect.objectContaining({
            p_signature_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
          }));
          expect(res.firmado_productor).toBe(true);
        });

        it('signDocumentByToken debe ejecutar fallback directo de tabla si la RPC no retorna datos', async () => {
          mockSupabase.rpc
            .mockResolvedValueOnce({ data: mockPublicDI, error: null })
            .mockResolvedValueOnce({
              data: null,
              error: { message: 'function sign_di_by_signing_token does not exist', code: '42883' },
            });

          const singleMock = jest.fn().mockResolvedValue({
            data: { ...mockPublicDI, firmado_gestor: true, nombre_gestor: 'Gestor Test' },
            error: null,
          });
          const selectMock = jest.fn().mockReturnValue({ single: singleMock });
          const eqMock = jest.fn().mockReturnValue({ select: selectMock });
          const updateMock = jest.fn().mockReturnValue({ eq: eqMock });
          mockSupabase.from.mockReturnValue({ update: updateMock });

          const res = await identificationDocumentService.signDocumentByToken(
            'uuid-di-token-123',
            'gestor',
            'data:image/png;base64,xyz',
            { nombre: 'Gestor Test', dni: '99887766A' }
          );

          expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({
            firmado_gestor: true,
            nombre_gestor: 'Gestor Test',
            dni_gestor: '99887766A',
          }));
          expect(res.firmado_gestor).toBe(true);
        });

        it('signDocumentByToken debe lanzar error si el fallback directo de tabla también falla', async () => {
          mockSupabase.rpc
            .mockResolvedValueOnce({ data: mockPublicDI, error: null })
            .mockResolvedValueOnce({
              data: null,
              error: { message: 'function does not exist', code: '42883' },
            });

          const singleMock = jest.fn().mockResolvedValue({
            data: null,
            error: { message: 'Direct update failed' },
          });
          const selectMock = jest.fn().mockReturnValue({ single: singleMock });
          const eqMock = jest.fn().mockReturnValue({ select: selectMock });
          const updateMock = jest.fn().mockReturnValue({ eq: eqMock });
          mockSupabase.from.mockReturnValue({ update: updateMock });

          await expect(
            identificationDocumentService.signDocumentByToken('uuid-di-token-123', 'productor', 'sig')
          ).rejects.toThrow('Error al registrar firma pública del DI: Direct update failed');
        });

        it('resolveOriginWeightKg, assertActorAllowedForDIAction y getTrackingStatusMeta cubren unidades m3/litros, guardas de rol y pendiente-firma', async () => {
          const { resolveOriginWeightKg, assertActorAllowedForDIAction } = await import('../identificationDocumentService');

          expect(resolveOriginWeightKg({ cantidad: 2, unidad: 'm3', densidad_justificada_kg_m3: 500 } as any)).toBe(1000);
          expect(resolveOriginWeightKg({ cantidad: 2, unidad: 'm3' } as any)).toBe(0);
          expect(resolveOriginWeightKg({ cantidad: 100, unidad: 'litros', densidad_justificada_kg_m3: 800 } as any)).toBe(80);
          expect(resolveOriginWeightKg({ cantidad: 100, unidad: 'litros' } as any)).toBe(0);

          await expect(
            assertActorAllowedForDIAction(
              { id: 1, transportista_company_id: 50, gestor_company_id: 60, company_id: 70 },
              'reception',
              { id: 50, tipo_empresa: 'transportista', perfil_operativo: 'transportista' }
            )
          ).rejects.toThrow('Acceso denegado (RD 553/2020)');

          await expect(
            assertActorAllowedForDIAction(
              { id: 1, transportista_cif: 'B111', gestor_cif: 'B222', productor_cif: 'B333' },
              'sign_gestor',
              { id: 50, cif: 'B111', roles: [] }
            )
          ).rejects.toThrow('solo está autorizado para firmar en calidad de Transportista');

          const metaPending = getTrackingStatusMeta({
            estado_traslado: 'tratado',
            firmado_productor: false,
            cantidad: 100,
            peso_destino_kg: 100,
          } as any);
          expect(metaPending.label).toBe('Tratado (Pendiente Firma Productor)');
          expect(metaPending.badgeColor).toBe('warning');
        });

        it('signDocument como productor promueve DI tratado pendiente-firma a completado y bloquea estados inválidos', async () => {
          jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 99,
            estado: 'pendiente-firma',
            estado_traslado: 'tratado',
          } as any);
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockResolvedValue({
            id: 99,
            company_id: 1,
            estado: 'completado',
            firmado_productor: true,
          } as any);

          const res = await identificationDocumentService.signDocument(99, 'productor');
          expect(spyUpdate).toHaveBeenCalledWith(
            99,
            expect.objectContaining({ firmado_productor: true, estado: 'completado' })
          );
          expect(res.estado).toBe('completado');
          spyUpdate.mockRestore();
        });

        it('TR-01 / P27: create bloquea la emisión de DI por un perfil exclusivo Transportista (RD 553/2020)', async () => {
          mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'usr-trans-only' } } });
          const carrierCompany = {
            id: 77,
            user_id: 'usr-trans-only',
            tipo_empresa: 'transportista',
            perfil_operativo: 'transportista',
            roles: ['transportista'],
          };
          mockSupabase.from.mockReturnValueOnce({
            select: jest.fn().mockReturnValue({
              eq: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  maybeSingle: jest.fn().mockResolvedValue({ data: carrierCompany, error: null }),
                }),
                maybeSingle: jest.fn().mockResolvedValue({ data: carrierCompany, error: null }),
              }),
            }),
          });

          await expect(
            identificationDocumentService.create({
              codigo_ler: '15 01 03',
              cantidad: 1000,
              unidad: 'kg',
            })
          ).rejects.toThrow('Acceso denegado (RD 553/2020)');
        });

        it('rectifyDocument y parseDIRectificationHistory registran y extraen versiones inmutables de rectificación (P09 / X05)', async () => {
          const { parseDIRectificationHistory } = await import('../identificationDocumentService');
          expect(parseDIRectificationHistory(null)).toEqual([]);

          const spyGetById = jest.spyOn(identificationDocumentService, 'getById').mockResolvedValue({
            id: 162,
            company_id: 10,
            unidad: 'kg',
            cantidad: 1000,
            peso_origen_kg: 1000,
            peso_destino_kg: 980,
            numero_albaran_gestor: 'ALB-162',
            estado: 'completado',
            estado_traslado: 'aceptado',
            notas: 'Nota inicial',
          } as any);

          let capturedNotas = '';
          const spyUpdate = jest.spyOn(identificationDocumentService, 'update').mockImplementation(async (_id, fields) => {
            capturedNotas = fields.notas || '';
            return {
              id: 162,
              company_id: 10,
              estado: 'completado',
              estado_traslado: 'aceptado',
              ...fields,
            } as any;
          });

          await expect(
            identificationDocumentService.rectifyDocument(162, {
              motivo_rectificacion: 'corto',
            })
          ).rejects.toThrow('mínimo 10 caracteres');

          const updated = await identificationDocumentService.rectifyDocument(162, {
            cantidad: 1000,
            peso_destino_kg: 990,
            numero_albaran_gestor: 'ALB-162-R1',
            motivo_rectificacion: 'Corrección de pesada en ticket de báscula del gestor',
          });

          expect(updated.peso_destino_kg).toBe(990);
          expect(updated.diferencia_peso_kg).toBe(-10);
          const history = parseDIRectificationHistory(capturedNotas);
          expect(history).toHaveLength(1);
          expect(history[0].version).toBe(2);
          expect(history[0].motivo).toBe('Corrección de pesada en ticket de báscula del gestor');

          // Segunda rectificación en toneladas y sin notas iniciales ni peso_destino previo
          spyGetById.mockResolvedValueOnce({
            id: 163,
            company_id: 10,
            unidad: 'toneladas',
            cantidad: 1.5,
            estado: 'completado',
            estado_traslado: 'en_transito',
            notas: '',
          } as any);
          await identificationDocumentService.rectifyDocument(163, {
            cantidad: 2,
            motivo_rectificacion: 'Ajuste de toneladas declaradas en báscula de salida',
          });

          // Rechazo si DI está cancelado
          spyGetById.mockResolvedValueOnce({
            id: 164,
            estado: 'cancelado',
          } as any);
          await expect(
            identificationDocumentService.rectifyDocument(164, {
              motivo_rectificacion: 'Intento de rectificar un documento cancelado',
            })
          ).rejects.toThrow('No se puede rectificar un DI cancelado');

          spyGetById.mockRestore();
          spyUpdate.mockRestore();
        });
      });
    });
