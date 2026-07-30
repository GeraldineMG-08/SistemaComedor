'use strict';

const crypto = require('crypto');
const path = require('path');

const MAX_NOMBRE_ARCHIVO = 255;
const BUCKET_LOGICO = 'documentos';

const normalizarNombreArchivo = (nombre) => {
    const base = path.basename(String(nombre || 'documento.pdf'))
        .replace(/[\r\n\0]/g, '_')
        .replace(/[^\p{L}\p{N}._() -]/gu, '_')
        .trim();

    const sinExtension = base.replace(/\.pdf$/i, '').trim() || 'documento';
    return `${sinExtension.slice(0, MAX_NOMBRE_ARCHIVO - 4)}.pdf`;
};

const crearObjectKey = (tipo) => {
    const categoria = String(tipo || 'documentos')
        .replace(/[^a-z0-9_-]/gi, '') || 'documentos';

    return `${categoria}/${crypto.randomUUID()}.pdf`;
};

const insertarArchivoPdf = async (client, datos) => {
    if (!client || typeof client.query !== 'function') {
        throw new Error('Se requiere un cliente PostgreSQL transaccional.');
    }
    if (!Buffer.isBuffer(datos?.buffer) || datos.buffer.length === 0) {
        throw new Error('El contenido del PDF es inválido.');
    }
    if (!Number.isSafeInteger(Number(datos?.subidoPor)) || Number(datos.subidoPor) <= 0) {
        throw new Error('El usuario que carga el documento es inválido.');
    }

    const objectKey = crearObjectKey(datos.tipo);
    const resultado = await client.query(
        `
        INSERT INTO public.archivos (
            proveedor, bucket, object_key, nombre_original, mime_type,
            tamano_bytes, contenido, subido_por, activo
        )
        VALUES ('postgresql', $1, $2, $3, 'application/pdf', $4, $5, $6, TRUE)
        RETURNING id, nombre_original, mime_type, tamano_bytes, object_key
        `,
        [
            BUCKET_LOGICO,
            objectKey,
            normalizarNombreArchivo(datos.originalname),
            datos.buffer.length,
            datos.buffer,
            Number(datos.subidoPor)
        ]
    );

    return resultado.rows[0];
};

const desactivarArchivo = async (client, idArchivo) => {
    if (idArchivo === null || idArchivo === undefined) return;
    await client.query(
        'UPDATE public.archivos SET activo = FALSE WHERE id = $1',
        [idArchivo]
    );
};

module.exports = {
    normalizarNombreArchivo,
    crearObjectKey,
    insertarArchivoPdf,
    desactivarArchivo
};
