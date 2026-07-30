'use strict';

const express = require('express');
const multer = require('multer');
const path = require('path');

const pool = require('../config/db');
const {
    verificarToken
} = require('../middlewares/authMiddleware');

const router = express.Router();

/* =========================================================
   CONFIGURACIÓN GENERAL
========================================================= */

const LIMITE_PDF_MB_PREDETERMINADO = 3;

const limitePdfConfigurado = Number(
    process.env.MAX_PDF_SIZE_MB
);

const MAX_PDF_SIZE_MB =
    Number.isFinite(limitePdfConfigurado) &&
    limitePdfConfigurado > 0
        ? limitePdfConfigurado
        : LIMITE_PDF_MB_PREDETERMINADO;

const MAX_PDF_SIZE_BYTES =
    Math.floor(
        MAX_PDF_SIZE_MB * 1024 * 1024
    );

const LIMITES_PERMITIDOS = new Set([
    5,
    10,
    25,
    50
]);

const SERVICIOS_PERMITIDOS = new Set([
    'todos',
    'desayuno',
    'almuerzo',
    'ambos'
]);

const DIRECCIONES_PERMITIDAS = new Set([
    'asc',
    'desc'
]);

const ESTADOS_PERMITIDOS = {
    todos: null,
    activo: 'activo',
    suspendido: 'suspendido_temporal',
    suspendido_temporal: 'suspendido_temporal',
    retirado: 'retirado'
};

const ETIQUETAS_ESTADO = {
    activo: 'Activo',
    suspendido_temporal: 'Suspendido',
    retirado: 'Retirado'
};

const COLUMNAS_ORDENAMIENTO = {
    nombre: [
        'pe.apellido_paterno',
        'pe.apellido_materno',
        'pe.nombres'
    ],

    codigo: [
        'pe.codigo_universitario'
    ],

    dni: [
        'pe.dni'
    ],

    escuela: [
        'ep.nombre_escuela',
        'pe.apellido_paterno',
        'pe.apellido_materno',
        'pe.nombres'
    ],

    ciclo: [
        'pe.ciclo_actual',
        'pe.apellido_paterno',
        'pe.apellido_materno'
    ],

    estado: [
        'b.estado',
        'pe.apellido_paterno',
        'pe.apellido_materno'
    ]
};

/* =========================================================
   CACHÉ DEL CATÁLOGO DE ESCUELAS
========================================================= */

/*
 * Las escuelas profesionales no cambian con frecuencia.
 * Se mantienen durante 10 minutos en memoria para evitar
 * consultarlas nuevamente en cada filtro o paginación.
 */

const DURACION_CACHE_ESCUELAS_MS =
    10 * 60 * 1000;

let cacheEscuelas = {
    datos: null,
    venceEn: 0
};

/* =========================================================
   FUNCIONES AUXILIARES
========================================================= */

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

const convertirNumero = (valor) => {

    if (
        valor === null ||
        valor === undefined ||
        valor === ''
    ) {
        return null;
    }

    const numero = Number(valor);

    return Number.isFinite(numero)
        ? numero
        : null;
};

const normalizarTexto = (
    valor,
    longitudMaxima = 150
) => {

    if (typeof valor !== 'string') {
        return '';
    }

    return valor
        .trim()
        .slice(0, longitudMaxima);
};

const limpiarNombreArchivo = (nombre) => {

    const nombreBase = path.basename(
        nombre || 'ficha-socioeconomica.pdf'
    );

    const nombreLimpio = nombreBase
        .replace(/[\r\n\0]/g, '_')
        .replace(/["\\]/g, '_')
        .trim()
        .slice(0, 255);

    return nombreLimpio ||
        'ficha-socioeconomica.pdf';
};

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

const generarIniciales = (
    nombres,
    apellidoPaterno
) => {

    const inicialNombre =
        normalizarTexto(nombres, 100)
            .charAt(0);

    const inicialApellido =
        normalizarTexto(
            apellidoPaterno,
            100
        ).charAt(0);

    const iniciales =
        `${inicialNombre}${inicialApellido}`
            .toUpperCase();

    return iniciales || 'BE';
};

const obtenerEstadoInterfaz = (estado) => {

    if (estado === 'suspendido_temporal') {
        return 'suspendido';
    }

    return estado;
};

/* =========================================================
   AUTORIZACIÓN
========================================================= */

const soloAsistentaSocial = (
    req,
    res,
    next
) => {

    const idUsuario = obtenerIdValido(
        req.usuario?.id
    );

    if (!idUsuario) {
        return res.status(403).json({
            ok: false,
            mensaje:
                'El token no contiene información válida del usuario.'
        });
    }

    if (
        req.usuario?.rol !==
        'asistenta_social'
    ) {
        return res.status(403).json({
            ok: false,
            mensaje:
                'No tiene autorización para acceder al padrón de becarios.'
        });
    }

    req.usuario.id = idUsuario;

    return next();
};

/*
 * Todas las rutas contenidas en este archivo requieren:
 * 1. Token válido.
 * 2. Rol de asistenta social.
 */

router.use(
    verificarToken,
    soloAsistentaSocial
);

/* =========================================================
   TRANSFORMACIÓN PARA ANGULAR
========================================================= */

const transformarBecario = (fila) => {

    const idArchivo =
        convertirNumero(
            fila.id_archivo_ficha
        );

    const tieneFicha = Boolean(
        idArchivo &&
        fila.archivo_activo === true
    );

    return {
        idBecario:
            convertirNumero(
                fila.id_becario
            ),

        codigoBecario:
            fila.codigo_becario || '',

        idUsuario:
            convertirNumero(
                fila.id_usuario
            ),

        codigoUsuario:
            fila.codigo_usuario || '',

        idEstudiante:
            convertirNumero(
                fila.id_estudiante
            ),

        codigoUniversitario:
            fila.codigo_universitario || '',

        dni:
            fila.dni || '',

        nombres:
            fila.nombres || '',

        apellidoPaterno:
            fila.apellido_paterno || '',

        apellidoMaterno:
            fila.apellido_materno || '',

        nombreCompleto:
            fila.nombre_completo || '',

        iniciales: generarIniciales(
            fila.nombres,
            fila.apellido_paterno
        ),

        sexo:
            fila.sexo || null,

        cicloActual:
            convertirNumero(
                fila.ciclo_actual
            ),

        promedioPonderado:
            convertirNumero(
                fila.promedio_ponderado
            ),

        escuela: {
            id:
                convertirNumero(
                    fila.id_escuela
                ),

            nombre:
                fila.nombre_escuela || ''
        },

        facultad: {
            id:
                convertirNumero(
                    fila.id_facultad
                ),

            nombre:
                fila.nombre_facultad || ''
        },

        servicios: {
            desayuno:
                Boolean(
                    fila.tiene_desayuno
                ),

            almuerzo:
                Boolean(
                    fila.tiene_almuerzo
                )
        },

        estado:
            obtenerEstadoInterfaz(
                fila.estado_becario
            ),

        estadoBase:
            fila.estado_becario,

        estadoEtiqueta:
            ETIQUETAS_ESTADO[
                fila.estado_becario
            ] || fila.estado_becario,

        fechaInicio:
            fila.fecha_inicio || null,

        fechaFin:
            fila.fecha_fin || null,

        fechaRetiro:
            fila.fecha_retiro || null,

        tipoRetiro:
            fila.tipo_retiro || null,

        fichaSocioeconomica: {
            registrada:
                tieneFicha,

            estado:
                tieneFicha
                    ? 'registrada'
                    : 'sin_registrar',

            idFicha:
                convertirNumero(
                    fila.id_ficha
                ),

            idArchivo,

            nombreArchivo:
                tieneFicha
                    ? fila.nombre_archivo_ficha
                    : null,

            mimeType:
                tieneFicha
                    ? fila.mime_type_ficha
                    : null,

            tamanoBytes:
                tieneFicha
                    ? convertirNumero(
                        fila.tamano_ficha
                    )
                    : null,

            fechaRegistro:
                tieneFicha
                    ? fila.fecha_ficha
                    : null,

            fechaSubida:
                tieneFicha
                    ? fila.fecha_subida_archivo
                    : null,

            registradoPor:
                tieneFicha
                    ? convertirNumero(
                        fila.registrado_por_ficha
                    )
                    : null,

            codigoRegistrador:
                tieneFicha
                    ? fila.codigo_registrador
                    : null,

            observaciones:
                fila.observaciones_ficha ||
                null
        }
    };
};

/* =========================================================
   CATÁLOGO DE ESCUELAS
========================================================= */

const consultarEscuelas = async () => {

    const ahora = Date.now();

    if (
        cacheEscuelas.datos &&
        cacheEscuelas.venceEn > ahora
    ) {
        return cacheEscuelas.datos;
    }

    const resultado =
        await pool.query(`
            SELECT
                ep.id,
                ep.nombre_escuela,

                COUNT(
                    DISTINCT b.id
                )::INTEGER
                    AS cantidad_becarios

            FROM public.escuelas_profesionales ep

            LEFT JOIN public.padron_estudiantes pe
                ON pe.id_escuela = ep.id

            LEFT JOIN public.becarios b
                ON b.id_estudiante = pe.id

            GROUP BY
                ep.id,
                ep.nombre_escuela

            ORDER BY
                ep.nombre_escuela ASC
        `);

    const escuelas =
        resultado.rows.map(
            (escuela) => ({
                id:
                    Number(
                        escuela.id
                    ),

                nombre:
                    escuela.nombre_escuela,

                cantidadBecarios:
                    Number(
                        escuela.cantidad_becarios
                    )
            })
        );

    cacheEscuelas = {
        datos: escuelas,
        venceEn:
            ahora +
            DURACION_CACHE_ESCUELAS_MS
    };

    return escuelas;
};

/* =========================================================
   MULTER PARA LA FICHA SOCIOECONÓMICA
========================================================= */

const upload = multer({

    storage:
        multer.memoryStorage(),

    limits: {
        fileSize:
            MAX_PDF_SIZE_BYTES,

        files: 1,
        fields: 5,
        parts: 6
    },

    fileFilter: (
        req,
        file,
        callback
    ) => {

        const extension = path
            .extname(
                file.originalname || ''
            )
            .toLowerCase();

        const mimeValido = [
            'application/pdf',
            'application/x-pdf',
            'application/octet-stream'
        ].includes(file.mimetype);

        if (
            extension !== '.pdf' ||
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

const recibirFichaPdf = (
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
                error instanceof
                multer.MulterError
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
                    detalle:
                        error.code
                });
            }

            if (
                error.codigo ===
                'FORMATO_PDF_INVALIDO'
            ) {
                return res.status(415).json({
                    ok: false,
                    mensaje:
                        'Formato no admitido. Seleccione únicamente un documento PDF.'
                });
            }

            console.error(
                'Error procesando ficha:',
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

/* =========================================================
   JOINS GENERALES DEL PADRÓN
========================================================= */

const JOINS_PADRON = `
    FROM public.becarios b

    INNER JOIN public.usuarios u
        ON u.id = b.id_usuario

    INNER JOIN public.padron_estudiantes pe
        ON pe.id = b.id_estudiante

    INNER JOIN public.escuelas_profesionales ep
        ON ep.id = pe.id_escuela

    INNER JOIN public.facultades f
        ON f.id = ep.id_facultad

    LEFT JOIN public.fichas_socioeconomicas fs
        ON fs.id_becario = b.id

    LEFT JOIN public.archivos a
        ON a.id = fs.id_archivo
       AND a.activo = TRUE

    LEFT JOIN public.usuarios ur
        ON ur.id = fs.registrado_por
`;

/* =========================================================
   CAMPOS DEL LISTADO Y DEL DETALLE
========================================================= */

const CAMPOS_PADRON = `
    b.id
        AS id_becario,

    TRIM(
        b.codigo_becario
    ) AS codigo_becario,

    b.id_usuario,

    TRIM(
        u.codigo_usuario
    ) AS codigo_usuario,

    pe.id
        AS id_estudiante,

    TRIM(
        pe.codigo_universitario
    ) AS codigo_universitario,

    TRIM(
        pe.dni
    ) AS dni,

    TRIM(
        pe.nombres
    ) AS nombres,

    TRIM(
        pe.apellido_paterno
    ) AS apellido_paterno,

    TRIM(
        pe.apellido_materno
    ) AS apellido_materno,

    CONCAT_WS(
        ' ',
        TRIM(pe.nombres),
        TRIM(pe.apellido_paterno),
        TRIM(pe.apellido_materno)
    ) AS nombre_completo,

    pe.sexo,
    pe.ciclo_actual,
    pe.promedio_ponderado,

    ep.id
        AS id_escuela,

    ep.nombre_escuela,

    f.id
        AS id_facultad,

    f.nombre_facultad,

    b.tiene_desayuno,
    b.tiene_almuerzo,

    b.estado
        AS estado_becario,

    b.fecha_inicio,
    b.fecha_fin,
    b.fecha_retiro,
    b.tipo_retiro,

    fs.id
        AS id_ficha,

    fs.id_archivo
        AS id_archivo_ficha,

    fs.fecha_registro
        AS fecha_ficha,

    fs.registrado_por
        AS registrado_por_ficha,

    fs.observaciones
        AS observaciones_ficha,

    TRIM(
        ur.codigo_usuario
    ) AS codigo_registrador,

    a.nombre_original
        AS nombre_archivo_ficha,

    a.mime_type
        AS mime_type_ficha,

    a.tamano_bytes
        AS tamano_ficha,

    a.fecha_subida
        AS fecha_subida_archivo,

    a.activo
        AS archivo_activo
`;

/* =========================================================
   GET /api/asistenta/becarios/catalogos/escuelas
========================================================= */

router.get(
    '/catalogos/escuelas',
    async (req, res) => {

        try {

            const escuelas =
                await consultarEscuelas();

            res.setHeader(
                'Cache-Control',
                'private, max-age=300'
            );

            return res.status(200).json({
                ok: true,
                escuelas
            });

        } catch (error) {

            console.error(
                'Error consultando escuelas:',
                error
            );

            return res.status(500).json({
                ok: false,
                mensaje:
                    'No fue posible cargar las escuelas profesionales.'
            });
        }
    }
);

/* =========================================================
   GET /api/asistenta/becarios
========================================================= */

router.get(
    '/',
    async (req, res) => {

        try {

            const buscar =
                normalizarTexto(
                    req.query.buscar,
                    100
                );

            const estadoSolicitado =
                normalizarTexto(
                    req.query.estado,
                    30
                ).toLowerCase() ||
                'todos';

            const servicioSolicitado =
                normalizarTexto(
                    req.query.servicio,
                    30
                ).toLowerCase() ||
                'todos';

            const escuelaSolicitada =
                normalizarTexto(
                    req.query.escuela,
                    20
                );

            const ordenSolicitado =
                normalizarTexto(
                    req.query.orden,
                    30
                ).toLowerCase() ||
                'nombre';

            const direccionSolicitada =
                normalizarTexto(
                    req.query.direccion,
                    10
                ).toLowerCase() ||
                'asc';

            let pagina =
                obtenerIdValido(
                    req.query.pagina
                ) || 1;

            let limite =
                obtenerIdValido(
                    req.query.limite
                ) || 10;

            if (
                !LIMITES_PERMITIDOS.has(
                    limite
                )
            ) {
                limite = 10;
            }

            const estadoBase =
                Object.prototype
                    .hasOwnProperty.call(
                        ESTADOS_PERMITIDOS,
                        estadoSolicitado
                    )
                    ? ESTADOS_PERMITIDOS[
                        estadoSolicitado
                    ]
                    : null;

            const servicio =
                SERVICIOS_PERMITIDOS.has(
                    servicioSolicitado
                )
                    ? servicioSolicitado
                    : 'todos';

            const direccion =
                DIRECCIONES_PERMITIDAS.has(
                    direccionSolicitada
                )
                    ? direccionSolicitada
                    : 'asc';

            const orden =
                Object.prototype
                    .hasOwnProperty.call(
                        COLUMNAS_ORDENAMIENTO,
                        ordenSolicitado
                    )
                    ? ordenSolicitado
                    : 'nombre';

            const ordenSQL =
                COLUMNAS_ORDENAMIENTO[
                    orden
                ]
                    .map(
                        (columna) =>
                            `${columna} ${direccion.toUpperCase()}`
                    )
                    .join(', ');

            const condiciones = [];
            const valores = [];

            /* Búsqueda general */

            if (buscar) {

                valores.push(
                    `%${buscar}%`
                );

                const parametro =
                    `$${valores.length}`;

                condiciones.push(`
                    (
                        CONCAT_WS(
                            ' ',
                            pe.nombres,
                            pe.apellido_paterno,
                            pe.apellido_materno
                        ) ILIKE ${parametro}

                        OR TRIM(
                            pe.codigo_universitario
                        ) ILIKE ${parametro}

                        OR TRIM(
                            b.codigo_becario
                        ) ILIKE ${parametro}

                        OR TRIM(
                            pe.dni
                        ) ILIKE ${parametro}
                    )
                `);
            }

            /* Estado */

            if (estadoBase) {

                valores.push(
                    estadoBase
                );

                condiciones.push(
                    `b.estado = $${valores.length}`
                );
            }

            /* Escuela profesional */

            if (
                escuelaSolicitada &&
                escuelaSolicitada !== 'todos'
            ) {

                const idEscuela =
                    obtenerIdValido(
                        escuelaSolicitada
                    );

                if (idEscuela) {

                    valores.push(
                        idEscuela
                    );

                    condiciones.push(
                        `ep.id = $${valores.length}`
                    );
                }
            }

            /* Servicio */

            if (servicio === 'desayuno') {
                condiciones.push(
                    'b.tiene_desayuno = TRUE'
                );
            }

            if (servicio === 'almuerzo') {
                condiciones.push(
                    'b.tiene_almuerzo = TRUE'
                );
            }

            if (servicio === 'ambos') {
                condiciones.push(`
                    b.tiene_desayuno = TRUE
                    AND
                    b.tiene_almuerzo = TRUE
                `);
            }

            const whereSQL =
                condiciones.length
                    ? `WHERE ${condiciones.join(' AND ')}`
                    : '';

            /*
             * Primera consulta:
             * - indicadores generales;
             * - total de registros filtrados.
             *
             * Se ejecuta al mismo tiempo que la lectura
             * del catálogo cacheado de escuelas.
             */

            const [
                resultadoResumen,
                escuelas
            ] = await Promise.all([

                pool.query(
                    `
                    SELECT
                        (
                            SELECT
                                COUNT(*)::INTEGER

                            FROM public.becarios
                        ) AS total,

                        (
                            SELECT
                                COUNT(*)::INTEGER

                            FROM public.becarios

                            WHERE estado = 'activo'
                        ) AS activos,

                        (
                            SELECT
                                COUNT(*)::INTEGER

                            FROM public.becarios

                            WHERE estado =
                                'suspendido_temporal'
                        ) AS suspendidos,

                        (
                            SELECT
                                COUNT(*)::INTEGER

                            FROM public.becarios

                            WHERE estado = 'retirado'
                        ) AS retirados,

                        (
                            SELECT
                                COUNT(*)::INTEGER

                            ${JOINS_PADRON}

                            ${whereSQL}
                        ) AS total_filtrado
                    `,
                    valores
                ),

                consultarEscuelas()
            ]);

            const resumen =
                resultadoResumen.rows[0];

            const totalRegistros =
                Number(
                    resumen.total_filtrado
                );

            const totalPaginas =
                totalRegistros > 0
                    ? Math.ceil(
                        totalRegistros /
                        limite
                    )
                    : 0;

            /*
             * Si el filtro deja menos páginas, se corrige
             * automáticamente la página solicitada.
             */

            if (
                totalPaginas > 0 &&
                pagina > totalPaginas
            ) {
                pagina = totalPaginas;
            }

            if (pagina < 1) {
                pagina = 1;
            }

            const offset =
                (pagina - 1) * limite;

            const valoresListado = [
                ...valores,
                limite,
                offset
            ];

            const parametroLimite =
                `$${valores.length + 1}`;

            const parametroOffset =
                `$${valores.length + 2}`;

            /*
             * Segunda consulta:
             * solamente los registros correspondientes
             * a la página solicitada.
             */

            const resultadoListado =
                await pool.query(
                    `
                    SELECT
                        ${CAMPOS_PADRON}

                    ${JOINS_PADRON}

                    ${whereSQL}

                    ORDER BY
                        ${ordenSQL}

                    LIMIT ${parametroLimite}
                    OFFSET ${parametroOffset}
                    `,
                    valoresListado
                );

            const becarios =
                resultadoListado.rows.map(
                    transformarBecario
                );

            const desde =
                totalRegistros === 0
                    ? 0
                    : offset + 1;

            const hasta =
                totalRegistros === 0
                    ? 0
                    : Math.min(
                        offset +
                        becarios.length,
                        totalRegistros
                    );

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res.status(200).json({
                ok: true,

                resumen: {
                    total:
                        Number(
                            resumen.total
                        ),

                    activos:
                        Number(
                            resumen.activos
                        ),

                    suspendidos:
                        Number(
                            resumen.suspendidos
                        ),

                    retirados:
                        Number(
                            resumen.retirados
                        )
                },

                filtrosAplicados: {
                    buscar,
                    estado:
                        estadoSolicitado,

                    escuela:
                        escuelaSolicitada ||
                        'todos',

                    servicio,
                    orden,
                    direccion
                },

                filtrosDisponibles: {
                    estados: [
                        {
                            valor: 'todos',
                            etiqueta: 'Todos'
                        },
                        {
                            valor: 'activo',
                            etiqueta: 'Activo'
                        },
                        {
                            valor: 'suspendido',
                            etiqueta: 'Suspendido'
                        },
                        {
                            valor: 'retirado',
                            etiqueta: 'Retirado'
                        }
                    ],

                    servicios: [
                        {
                            valor: 'todos',
                            etiqueta: 'Todos'
                        },
                        {
                            valor: 'desayuno',
                            etiqueta: 'Desayuno'
                        },
                        {
                            valor: 'almuerzo',
                            etiqueta: 'Almuerzo'
                        },
                        {
                            valor: 'ambos',
                            etiqueta:
                                'Desayuno y almuerzo'
                        }
                    ],

                    escuelas,

                    limites:
                        Array.from(
                            LIMITES_PERMITIDOS
                        )
                },

                paginacion: {
                    pagina,
                    limite,
                    totalRegistros,
                    totalPaginas,
                    desde,
                    hasta,

                    tieneAnterior:
                        pagina > 1,

                    tieneSiguiente:
                        totalPaginas > 0 &&
                        pagina < totalPaginas
                },

                becarios
            });

        } catch (error) {

            console.error(
                'Error cargando padrón:',
                error
            );

            return res.status(500).json({
                ok: false,
                mensaje:
                    'No fue posible cargar el padrón de becarios.'
            });
        }
    }
);

/* =========================================================
   GET /api/asistenta/becarios/:id
========================================================= */

router.get(
    '/:id',
    async (req, res) => {

        try {

            const idBecario =
                obtenerIdValido(
                    req.params.id
                );

            if (!idBecario) {
                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'El identificador del becario no es válido.'
                });
            }

            const resultado =
                await pool.query(
                    `
                    SELECT
                        ${CAMPOS_PADRON},

                        u.email_personal,
                        u.celular_actual,
                        u.estado_cuenta

                    ${JOINS_PADRON}

                    WHERE b.id = $1

                    LIMIT 1
                    `,
                    [idBecario]
                );

            if (resultado.rowCount === 0) {
                return res.status(404).json({
                    ok: false,
                    mensaje:
                        'El becario solicitado no existe.'
                });
            }

            const fila =
                resultado.rows[0];

            const becario =
                transformarBecario(fila);

            becario.contacto = {
                email:
                    fila.email_personal ||
                    null,

                celular:
                    fila.celular_actual ||
                    null,

                estadoCuenta:
                    fila.estado_cuenta ||
                    null
            };

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res.status(200).json({
                ok: true,
                becario
            });

        } catch (error) {

            console.error(
                'Error consultando becario:',
                error
            );

            return res.status(500).json({
                ok: false,
                mensaje:
                    'No fue posible cargar la información del becario.'
            });
        }
    }
);

/* =========================================================
   POST /api/asistenta/becarios/:id/ficha
========================================================= */

router.post(
    '/:id/ficha',
    recibirFichaPdf,
    async (req, res) => {

        const idBecario =
            obtenerIdValido(
                req.params.id
            );

        if (!idBecario) {
            return res.status(400).json({
                ok: false,
                mensaje:
                    'El identificador del becario no es válido.'
            });
        }

        if (!req.file) {
            return res.status(400).json({
                ok: false,
                mensaje:
                    'Debe seleccionar la ficha socioeconómica en formato PDF.'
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

        const observaciones =
            normalizarTexto(
                req.body?.observaciones,
                500
            ) || null;

        const nombreOriginal =
            limpiarNombreArchivo(
                req.file.originalname
            );

        let client = null;
        let transaccionIniciada = false;

        try {

            client =
                await pool.connect();

            await client.query('BEGIN');
            transaccionIniciada = true;

            const resultadoBecario =
                await client.query(
                    `
                    SELECT
                        id,
                        estado

                    FROM public.becarios

                    WHERE id = $1

                    FOR UPDATE
                    `,
                    [idBecario]
                );

            if (
                resultadoBecario.rowCount === 0
            ) {
                await client.query('ROLLBACK');
                transaccionIniciada = false;

                return res.status(404).json({
                    ok: false,
                    mensaje:
                        'El becario solicitado no existe.'
                });
            }

            const resultadoFichaActual =
                await client.query(
                    `
                    SELECT
                        id,
                        id_archivo

                    FROM public.fichas_socioeconomicas

                    WHERE id_becario = $1

                    FOR UPDATE
                    `,
                    [idBecario]
                );

            const fichaActual =
                resultadoFichaActual.rows[0] ||
                null;

            const idArchivoAnterior =
                fichaActual?.id_archivo
                    ? Number(
                        fichaActual.id_archivo
                    )
                    : null;

            const resultadoArchivo =
                await client.query(
                    `
                    INSERT INTO public.archivos (
                        proveedor,
                        nombre_original,
                        mime_type,
                        tamano_bytes,
                        contenido,
                        subido_por,
                        activo
                    )
                    VALUES (
                        'postgresql',
                        $1,
                        'application/pdf',
                        $2,
                        $3,
                        $4,
                        TRUE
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
                        req.file.size,
                        req.file.buffer,
                        req.usuario.id
                    ]
                );

            const nuevoArchivo =
                resultadoArchivo.rows[0];

            let resultadoFicha;

            if (fichaActual) {

                resultadoFicha =
                    await client.query(
                        `
                        UPDATE
                            public.fichas_socioeconomicas

                        SET
                            id_archivo = $1,
                            fecha_registro =
                                CURRENT_TIMESTAMP,
                            registrado_por = $2,
                            observaciones = $3

                        WHERE id = $4

                        RETURNING
                            id,
                            id_becario,
                            id_archivo,
                            fecha_registro,
                            registrado_por,
                            observaciones
                        `,
                        [
                            nuevoArchivo.id,
                            req.usuario.id,
                            observaciones,
                            fichaActual.id
                        ]
                    );

            } else {

                resultadoFicha =
                    await client.query(
                        `
                        INSERT INTO
                            public.fichas_socioeconomicas (
                                id_becario,
                                id_archivo,
                                fecha_registro,
                                registrado_por,
                                observaciones
                            )
                        VALUES (
                            $1,
                            $2,
                            CURRENT_TIMESTAMP,
                            $3,
                            $4
                        )
                        RETURNING
                            id,
                            id_becario,
                            id_archivo,
                            fecha_registro,
                            registrado_por,
                            observaciones
                        `,
                        [
                            idBecario,
                            nuevoArchivo.id,
                            req.usuario.id,
                            observaciones
                        ]
                    );
            }

            if (
                idArchivoAnterior &&
                idArchivoAnterior !==
                    Number(
                        nuevoArchivo.id
                    )
            ) {
                await client.query(
                    `
                    UPDATE public.archivos

                    SET activo = FALSE

                    WHERE id = $1
                    `,
                    [idArchivoAnterior]
                );
            }

            await client.query('COMMIT');
            transaccionIniciada = false;

            const ficha =
                resultadoFicha.rows[0];

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res.status(201).json({
                ok: true,

                mensaje:
                    idArchivoAnterior
                        ? 'Ficha socioeconómica reemplazada correctamente.'
                        : 'Ficha socioeconómica registrada correctamente.',

                operacion:
                    idArchivoAnterior
                        ? 'reemplazo'
                        : 'registro',

                ficha: {
                    id:
                        Number(
                            ficha.id
                        ),

                    idBecario:
                        Number(
                            ficha.id_becario
                        ),

                    idArchivo:
                        Number(
                            ficha.id_archivo
                        ),

                    fechaRegistro:
                        ficha.fecha_registro,

                    registradoPor:
                        ficha.registrado_por,

                    observaciones:
                        ficha.observaciones
                },

                archivo: {
                    id:
                        Number(
                            nuevoArchivo.id
                        ),

                    nombreOriginal:
                        nuevoArchivo
                            .nombre_original,

                    mimeType:
                        nuevoArchivo.mime_type,

                    tamanoBytes:
                        Number(
                            nuevoArchivo
                                .tamano_bytes
                        ),

                    fechaSubida:
                        nuevoArchivo
                            .fecha_subida,

                    activo:
                        nuevoArchivo.activo
                }
            });

        } catch (error) {

            if (
                client &&
                transaccionIniciada
            ) {
                try {
                    await client.query(
                        'ROLLBACK'
                    );
                } catch (rollbackError) {
                    console.error(
                        'Error realizando rollback:',
                        rollbackError
                    );
                }
            }

            console.error(
                'Error registrando ficha:',
                error
            );

            if (error.code === '23503') {
                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'No fue posible relacionar la ficha con el becario o usuario.'
                });
            }

            if (error.code === '23505') {
                return res.status(409).json({
                    ok: false,
                    mensaje:
                        'La ficha o el documento ya se encuentran registrados.'
                });
            }

            if (error.code === '23514') {
                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'El documento incumple las validaciones de tamaño o formato.'
                });
            }

            if (error.code === '23502') {
                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'Falta información obligatoria para registrar la ficha.'
                });
            }

            if (error.code === '22001') {
                return res.status(400).json({
                    ok: false,
                    mensaje:
                        'El nombre u observación del documento es demasiado largo.'
                });
            }

            return res.status(500).json({
                ok: false,
                mensaje:
                    'Ocurrió un error interno al registrar la ficha socioeconómica.'
            });

        } finally {

            if (client) {
                client.release();
            }
        }
    }
);

module.exports = router;