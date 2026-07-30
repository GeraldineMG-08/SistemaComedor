'use strict';

const express = require('express');
const multer = require('multer');
const path = require('path');

const pool = require('../config/db');

const {
    verificarToken
} = require('../middlewares/authMiddleware');

const router = express.Router();

/*
|--------------------------------------------------------------------------
| CONFIGURACIÓN GENERAL
|--------------------------------------------------------------------------
*/

const LIMITE_PDF_MB_POR_DEFECTO = 3;

const limiteConfigurado = Number(
    process.env.MAX_PDF_SIZE_MB
);

const MAX_PDF_SIZE_MB =
    Number.isFinite(limiteConfigurado) &&
    limiteConfigurado > 0
        ? limiteConfigurado
        : LIMITE_PDF_MB_POR_DEFECTO;

const MAX_PDF_SIZE_BYTES =
    Math.floor(MAX_PDF_SIZE_MB * 1024 * 1024);

const ROLES_VALIDOS = new Set([
    'becario',
    'asistenta_social',
    'nutricionista'
]);

/*
|--------------------------------------------------------------------------
| FUNCIONES AUXILIARES
|--------------------------------------------------------------------------
*/

/**
 * Convierte un valor en un entero positivo seguro.
 * Retorna null cuando el identificador es inválido.
 */
const obtenerIdValido = (valor) => {

    const id = Number(valor);

    if (
        !Number.isSafeInteger(id) ||
        id <= 0
    ) {
        return null;
    }

    return id;
};


/**
 * Limpia el nombre del documento para evitar:
 * - rutas incluidas en el nombre;
 * - saltos de línea;
 * - caracteres problemáticos en encabezados HTTP.
 */
const limpiarNombreArchivo = (nombre) => {

    const nombreBase = path.basename(
        nombre || 'documento.pdf'
    );

    const nombreLimpio = nombreBase
        .replace(/[\r\n\0]/g, '_')
        .replace(/["\\]/g, '_')
        .trim();

    return nombreLimpio || 'documento.pdf';
};


/**
 * Codifica el nombre para Content-Disposition.
 * Permite conservar nombres con tildes y caracteres UTF-8.
 */
const codificarNombreRFC5987 = (nombre) => {

    return encodeURIComponent(nombre)
        .replace(
            /['()*]/g,
            (caracter) =>
                `%${caracter
                    .charCodeAt(0)
                    .toString(16)
                    .toUpperCase()}`
        );
};


/**
 * Construye el encabezado Content-Disposition.
 *
 * tipo:
 * - inline: mostrar en navegador.
 * - attachment: descargar.
 */
const crearContentDisposition = (
    tipo,
    nombreOriginal
) => {

    const nombreLimpio =
        limpiarNombreArchivo(nombreOriginal);

    const nombreAscii = nombreLimpio
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, '_');

    const nombreUtf8 =
        codificarNombreRFC5987(nombreLimpio);

    return (
        `${tipo}; ` +
        `filename="${nombreAscii}"; ` +
        `filename*=UTF-8''${nombreUtf8}`
    );
};


/**
 * Comprobación básica del contenido.
 *
 * Un PDF normalmente contiene la cabecera %PDF-
 * dentro de sus primeros bytes.
 *
 * Esto no reemplaza un antivirus, pero evita aceptar
 * archivos simplemente renombrados como .pdf.
 */
const tieneFirmaPdf = (buffer) => {

    if (
        !Buffer.isBuffer(buffer) ||
        buffer.length < 5
    ) {
        return false;
    }

    const primerosBytes = buffer.subarray(
        0,
        Math.min(buffer.length, 1024)
    );

    return primerosBytes.includes(
        Buffer.from('%PDF-', 'ascii')
    );
};


/**
 * Comprueba que el JWT contenga un usuario válido.
 */
const validarUsuarioAutenticado = (
    req,
    res,
    next
) => {

    const idUsuario = obtenerIdValido(
        req.usuario?.id
    );

    const rol = req.usuario?.rol;

    if (
        !idUsuario ||
        !ROLES_VALIDOS.has(rol)
    ) {
        return res.status(403).json({
            ok: false,
            mensaje:
                'El token no contiene información válida del usuario.'
        });
    }

    /*
     * Normalizamos el ID para que las rutas siguientes
     * trabajen siempre con un número.
     */
    req.usuario.id = idUsuario;

    return next();
};


/*
|--------------------------------------------------------------------------
| CONFIGURACIÓN DE MULTER
|--------------------------------------------------------------------------
|
| El PDF se recibe en memoria.
| No se crea ninguna carpeta uploads.
|
*/

const almacenamiento = multer.memoryStorage();

const upload = multer({

    storage: almacenamiento,

    limits: {
        fileSize: MAX_PDF_SIZE_BYTES,
        files: 1,
        fields: 10,
        parts: 11
    },

    fileFilter: (req, file, callback) => {

        const extension = path
            .extname(file.originalname || '')
            .toLowerCase();

        const extensionValida =
            extension === '.pdf';

        const mimeValido =
            file.mimetype === 'application/pdf';

        if (
            !extensionValida ||
            !mimeValido
        ) {

            const error = new Error(
                'Solo se permiten documentos PDF.'
            );

            error.codigo =
                'FORMATO_PDF_INVALIDO';

            return callback(error);
        }

        return callback(null, true);
    }
});


/**
 * Ejecuta Multer y transforma sus errores
 * en respuestas JSON comprensibles.
 */
const recibirPdf = (
    req,
    res,
    next
) => {

    upload.single('archivo')(
        req,
        res,
        (error) => {

            if (!error) {
                return next();
            }

            if (
                error instanceof multer.MulterError
            ) {

                if (
                    error.code ===
                    'LIMIT_FILE_SIZE'
                ) {
                    return res.status(413).json({
                        ok: false,
                        mensaje:
                            `El PDF excede el límite permitido de ${MAX_PDF_SIZE_MB} MB.`
                    });
                }

                if (
                    error.code ===
                    'LIMIT_UNEXPECTED_FILE'
                ) {
                    return res.status(400).json({
                        ok: false,
                        mensaje:
                            'El campo del documento debe llamarse "archivo" y solo se permite un PDF.'
                    });
                }

                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'No fue posible procesar el documento enviado.',
                    detalle: error.code
                });
            }

            if (
                error.codigo ===
                'FORMATO_PDF_INVALIDO'
            ) {
                return res.status(415).json({
                    ok: false,
                    mensaje:
                        'Formato no admitido. Solo se permiten documentos PDF.'
                });
            }

            console.error(
                'Error procesando el PDF:',
                error
            );

            return res.status(400).json({
                ok: false,
                mensaje:
                    'El documento enviado no pudo ser procesado.'
            });
        }
    );
};


/*
|--------------------------------------------------------------------------
| CONSULTAS Y AUTORIZACIÓN DOCUMENTAL
|--------------------------------------------------------------------------
*/

/**
 * Recupera un documento activo.
 *
 * incluirContenido = false:
 * devuelve solamente metadatos.
 *
 * incluirContenido = true:
 * devuelve también el BYTEA.
 */
const obtenerDocumento = async (
    idArchivo,
    incluirContenido = false
) => {

    const campoContenido =
        incluirContenido
            ? ', contenido'
            : '';

    const resultado = await pool.query(
        `
        SELECT
            id,
            proveedor,
            nombre_original,
            mime_type,
            tamano_bytes,
            subido_por,
            fecha_subida,
            activo
            ${campoContenido}
        FROM public.archivos
        WHERE id = $1
          AND activo = TRUE
        LIMIT 1
        `,
        [idArchivo]
    );

    return resultado.rows[0] || null;
};


/**
 * Verifica si un documento está relacionado
 * con el becario autenticado.
 *
 * Se consideran:
 * - su ficha socioeconómica;
 * - su FUT;
 * - su sustento de justificación.
 */
const documentoPerteneceAlBecario =
    async (
        idArchivo,
        idUsuario
    ) => {

        const resultado = await pool.query(
            `
            SELECT (
                EXISTS (
                    SELECT 1
                    FROM public.fichas_socioeconomicas fs
                    INNER JOIN public.becarios b
                        ON b.id = fs.id_becario
                    WHERE fs.id_archivo = $1
                      AND b.id_usuario = $2
                )
                OR
                EXISTS (
                    SELECT 1
                    FROM public.justificaciones j
                    INNER JOIN public.registros_asistencia ra
                        ON ra.id =
                           j.id_registro_asistencia
                    INNER JOIN public.becarios b
                        ON b.id = ra.id_becario
                    WHERE (
                        j.id_archivo_fut = $1
                        OR
                        j.id_archivo_sustento = $1
                    )
                    AND b.id_usuario = $2
                )
            ) AS autorizado
            `,
            [
                idArchivo,
                idUsuario
            ]
        );

        return (
            resultado.rows[0]?.autorizado ===
            true
        );
    };

const documentoPerteneceARestriccion = async (idArchivo) => {
    const resultado = await pool.query(
        `SELECT EXISTS (
            SELECT 1 FROM public.restricciones_alimentarias
            WHERE id_archivo_sustento = $1
        ) AS autorizado`,
        [idArchivo]
    );
    return resultado.rows[0]?.autorizado === true;
};


/**
 * Reglas actuales de acceso:
 *
 * ASISTENTA SOCIAL:
 * - Puede visualizar todos los documentos activos.
 *
 * BECARIO:
 * - Puede visualizar documentos subidos por él.
 * - Puede visualizar documentos relacionados con
 *   su ficha o sus justificaciones.
 *
 * NUTRICIONISTA:
 * - Por ahora solo puede visualizar documentos
 *   subidos por su propia cuenta.
 * - Cuando se agregue id_archivo a restricciones
 *   alimentarias, se ampliará esta regla.
 */
const usuarioPuedeAcceder = async (
    documento,
    usuario
) => {

    if (
        usuario.rol ===
        'asistenta_social'
    ) {
        return true;
    }

    if (
        documento.subido_por !== null &&
        Number(documento.subido_por) ===
            Number(usuario.id)
    ) {
        return true;
    }

    if (
        usuario.rol === 'becario'
    ) {
        return documentoPerteneceAlBecario(
            Number(documento.id),
            Number(usuario.id)
        );
    }

    if (usuario.rol === 'nutricionista') {
        return documentoPerteneceARestriccion(Number(documento.id));
    }

    return false;
};


/**
 * Recupera un documento y valida el acceso.
 */
const obtenerDocumentoAutorizado =
    async (
        idArchivo,
        usuario,
        incluirContenido
    ) => {

        const documento =
            await obtenerDocumento(
                idArchivo,
                incluirContenido
            );

        if (!documento) {
            return {
                documento: null,
                estado: 404,
                mensaje:
                    'El documento solicitado no existe o no está disponible.'
            };
        }

        const autorizado =
            await usuarioPuedeAcceder(
                documento,
                usuario
            );

        if (!autorizado) {
            return {
                documento: null,
                estado: 403,
                mensaje:
                    'No tiene autorización para acceder a este documento.'
            };
        }

        return {
            documento,
            estado: 200,
            mensaje: null
        };
    };


/*
|--------------------------------------------------------------------------
| POST /api/documentos
|--------------------------------------------------------------------------
| Registra un PDF en PostgreSQL.
|
| Body:
| multipart/form-data
|
| Campo:
| archivo -> File
|
*/

router.post(
    '/',
    verificarToken,
    validarUsuarioAutenticado,
    recibirPdf,
    async (req, res) => {

        try {

            if (!req.file) {
                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'Debe seleccionar un documento PDF.'
                });
            }

            if (
                !tieneFirmaPdf(
                    req.file.buffer
                )
            ) {
                return res.status(415).json({
                    ok: false,
                    mensaje:
                        'El contenido enviado no corresponde a un PDF válido.'
                });
            }

            const nombreOriginal =
                limpiarNombreArchivo(
                    req.file.originalname
                );

            const resultado =
                await pool.query(
                    `
                    INSERT INTO public.archivos (
                        proveedor,
                        nombre_original,
                        mime_type,
                        tamano_bytes,
                        contenido,
                        subido_por
                    )
                    VALUES (
                        'postgresql',
                        $1,
                        $2,
                        $3,
                        $4,
                        $5
                    )
                    RETURNING
                        id,
                        nombre_original,
                        mime_type,
                        tamano_bytes,
                        subido_por,
                        fecha_subida,
                        activo
                    `,
                    [
                        nombreOriginal,
                        'application/pdf',
                        req.file.size,
                        req.file.buffer,
                        req.usuario.id
                    ]
                );

            const archivo =
                resultado.rows[0];

            return res.status(201).json({
                ok: true,
                mensaje:
                    'Documento registrado correctamente.',
                archivo: {
                    id: Number(archivo.id),
                    nombreOriginal:
                        archivo.nombre_original,
                    mimeType:
                        archivo.mime_type,
                    tamanoBytes:
                        Number(
                            archivo.tamano_bytes
                        ),
                    subidoPor:
                        archivo.subido_por,
                    fechaSubida:
                        archivo.fecha_subida,
                    activo:
                        archivo.activo
                }
            });

        } catch (error) {

            console.error(
                'Error registrando documento:',
                error
            );

            if (
                error.code === '23503'
            ) {
                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'El usuario relacionado con el documento no existe.'
                });
            }

            if (
                error.code === '23514'
            ) {
                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'El documento incumple las validaciones de tamaño o formato de la base de datos.'
                });
            }

            if (
                error.code === '23502'
            ) {
                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'Falta información obligatoria para registrar el documento.'
                });
            }

            if (
                error.code === '22001'
            ) {
                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'El nombre del documento es demasiado largo.'
                });
            }

            return res.status(500).json({
                ok: false,
                mensaje:
                    'Ocurrió un error interno al registrar el documento.'
            });
        }
    }
);


/*
|--------------------------------------------------------------------------
| GET /api/documentos/:id/metadatos
|--------------------------------------------------------------------------
| Devuelve información del archivo sin enviar el BYTEA.
|
*/

router.get(
    '/:id/metadatos',
    verificarToken,
    validarUsuarioAutenticado,
    async (req, res) => {

        try {

            const idArchivo =
                obtenerIdValido(
                    req.params.id
                );

            if (!idArchivo) {
                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'El identificador del documento no es válido.'
                });
            }

            const acceso =
                await obtenerDocumentoAutorizado(
                    idArchivo,
                    req.usuario,
                    false
                );

            if (!acceso.documento) {
                return res
                    .status(acceso.estado)
                    .json({
                        ok: false,
                        mensaje:
                            acceso.mensaje
                    });
            }

            const documento =
                acceso.documento;

            return res.status(200).json({
                ok: true,
                archivo: {
                    id: Number(
                        documento.id
                    ),
                    nombreOriginal:
                        documento.nombre_original,
                    mimeType:
                        documento.mime_type,
                    tamanoBytes:
                        Number(
                            documento.tamano_bytes
                        ),
                    subidoPor:
                        documento.subido_por,
                    fechaSubida:
                        documento.fecha_subida,
                    activo:
                        documento.activo
                }
            });

        } catch (error) {

            console.error(
                'Error consultando metadatos:',
                error
            );

            return res.status(500).json({
                ok: false,
                mensaje:
                    'Ocurrió un error interno al consultar el documento.'
            });
        }
    }
);


/*
|--------------------------------------------------------------------------
| FUNCIÓN COMÚN PARA VISUALIZAR O DESCARGAR
|--------------------------------------------------------------------------
*/

const enviarDocumento = async (
    req,
    res,
    disposicion
) => {

    try {

        const idArchivo =
            obtenerIdValido(
                req.params.id
            );

        if (!idArchivo) {
            return res.status(400).json({
                ok: false,
                mensaje:
                    'El identificador del documento no es válido.'
            });
        }

        const acceso =
            await obtenerDocumentoAutorizado(
                idArchivo,
                req.usuario,
                true
            );

        if (!acceso.documento) {
            return res
                .status(acceso.estado)
                .json({
                    ok: false,
                    mensaje:
                        acceso.mensaje
                });
        }

        const documento =
            acceso.documento;

        if (
            !Buffer.isBuffer(
                documento.contenido
            )
        ) {
            console.error(
                `El documento ${idArchivo} no contiene un Buffer válido.`
            );

            return res.status(500).json({
                ok: false,
                mensaje:
                    'El contenido del documento no está disponible.'
            });
        }

        const nombreOriginal =
            limpiarNombreArchivo(
                documento.nombre_original
            );

        res.status(200);

        res.setHeader(
            'Content-Type',
            'application/pdf'
        );

        res.setHeader(
            'Content-Disposition',
            crearContentDisposition(
                disposicion,
                nombreOriginal
            )
        );

        res.setHeader(
            'Content-Length',
            documento.contenido.length
        );

        res.setHeader(
            'Cache-Control',
            'private, no-store, max-age=0'
        );

        res.setHeader(
            'Pragma',
            'no-cache'
        );

        res.setHeader(
            'X-Content-Type-Options',
            'nosniff'
        );

        return res.end(
            documento.contenido
        );

    } catch (error) {

        console.error(
            'Error enviando documento:',
            error
        );

        if (!res.headersSent) {
            return res.status(500).json({
                ok: false,
                mensaje:
                    'Ocurrió un error interno al recuperar el documento.'
            });
        }

        return res.end();
    }
};


/*
|--------------------------------------------------------------------------
| GET /api/documentos/:id/ver
|--------------------------------------------------------------------------
| Muestra el PDF en línea.
|
*/

router.get(
    '/:id/ver',
    verificarToken,
    validarUsuarioAutenticado,
    async (req, res) => {

        return enviarDocumento(
            req,
            res,
            'inline'
        );
    }
);


/*
|--------------------------------------------------------------------------
| GET /api/documentos/:id/descargar
|--------------------------------------------------------------------------
| Fuerza la descarga del PDF.
|
*/

router.get(
    '/:id/descargar',
    verificarToken,
    validarUsuarioAutenticado,
    async (req, res) => {

        return enviarDocumento(
            req,
            res,
            'attachment'
        );
    }
);


module.exports = router;
