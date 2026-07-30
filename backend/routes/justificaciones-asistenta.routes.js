'use strict';

const express = require('express');
const pool = require('../config/db');

const {
    verificarToken
} = require('../middlewares/authMiddleware');

const {
    FaltasServiceError,
    sincronizarContadorFaltas
} = require('../services/faltas.service');

const router = express.Router();

/* =========================================================
   CONFIGURACIÓN
========================================================= */

const ZONA_HORARIA = 'America/Lima';

const LIMITES_PERMITIDOS = new Set([
    5,
    10,
    25,
    50
]);

const ESTADOS_PERMITIDOS = new Set([
    'todos',
    'pendiente',
    'aprobada',
    'rechazada',
    'vencida'
]);

const TIPOS_PERMITIDOS = new Set([
    'todos',
    'medico',
    'academico',
    'familiar',
    'representacion_institucional',
    'caso_fortuito',
    'otro'
]);

const PERIODOS_PERMITIDOS = new Set([
    'todos',
    'hoy',
    'ultimos_7_dias',
    'ultimos_30_dias',
    'mes_actual',
    'mes_anterior'
]);

const ORDENES_PERMITIDOS = {
    fecha_subida:
        'j.fecha_subida',

    fecha_falta:
        'ra.fecha',

    becario:
        'pe.apellido_paterno',

    estado:
        'j.estado',

    tipo:
        'j.tipo'
};

const MAXIMO_BUSQUEDA = 120;

const MAXIMO_OBSERVACION_REVISION = 500;

const ETIQUETAS_ESTADO = {
    pendiente:
        'Pendiente',

    aprobada:
        'Aprobada',

    rechazada:
        'Rechazada',

    vencida:
        'Vencida'
};

const ETIQUETAS_TIPO = {
    medico:
        'Médico',

    academico:
        'Académico',

    familiar:
        'Familiar',

    representacion_institucional:
        'Representación institucional',

    caso_fortuito:
        'Caso fortuito',

    otro:
        'Otro'
};

/* =========================================================
   FUNCIONES AUXILIARES
========================================================= */

function normalizarTexto(
    valor,
    longitudMaxima = 150
) {
    if (typeof valor !== 'string') {
        return '';
    }

    return valor
        .trim()
        .slice(
            0,
            longitudMaxima
        );
}

function obtenerEnteroPositivo(
    valor
) {
    const numero =
        Number(valor);

    if (
        !Number.isSafeInteger(numero) ||
        numero <= 0
    ) {
        return null;
    }

    return numero;
}

function obtenerLimite(
    valor
) {
    const limite =
        Number(valor);

    return LIMITES_PERMITIDOS.has(
        limite
    )
        ? limite
        : 5;
}

function obtenerPagina(
    valor
) {
    const pagina =
        Number(valor);

    return (
        Number.isSafeInteger(
            pagina
        ) &&
        pagina > 0
    )
        ? pagina
        : 1;
}

function normalizarOpcion(
    valor,
    opciones,
    valorPredeterminado
) {
    const opcion =
        normalizarTexto(
            valor,
            80
        ).toLowerCase();

    return opciones.has(
        opcion
    )
        ? opcion
        : valorPredeterminado;
}

function obtenerFechaActualPeru() {
    const partes =
        new Intl.DateTimeFormat(
            'en-CA',
            {
                timeZone:
                    ZONA_HORARIA,

                year:
                    'numeric',

                month:
                    '2-digit',

                day:
                    '2-digit'
            }
        ).formatToParts(
            new Date()
        );

    const valores =
        Object.fromEntries(
            partes.map(
                (parte) => [
                    parte.type,
                    parte.value
                ]
            )
        );

    return (
        `${valores.year}-` +
        `${valores.month}-` +
        `${valores.day}`
    );
}

function sumarDiasIso(
    fechaIso,
    cantidadDias
) {
    const [
        anio,
        mes,
        dia
    ] = fechaIso
        .split('-')
        .map(Number);

    const fecha =
        new Date(
            Date.UTC(
                anio,
                mes - 1,
                dia
            )
        );

    fecha.setUTCDate(
        fecha.getUTCDate() +
        cantidadDias
    );

    return fecha
        .toISOString()
        .slice(
            0,
            10
        );
}

function obtenerRangoPeriodo(
    periodo
) {
    if (
        periodo ===
        'todos'
    ) {
        return null;
    }

    const hoy =
        obtenerFechaActualPeru();

    const [
        anio,
        mes
    ] = hoy
        .split('-')
        .map(Number);

    if (
        periodo ===
        'hoy'
    ) {
        return {
            desde:
                hoy,

            hastaExclusivo:
                sumarDiasIso(
                    hoy,
                    1
                )
        };
    }

    if (
        periodo ===
        'ultimos_7_dias'
    ) {
        return {
            desde:
                sumarDiasIso(
                    hoy,
                    -6
                ),

            hastaExclusivo:
                sumarDiasIso(
                    hoy,
                    1
                )
        };
    }

    if (
        periodo ===
        'ultimos_30_dias'
    ) {
        return {
            desde:
                sumarDiasIso(
                    hoy,
                    -29
                ),

            hastaExclusivo:
                sumarDiasIso(
                    hoy,
                    1
                )
        };
    }

    const primerDiaMesActual =
        `${String(anio)
            .padStart(4, '0')}-` +
        `${String(mes)
            .padStart(2, '0')}-01`;

    if (
        periodo ===
        'mes_actual'
    ) {
        const primerDiaMesSiguiente =
            new Date(
                Date.UTC(
                    anio,
                    mes,
                    1
                )
            )
                .toISOString()
                .slice(
                    0,
                    10
                );

        return {
            desde:
                primerDiaMesActual,

            hastaExclusivo:
                primerDiaMesSiguiente
        };
    }

    const primerDiaMesAnterior =
        new Date(
            Date.UTC(
                anio,
                mes - 2,
                1
            )
        )
            .toISOString()
            .slice(
                0,
                10
            );

    return {
        desde:
            primerDiaMesAnterior,

        hastaExclusivo:
            primerDiaMesActual
    };
}

function generarIniciales(
    nombres,
    apellidoPaterno
) {
    const primera =
        normalizarTexto(
            nombres,
            100
        ).charAt(0);

    const segunda =
        normalizarTexto(
            apellidoPaterno,
            100
        ).charAt(0);

    return (
        `${primera}${segunda}`
            .toUpperCase() ||
        'BE'
    );
}

function normalizarFechaBaseDatos(
    valor
) {
    if (!valor) {
        return null;
    }

    if (
        valor instanceof Date
    ) {
        return valor
            .toISOString()
            .slice(
                0,
                10
            );
    }

    return String(valor)
        .slice(
            0,
            10
        );
}

function obtenerEstadoDocumento({
    idArchivo,
    activo,
    rutaHistorica
}) {
    if (
        idArchivo &&
        activo
    ) {
        return 'disponible';
    }

    if (
        idArchivo &&
        !activo
    ) {
        return 'inactivo';
    }

    if (rutaHistorica) {
        return 'historico_no_disponible';
    }

    return 'no_presentado';
}

function construirDocumento({
    idArchivo,
    nombreOriginal,
    mimeType,
    tamanoBytes,
    fechaSubida,
    activo,
    rutaHistorica
}) {
    const id =
        idArchivo === null ||
        idArchivo === undefined
            ? null
            : Number(
                idArchivo
            );

    const tieneRutaHistorica =
        Boolean(
            normalizarTexto(
                rutaHistorica,
                500
            )
        );

    return {
        idArchivo:
            id,

        disponible:
            Boolean(
                id &&
                activo
            ),

        estado:
            obtenerEstadoDocumento({
                idArchivo:
                    id,

                activo:
                    Boolean(activo),

                rutaHistorica:
                    tieneRutaHistorica
            }),

        nombreOriginal:
            nombreOriginal ||
            null,

        mimeType:
            mimeType ||
            null,

        tamanoBytes:
            tamanoBytes === null ||
            tamanoBytes === undefined
                ? null
                : Number(
                    tamanoBytes
                ),

        fechaSubida:
            fechaSubida ||
            null,

        activo:
            id
                ? Boolean(activo)
                : null,

        referenciaHistorica:
            tieneRutaHistorica
    };
}

/* =========================================================
   AUTORIZACIÓN
========================================================= */

function soloAsistentaSocial(
    req,
    res,
    next
) {
    const idUsuario =
        obtenerEnteroPositivo(
            req.usuario?.id ??
            req.usuario?.id_usuario
        );

    const rol =
        normalizarTexto(
            req.usuario?.rol ??
            req.usuario?.tipo_rol ??
            req.usuario?.tipoRol,
            50
        ).toLowerCase();

    if (!idUsuario) {
        return res
            .status(403)
            .json({
                ok: false,

                mensaje:
                    'El token no contiene un usuario válido.'
            });
    }

    if (
        rol !==
        'asistenta_social'
    ) {
        return res
            .status(403)
            .json({
                ok: false,

                mensaje:
                    'No tiene autorización para gestionar justificaciones.'
            });
    }

    req.usuario = {
        ...(req.usuario || {}),

        id:
            idUsuario,

        rol
    };

    return next();
}

router.use(
    verificarToken,
    soloAsistentaSocial
);

/* =========================================================
   CATÁLOGOS
========================================================= */

const CATALOGO_ESTADOS = [
    {
        valor:
            'todos',

        etiqueta:
            'Todos'
    },

    ...Object
        .entries(
            ETIQUETAS_ESTADO
        )
        .map(
            ([
                valor,
                etiqueta
            ]) => ({
                valor,
                etiqueta
            })
        )
];

const CATALOGO_TIPOS = [
    {
        valor:
            'todos',

        etiqueta:
            'Todos los tipos'
    },

    ...Object
        .entries(
            ETIQUETAS_TIPO
        )
        .map(
            ([
                valor,
                etiqueta
            ]) => ({
                valor,
                etiqueta
            })
        )
];

const CATALOGO_PERIODOS = [
    {
        valor:
            'todos',

        etiqueta:
            'Todos los periodos'
    },

    {
        valor:
            'hoy',

        etiqueta:
            'Hoy'
    },

    {
        valor:
            'ultimos_7_dias',

        etiqueta:
            'Últimos 7 días'
    },

    {
        valor:
            'ultimos_30_dias',

        etiqueta:
            'Últimos 30 días'
    },

    {
        valor:
            'mes_actual',

        etiqueta:
            'Este mes'
    },

    {
        valor:
            'mes_anterior',

        etiqueta:
            'Mes anterior'
    }
];

async function obtenerEscuelas(
    ejecutor = pool
) {
    const resultado =
        await ejecutor.query(
            `
            SELECT
                ep.id,

                ep.nombre_escuela
                    AS nombre,

                COUNT(
                    j.id
                )::INTEGER
                    AS cantidad_justificaciones

            FROM
                public.escuelas_profesionales ep

            LEFT JOIN
                public.padron_estudiantes pe
                    ON pe.id_escuela =
                       ep.id

            LEFT JOIN
                public.becarios b
                    ON b.id_estudiante =
                       pe.id

            LEFT JOIN
                public.registros_asistencia ra
                    ON ra.id_becario =
                       b.id

            LEFT JOIN
                public.justificaciones j
                    ON j.id_registro_asistencia =
                       ra.id

            GROUP BY
                ep.id,
                ep.nombre_escuela

            ORDER BY
                ep.nombre_escuela ASC
            `
        );

    return resultado.rows.map(
        (fila) => ({
            id:
                Number(
                    fila.id
                ),

            nombre:
                fila.nombre,

            cantidadJustificaciones:
                Number(
                    fila
                        .cantidad_justificaciones ||
                    0
                )
        })
    );
}

/* =========================================================
   CONSTRUCCIÓN DE FILTROS SQL
========================================================= */

function construirFiltrosBase({
    buscar,
    tipo,
    escuela,
    periodo
}) {
    const condiciones = [];
    const parametros = [];

    function agregarParametro(
        valor
    ) {
        parametros.push(
            valor
        );

        return `$${parametros.length}`;
    }

    if (buscar) {
        const referencia =
            agregarParametro(
                `%${buscar}%`
            );

        condiciones.push(
            `
            (
                CONCAT_WS(
                    ' ',
                    pe.nombres,
                    pe.apellido_paterno,
                    pe.apellido_materno
                ) ILIKE ${referencia}

                OR
                TRIM(
                    pe.codigo_universitario
                ) ILIKE ${referencia}

                OR
                TRIM(
                    b.codigo_becario
                ) ILIKE ${referencia}

                OR
                TRIM(
                    pe.dni
                ) ILIKE ${referencia}
            )
            `
        );
    }

    if (
        tipo !==
        'todos'
    ) {
        const referencia =
            agregarParametro(
                tipo
            );

        condiciones.push(
            `
            j.tipo =
                ${referencia}::public.tipo_justificacion
            `
        );
    }

    if (
        escuela !==
        'todos'
    ) {
        const idEscuela =
            obtenerEnteroPositivo(
                escuela
            );

        if (idEscuela) {
            const referencia =
                agregarParametro(
                    idEscuela
                );

            condiciones.push(
                `
                ep.id =
                    ${referencia}
                `
            );
        }
    }

    const rango =
        obtenerRangoPeriodo(
            periodo
        );

    if (rango) {
        const desde =
            agregarParametro(
                rango.desde
            );

        const hastaExclusivo =
            agregarParametro(
                rango.hastaExclusivo
            );

        condiciones.push(
            `
            j.fecha_subida >=
                (
                    ${desde}::date
                    AT TIME ZONE
                    '${ZONA_HORARIA}'
                )
            `
        );

        condiciones.push(
            `
            j.fecha_subida <
                (
                    ${hastaExclusivo}::date
                    AT TIME ZONE
                    '${ZONA_HORARIA}'
                )
            `
        );
    }

    return {
        condiciones,
        parametros
    };
}

function construirWhere(
    condiciones
) {
    return condiciones.length > 0
        ? `WHERE ${
            condiciones.join(
                '\n AND '
            )
        }`
        : '';
}

/* =========================================================
   SELECT BASE DE JUSTIFICACIONES
========================================================= */

const SELECT_JUSTIFICACION = `
    SELECT
        j.id
            AS id_justificacion,

        j.id_registro_asistencia,

        j.motivo,

        j.tipo::text
            AS tipo,

        j.fecha_subida,

        j.plazo_cumplido,

        j.estado::text
            AS estado,

        j.fecha_revision,

        j.revisado_por,

        j.observaciones_revision,

        j.ruta_fut,

        j.ruta_sustento,

        j.id_archivo_fut,

        j.id_archivo_sustento,

        ra.id_becario,

        ra.fecha
            AS fecha_asistencia,

        ra.servicio::text
            AS servicio,

        ra.estado::text
            AS estado_asistencia,

        ra.observacion
            AS observacion_asistencia,

        b.id_usuario
            AS id_usuario_becario,

        TRIM(
            b.codigo_becario
        ) AS codigo_becario,

        b.estado::text
            AS estado_becario,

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

        TRIM(
            ur.codigo_usuario
        ) AS codigo_revisor,

        COALESCE(
            NULLIF(
                CONCAT_WS(
                    ' ',
                    TRIM(pa.nombres),
                    TRIM(pa.apellidos)
                ),
                ''
            ),

            TRIM(
                ur.codigo_usuario
            )
        ) AS nombre_revisor,

        af.id
            AS fut_id,

        af.nombre_original
            AS fut_nombre_original,

        af.mime_type
            AS fut_mime_type,

        af.tamano_bytes
            AS fut_tamano_bytes,

        af.fecha_subida
            AS fut_fecha_subida,

        af.activo
            AS fut_activo,

        ast.id
            AS sustento_id,

        ast.nombre_original
            AS sustento_nombre_original,

        ast.mime_type
            AS sustento_mime_type,

        ast.tamano_bytes
            AS sustento_tamano_bytes,

        ast.fecha_subida
            AS sustento_fecha_subida,

        ast.activo
            AS sustento_activo

    FROM
        public.justificaciones j

    INNER JOIN
        public.registros_asistencia ra
            ON ra.id =
               j.id_registro_asistencia

    INNER JOIN
        public.becarios b
            ON b.id =
               ra.id_becario

    INNER JOIN
        public.padron_estudiantes pe
            ON pe.id =
               b.id_estudiante

    INNER JOIN
        public.escuelas_profesionales ep
            ON ep.id =
               pe.id_escuela

    LEFT JOIN
        public.facultades f
            ON f.id =
               ep.id_facultad

    LEFT JOIN
        public.usuarios ur
            ON ur.id =
               j.revisado_por

    LEFT JOIN LATERAL (
        SELECT
            p.nombres,
            p.apellidos

        FROM
            public.personal_administrativo p

        WHERE
            p.id_usuario =
            j.revisado_por

        ORDER BY
            p.id ASC

        LIMIT 1
    ) pa
        ON TRUE

    LEFT JOIN
        public.archivos af
            ON af.id =
               j.id_archivo_fut

    LEFT JOIN
        public.archivos ast
            ON ast.id =
               j.id_archivo_sustento
`;

/* =========================================================
   TRANSFORMACIÓN PARA ANGULAR
========================================================= */

function transformarJustificacion(
    fila,
    incluirDetalle = false
) {
    const estado =
        fila.estado;

    const tipo =
        fila.tipo;

    const fut =
        construirDocumento({
            idArchivo:
                fila.fut_id ??
                fila.id_archivo_fut,

            nombreOriginal:
                fila.fut_nombre_original,

            mimeType:
                fila.fut_mime_type,

            tamanoBytes:
                fila.fut_tamano_bytes,

            fechaSubida:
                fila.fut_fecha_subida,

            activo:
                fila.fut_activo,

            rutaHistorica:
                fila.ruta_fut
        });

    const sustento =
        construirDocumento({
            idArchivo:
                fila.sustento_id ??
                fila.id_archivo_sustento,

            nombreOriginal:
                fila.sustento_nombre_original,

            mimeType:
                fila.sustento_mime_type,

            tamanoBytes:
                fila.sustento_tamano_bytes,

            fechaSubida:
                fila.sustento_fecha_subida,

            activo:
                fila.sustento_activo,

            rutaHistorica:
                fila.ruta_sustento
        });

    const pendiente =
        estado ===
        'pendiente';

    const respuesta = {
        idJustificacion:
            Number(
                fila.id_justificacion
            ),

        idRegistroAsistencia:
            Number(
                fila.id_registro_asistencia
            ),

        becario: {
            idBecario:
                Number(
                    fila.id_becario
                ),

            idUsuario:
                Number(
                    fila.id_usuario_becario
                ),

            idEstudiante:
                Number(
                    fila.id_estudiante
                ),

            codigoBecario:
                fila.codigo_becario ||
                '',

            codigoUniversitario:
                fila.codigo_universitario ||
                '',

            dni:
                fila.dni ||
                '',

            nombres:
                fila.nombres ||
                '',

            apellidoPaterno:
                fila.apellido_paterno ||
                '',

            apellidoMaterno:
                fila.apellido_materno ||
                '',

            nombreCompleto:
                fila.nombre_completo ||
                '',

            iniciales:
                generarIniciales(
                    fila.nombres,
                    fila.apellido_paterno
                ),

            sexo:
                fila.sexo ||
                null,

            cicloActual:
                fila.ciclo_actual ===
                null
                    ? null
                    : Number(
                        fila.ciclo_actual
                    ),

            promedioPonderado:
                fila.promedio_ponderado ===
                null
                    ? null
                    : Number(
                        fila.promedio_ponderado
                    ),

            estadoBecario:
                fila.estado_becario ||
                null,

            escuela: {
                id:
                    Number(
                        fila.id_escuela
                    ),

                nombre:
                    fila.nombre_escuela ||
                    ''
            },

            facultad: {
                id:
                    fila.id_facultad ===
                    null
                        ? null
                        : Number(
                            fila.id_facultad
                        ),

                nombre:
                    fila.nombre_facultad ||
                    ''
            }
        },

        inasistencia: {
            fecha:
                normalizarFechaBaseDatos(
                    fila.fecha_asistencia
                ),

            servicio:
                fila.servicio,

            estado:
                fila.estado_asistencia,

            observacion:
                fila.observacion_asistencia ||
                null
        },

        solicitud: {
            motivo:
                fila.motivo ||
                '',

            tipo,

            tipoEtiqueta:
                ETIQUETAS_TIPO[tipo] ||
                tipo,

            fechaSubida:
                fila.fecha_subida,

            plazoCumplido:
                Boolean(
                    fila.plazo_cumplido
                ),

            plazoEtiqueta:
                fila.plazo_cumplido
                    ? 'A tiempo'
                    : 'Fuera de plazo',

            estado,

            estadoEtiqueta:
                ETIQUETAS_ESTADO[estado] ||
                estado
        },

        documentos: {
            fut,

            sustento,

            cantidadDisponibles: [
                fut.disponible,
                sustento.disponible
            ].filter(
                Boolean
            ).length
        },

        revision: {
            revisada:
                !pendiente,

            soloLectura:
                !pendiente,

            fechaRevision:
                fila.fecha_revision ||
                null,

            revisadoPor:
                fila.revisado_por ===
                null
                    ? null
                    : Number(
                        fila.revisado_por
                    ),

            codigoRevisor:
                fila.codigo_revisor
                    ? String(
                        fila.codigo_revisor
                    ).trim()
                    : null,

            nombreRevisor:
                fila.nombre_revisor
                    ? String(
                        fila.nombre_revisor
                    ).trim()
                    : null,

            observaciones:
                fila.observaciones_revision ||
                null
        },

        permisos: {
            puedeRevisar:
                pendiente,

            puedeAprobar:
                pendiente &&
                fut.disponible,

            puedeRechazar:
                pendiente,

            requiereFutParaAprobar:
                pendiente &&
                !fut.disponible
        }
    };

    if (incluirDetalle) {
        respuesta.auditoria = {
            solicitudCreadaEn:
                fila.fecha_subida,

            solicitudResueltaEn:
                fila.fecha_revision ||
                null
        };
    }

    return respuesta;
}

/* =========================================================
   CONSULTAR DETALLE
========================================================= */

async function consultarDetalleJustificacion(
    ejecutor,
    idJustificacion
) {
    const resultado =
        await ejecutor.query(
            `
            ${SELECT_JUSTIFICACION}

            WHERE
                j.id = $1

            LIMIT 1
            `,
            [
                idJustificacion
            ]
        );

    return (
        resultado.rows[0] ||
        null
    );
}

/* =========================================================
   COMPATIBILIDAD DEL CONTADOR DE FALTAS
========================================================= */

/*
 * El cálculo dejó de realizarse dentro de este router.
 * sincronizarContadorFaltas() proviene de faltas.service.js,
 * que usa la función oficial creada por la migración 03.
 *
 * Se conservan faltasMes y causales para no romper clientes
 * que todavía consuman la respuesta anterior del endpoint.
 */
function obtenerCausalesCompatibles(
    causalDetectada
) {
    switch (causalDetectada) {
        case 'faltas_consecutivas':
            return [
                'tres_faltas_consecutivas'
            ];

        case 'faltas_acumuladas_mes':
            return [
                'cinco_faltas_mensuales'
            ];

        case 'ambas':
            return [
                'tres_faltas_consecutivas',
                'cinco_faltas_mensuales'
            ];

        default:
            return [];
    }
}

function adaptarContadorFaltasRespuesta(
    contador
) {
    if (!contador) {
        return null;
    }

    return {
        ...contador,

        /* Compatibilidad con la respuesta anterior. */
        faltasMes:
            contador
                .faltasAcumuladasMes,

        causales:
            obtenerCausalesCompatibles(
                contador
                    .causalDetectada
            ),

        requiereRevision:
            contador.alertaRetiro ===
                true &&
            contador.estadoRevision ===
                'pendiente'
    };
}

/* =========================================================
   CREAR NOTIFICACIÓN
========================================================= */

async function crearNotificacionResolucion(
    client,
    {
        idUsuarioBecario,
        decision,
        fechaAsistencia,
        servicio
    }
) {
    const aprobada =
        decision ===
        'aprobada';

    const titulo =
        aprobada
            ? 'Justificación aprobada'
            : 'Justificación rechazada';

    const mensaje =
        aprobada
            ? (
                'La justificación correspondiente ' +
                `a la falta del ${fechaAsistencia} ` +
                `en el servicio de ${servicio} ` +
                'fue aprobada.'
            )
            : (
                'La justificación correspondiente ' +
                `a la falta del ${fechaAsistencia} ` +
                `en el servicio de ${servicio} ` +
                'fue rechazada.'
            );

    const tipo =
        aprobada
            ? 'exito'
            : 'advertencia';

    const resultado =
        await client.query(
            `
            INSERT INTO
                public.notificaciones (
                    id_usuario,
                    titulo,
                    mensaje,
                    tipo,
                    leida,
                    fecha_creacion,
                    fecha_lectura
                )

            VALUES (
                $1,
                $2,
                $3,
                $4::public.tipo_notificacion,
                FALSE,
                CURRENT_TIMESTAMP,
                NULL
            )

            RETURNING
                id,
                fecha_creacion
            `,
            [
                idUsuarioBecario,
                titulo,
                mensaje,
                tipo
            ]
        );

    return {
        id:
            Number(
                resultado
                    .rows[0]
                    .id
            ),

        titulo,
        mensaje,
        tipo,

        fechaCreacion:
            resultado
                .rows[0]
                .fecha_creacion
    };
}

/* =========================================================
   GET /api/asistenta/justificaciones/catalogos
========================================================= */

router.get(
    '/catalogos',
    async (
        req,
        res
    ) => {
        try {
            const escuelas =
                await obtenerEscuelas();

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res
                .status(200)
                .json({
                    ok: true,

                    catalogos: {
                        estados:
                            CATALOGO_ESTADOS,

                        tipos:
                            CATALOGO_TIPOS,

                        periodos:
                            CATALOGO_PERIODOS,

                        escuelas,

                        limites:
                            Array.from(
                                LIMITES_PERMITIDOS
                            )
                    }
                });

        } catch (error) {
            console.error(
                'Error cargando catálogos de justificaciones:',
                error
            );

            return res
                .status(500)
                .json({
                    ok: false,

                    mensaje:
                        'No fue posible cargar los catálogos de justificaciones.'
                });
        }
    }
);

/* =========================================================
   GET /api/asistenta/justificaciones
========================================================= */

router.get(
    '/',
    async (
        req,
        res
    ) => {
        try {
            const buscar =
                normalizarTexto(
                    req.query.buscar,
                    MAXIMO_BUSQUEDA
                );

            const estado =
                normalizarOpcion(
                    req.query.estado,
                    ESTADOS_PERMITIDOS,
                    'todos'
                );

            const tipo =
                normalizarOpcion(
                    req.query.tipo,
                    TIPOS_PERMITIDOS,
                    'todos'
                );

            const periodo =
                normalizarOpcion(
                    req.query.periodo,
                    PERIODOS_PERMITIDOS,
                    'todos'
                );

            const escuela =
                req.query.escuela ===
                undefined
                    ? 'todos'
                    : String(
                        req.query.escuela
                    );

            const paginaSolicitada =
                obtenerPagina(
                    req.query.pagina
                );

            const limite =
                obtenerLimite(
                    req.query.limite
                );

            const orden =
                normalizarTexto(
                    req.query.orden,
                    40
                ).toLowerCase();

            const columnaOrden =
                ORDENES_PERMITIDOS[
                    orden
                ] ||
                ORDENES_PERMITIDOS
                    .fecha_subida;

            const direccion =
                normalizarTexto(
                    req.query.direccion,
                    4
                ).toLowerCase() ===
                'asc'
                    ? 'ASC'
                    : 'DESC';

            const filtrosBase =
                construirFiltrosBase({
                    buscar,
                    tipo,
                    escuela,
                    periodo
                });

            const condicionesListado = [
                ...filtrosBase
                    .condiciones
            ];

            const parametrosListado = [
                ...filtrosBase
                    .parametros
            ];

            if (
                estado !==
                'todos'
            ) {
                parametrosListado.push(
                    estado
                );

                condicionesListado.push(
                    `
                    j.estado =
                        $${parametrosListado.length}
                        ::public.estado_justificacion
                    `
                );
            }

            const consultaConteo = `
                SELECT
                    COUNT(*)::INTEGER
                        AS total

                FROM
                    public.justificaciones j

                INNER JOIN
                    public.registros_asistencia ra
                        ON ra.id =
                           j.id_registro_asistencia

                INNER JOIN
                    public.becarios b
                        ON b.id =
                           ra.id_becario

                INNER JOIN
                    public.padron_estudiantes pe
                        ON pe.id =
                           b.id_estudiante

                INNER JOIN
                    public.escuelas_profesionales ep
                        ON ep.id =
                           pe.id_escuela

                ${construirWhere(
                    condicionesListado
                )}
            `;

            const resultadoConteo =
                await pool.query(
                    consultaConteo,
                    parametrosListado
                );

            const totalRegistros =
                Number(
                    resultadoConteo
                        .rows[0]
                        ?.total ||
                    0
                );

            const totalPaginas =
                totalRegistros ===
                0
                    ? 0
                    : Math.ceil(
                        totalRegistros /
                        limite
                    );

            const pagina =
                totalPaginas ===
                0
                    ? 1
                    : Math.min(
                        paginaSolicitada,
                        totalPaginas
                    );

            const offset =
                (
                    pagina - 1
                ) *
                limite;

            const parametrosFilas = [
                ...parametrosListado,
                limite,
                offset
            ];

            const parametroLimite =
                `$${parametrosFilas.length - 1}`;

            const parametroOffset =
                `$${parametrosFilas.length}`;

            const consultaFilas = `
                ${SELECT_JUSTIFICACION}

                ${construirWhere(
                    condicionesListado
                )}

                ORDER BY
                    ${columnaOrden}
                    ${direccion},

                    j.id DESC

                LIMIT
                    ${parametroLimite}

                OFFSET
                    ${parametroOffset}
            `;

            const consultaResumen = `
                SELECT
                    COUNT(*)::INTEGER
                        AS total,

                    COUNT(*) FILTER (
                        WHERE
                            j.estado =
                            'pendiente'
                            ::public.estado_justificacion
                    )::INTEGER
                        AS pendientes,

                    COUNT(*) FILTER (
                        WHERE
                            j.estado =
                            'aprobada'
                            ::public.estado_justificacion
                    )::INTEGER
                        AS aprobadas,

                    COUNT(*) FILTER (
                        WHERE
                            j.estado =
                            'rechazada'
                            ::public.estado_justificacion
                    )::INTEGER
                        AS rechazadas,

                    COUNT(*) FILTER (
                        WHERE
                            j.estado =
                            'vencida'
                            ::public.estado_justificacion
                    )::INTEGER
                        AS vencidas

                FROM
                    public.justificaciones j

                INNER JOIN
                    public.registros_asistencia ra
                        ON ra.id =
                           j.id_registro_asistencia

                INNER JOIN
                    public.becarios b
                        ON b.id =
                           ra.id_becario

                INNER JOIN
                    public.padron_estudiantes pe
                        ON pe.id =
                           b.id_estudiante

                INNER JOIN
                    public.escuelas_profesionales ep
                        ON ep.id =
                           pe.id_escuela

                ${construirWhere(
                    filtrosBase.condiciones
                )}
            `;

            const [
                resultadoFilas,
                resultadoResumen,
                escuelas
            ] = await Promise.all([
                pool.query(
                    consultaFilas,
                    parametrosFilas
                ),

                pool.query(
                    consultaResumen,
                    filtrosBase.parametros
                ),

                obtenerEscuelas()
            ]);

            const resumenFila =
                resultadoResumen
                    .rows[0] ||
                {};

            const resumen = {
                total:
                    Number(
                        resumenFila.total ||
                        0
                    ),

                pendientes:
                    Number(
                        resumenFila.pendientes ||
                        0
                    ),

                aprobadas:
                    Number(
                        resumenFila.aprobadas ||
                        0
                    ),

                rechazadas:
                    Number(
                        resumenFila.rechazadas ||
                        0
                    ),

                vencidas:
                    Number(
                        resumenFila.vencidas ||
                        0
                    ),

                noProcedentes:
                    Number(
                        resumenFila.rechazadas ||
                        0
                    ) +
                    Number(
                        resumenFila.vencidas ||
                        0
                    )
            };

            const desde =
                totalRegistros ===
                0
                    ? 0
                    : offset + 1;

            const hasta =
                totalRegistros ===
                0
                    ? 0
                    : Math.min(
                        offset + limite,
                        totalRegistros
                    );

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res
                .status(200)
                .json({
                    ok: true,

                    resumen,

                    filtrosDisponibles: {
                        estados:
                            CATALOGO_ESTADOS,

                        tipos:
                            CATALOGO_TIPOS,

                        periodos:
                            CATALOGO_PERIODOS,

                        escuelas,

                        limites:
                            Array.from(
                                LIMITES_PERMITIDOS
                            )
                    },

                    filtrosAplicados: {
                        buscar,
                        estado,
                        tipo,
                        escuela,
                        periodo,

                        orden:
                            ORDENES_PERMITIDOS[
                                orden
                            ]
                                ? orden
                                : 'fecha_subida',

                        direccion:
                            direccion
                                .toLowerCase()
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
                            pagina <
                            totalPaginas
                    },

                    justificaciones:
                        resultadoFilas
                            .rows
                            .map(
                                (fila) =>
                                    transformarJustificacion(
                                        fila
                                    )
                            )
                });

        } catch (error) {
            console.error(
                'Error listando justificaciones:',
                error
            );

            return res
                .status(500)
                .json({
                    ok: false,

                    mensaje:
                        'No fue posible cargar las justificaciones.'
                });
        }
    }
);

/* =========================================================
   GET /api/asistenta/justificaciones/:id
========================================================= */

router.get(
    '/:id',
    async (
        req,
        res
    ) => {
        try {
            const idJustificacion =
                obtenerEnteroPositivo(
                    req.params.id
                );

            if (!idJustificacion) {
                return res
                    .status(400)
                    .json({
                        ok: false,

                        mensaje:
                            'El identificador de la justificación no es válido.'
                    });
            }

            const fila =
                await consultarDetalleJustificacion(
                    pool,
                    idJustificacion
                );

            if (!fila) {
                return res
                    .status(404)
                    .json({
                        ok: false,

                        mensaje:
                            'La justificación solicitada no existe.'
                    });
            }

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res
                .status(200)
                .json({
                    ok: true,

                    justificacion:
                        transformarJustificacion(
                            fila,
                            true
                        )
                });

        } catch (error) {
            console.error(
                'Error cargando detalle de justificación:',
                error
            );

            return res
                .status(500)
                .json({
                    ok: false,

                    mensaje:
                        'No fue posible cargar el detalle de la justificación.'
                });
        }
    }
);

/* =========================================================
   RESOLVER JUSTIFICACIÓN
========================================================= */

async function resolverJustificacion(
    req,
    res,
    decision
) {
    const idJustificacion =
        obtenerEnteroPositivo(
            req.params.id
        );

    if (!idJustificacion) {
        return res
            .status(400)
            .json({
                ok: false,

                mensaje:
                    'El identificador de la justificación no es válido.'
            });
    }

    const observacionesOriginales =
        req.body
            ?.observacionesRevision;

    if (
        observacionesOriginales !==
            null &&
        observacionesOriginales !==
            undefined &&
        typeof observacionesOriginales !==
            'string'
    ) {
        return res
            .status(400)
            .json({
                ok: false,

                mensaje:
                    'La observación de revisión debe ser texto.'
            });
    }

    if (
        typeof observacionesOriginales ===
            'string' &&
        observacionesOriginales
            .trim()
            .length >
        MAXIMO_OBSERVACION_REVISION
    ) {
        return res
            .status(400)
            .json({
                ok: false,

                mensaje:
                    `La observación no debe superar ${MAXIMO_OBSERVACION_REVISION} caracteres.`
            });
    }

    const observaciones =
        normalizarTexto(
            observacionesOriginales,
            MAXIMO_OBSERVACION_REVISION
        );

    if (
        decision ===
            'rechazada' &&
        !observaciones
    ) {
        return res
            .status(400)
            .json({
                ok: false,

                codigo:
                    'OBSERVACION_REQUERIDA',

                mensaje:
                    'Debe indicar el motivo por el que se rechaza la justificación.'
            });
    }

    const client =
        await pool.connect();

    let transaccionIniciada =
        false;

    try {
        await client.query(
            'BEGIN'
        );

        transaccionIniciada =
            true;

        const resultadoBloqueo =
            await client.query(
                `
                SELECT
                    j.id,

                    j.estado::text
                        AS estado,

                    j.id_archivo_fut,

                    j.id_archivo_sustento,

                    j.ruta_fut,

                    j.ruta_sustento,

                    ra.id
                        AS id_registro_asistencia,

                    ra.id_becario,

                    ra.fecha,

                    ra.servicio::text
                        AS servicio,

                    ra.estado::text
                        AS estado_asistencia,

                    b.id_usuario
                        AS id_usuario_becario,

                    TRIM(
                        b.codigo_becario
                    ) AS codigo_becario,

                    af.id
                        AS fut_id,

                    af.activo
                        AS fut_activo,

                    af.mime_type
                        AS fut_mime_type

                FROM
                    public.justificaciones j

                INNER JOIN
                    public.registros_asistencia ra
                        ON ra.id =
                           j.id_registro_asistencia

                INNER JOIN
                    public.becarios b
                        ON b.id =
                           ra.id_becario

                LEFT JOIN
                    public.archivos af
                        ON af.id =
                           j.id_archivo_fut

                WHERE
                    j.id = $1

                FOR UPDATE
                    OF j, ra
                `,
                [
                    idJustificacion
                ]
            );

        const solicitud =
            resultadoBloqueo
                .rows[0];

        if (!solicitud) {
            await client.query(
                'ROLLBACK'
            );

            transaccionIniciada =
                false;

            return res
                .status(404)
                .json({
                    ok: false,

                    mensaje:
                        'La justificación solicitada no existe.'
                });
        }

        if (
            solicitud.estado !==
            'pendiente'
        ) {
            await client.query(
                'ROLLBACK'
            );

            transaccionIniciada =
                false;

            return res
                .status(409)
                .json({
                    ok: false,

                    codigo:
                        'JUSTIFICACION_YA_REVISADA',

                    mensaje:
                        'Esta justificación ya fue revisada por otro usuario.',

                    estadoActual:
                        solicitud.estado
                });
        }

        if (
            decision ===
            'aprobada'
        ) {
            const futDisponible =
                Boolean(
                    solicitud.fut_id &&
                    solicitud.fut_activo &&
                    solicitud.fut_mime_type ===
                        'application/pdf'
                );

            if (!futDisponible) {
                await client.query(
                    'ROLLBACK'
                );

                transaccionIniciada =
                    false;

                return res
                    .status(409)
                    .json({
                        ok: false,

                        codigo:
                            'FUT_NO_DISPONIBLE',

                        mensaje:
                            'No se puede aprobar la solicitud porque el FUT no está disponible en PostgreSQL.'
                    });
            }

            if (
                solicitud
                    .estado_asistencia !==
                'falta_injustificada'
            ) {
                await client.query(
                    'ROLLBACK'
                );

                transaccionIniciada =
                    false;

                return res
                    .status(409)
                    .json({
                        ok: false,

                        codigo:
                            'ASISTENCIA_NO_APROBABLE',

                        mensaje:
                            'La asistencia relacionada ya no se encuentra como falta injustificada.',

                        estadoAsistencia:
                            solicitud
                                .estado_asistencia
                    });
            }
        }

        const resultadoActualizacion =
            await client.query(
                `
                UPDATE
                    public.justificaciones

                SET
                    estado =
                        $2::public.estado_justificacion,

                    fecha_revision =
                        CURRENT_TIMESTAMP,

                    revisado_por =
                        $3,

                    observaciones_revision =
                        $4

                WHERE
                    id = $1

                    AND
                    estado =
                        'pendiente'
                        ::public.estado_justificacion

                RETURNING
                    id
                `,
                [
                    idJustificacion,
                    decision,
                    req.usuario.id,
                    observaciones ||
                    null
                ]
            );

        if (
            resultadoActualizacion
                .rowCount !==
            1
        ) {
            await client.query(
                'ROLLBACK'
            );

            transaccionIniciada =
                false;

            return res
                .status(409)
                .json({
                    ok: false,

                    codigo:
                        'JUSTIFICACION_YA_REVISADA',

                    mensaje:
                        'La solicitud cambió mientras se procesaba. Actualice la pantalla e inténtelo nuevamente.'
                });
        }

        const estadoAsistencia =
            decision ===
            'aprobada'
                ? 'falta_justificada'
                : 'falta_injustificada';

        await client.query(
            `
            UPDATE
                public.registros_asistencia

            SET
                estado =
                    $2::public.estado_asistencia,

                hora_registro =
                    NULL,

                actualizado_por =
                    $3,

                actualizado_at =
                    CURRENT_TIMESTAMP

            WHERE
                id = $1
            `,
            [
                solicitud
                    .id_registro_asistencia,

                estadoAsistencia,

                req.usuario.id
            ]
        );

        const contadorOficial =
            await sincronizarContadorFaltas(
                client,
                {
                    idBecario:
                        Number(
                            solicitud
                                .id_becario
                        ),

                    servicio:
                        solicitud
                            .servicio,

                    fecha:
                        normalizarFechaBaseDatos(
                            solicitud
                                .fecha
                        )
                }
            );

        const contadorFaltas =
            adaptarContadorFaltasRespuesta(
                contadorOficial
            );

        const notificacion =
            await crearNotificacionResolucion(
                client,
                {
                    idUsuarioBecario:
                        Number(
                            solicitud
                                .id_usuario_becario
                        ),

                    decision,

                    fechaAsistencia:
                        normalizarFechaBaseDatos(
                            solicitud
                                .fecha
                        ),

                    servicio:
                        solicitud
                            .servicio
                }
            );

        const detalleActualizado =
            await consultarDetalleJustificacion(
                client,
                idJustificacion
            );

        await client.query(
            'COMMIT'
        );

        transaccionIniciada =
            false;

        res.setHeader(
            'Cache-Control',
            'private, no-store'
        );

        return res
            .status(200)
            .json({
                ok: true,

                mensaje:
                    decision ===
                    'aprobada'
                        ? 'La justificación fue aprobada correctamente.'
                        : 'La justificación fue rechazada correctamente.',

                operacion:
                    decision,

                justificacion:
                    transformarJustificacion(
                        detalleActualizado,
                        true
                    ),

                contadorFaltas,

                notificacion
            });

    } catch (error) {
        if (
            transaccionIniciada
        ) {
            try {
                await client.query(
                    'ROLLBACK'
                );

            } catch (
                errorRollback
            ) {
                console.error(
                    'Error realizando rollback de justificación:',
                    errorRollback
                );
            }
        }

        console.error(
            `Error resolviendo justificación como ${decision}:`,
            error
        );

        if (
            error instanceof
            FaltasServiceError
        ) {
            return res
                .status(
                    error.status ||
                    400
                )
                .json({
                    ok: false,

                    codigo:
                        error.codigo,

                    mensaje:
                        error.message,

                    detalles:
                        error.detalles ||
                        null
                });
        }

        if (
            error.code ===
            '23514'
        ) {
            return res
                .status(400)
                .json({
                    ok: false,

                    mensaje:
                        'La resolución no cumple las reglas de consistencia de la base de datos.'
                });
        }

        if (
            error.code ===
            '23503'
        ) {
            return res
                .status(400)
                .json({
                    ok: false,

                    mensaje:
                        'No fue posible relacionar la resolución con el usuario, la asistencia o el documento.'
                });
        }

        if (
            error.code ===
            '23502'
        ) {
            return res
                .status(400)
                .json({
                    ok: false,

                    mensaje:
                        'Falta información obligatoria para resolver la justificación.'
                });
        }

        if (
            error.code ===
            '22P02'
        ) {
            return res
                .status(400)
                .json({
                    ok: false,

                    mensaje:
                        'El estado o tipo recibido no es válido.'
                });
        }

        return res
            .status(500)
            .json({
                ok: false,

                mensaje:
                    'Ocurrió un error interno al resolver la justificación.'
            });

    } finally {
        client.release();
    }
}

/* =========================================================
   POST /api/asistenta/justificaciones/:id/aprobar
========================================================= */

router.post(
    '/:id/aprobar',
    (
        req,
        res
    ) =>
        resolverJustificacion(
            req,
            res,
            'aprobada'
        )
);

/* =========================================================
   POST /api/asistenta/justificaciones/:id/rechazar
========================================================= */

router.post(
    '/:id/rechazar',
    (
        req,
        res
    ) =>
        resolverJustificacion(
            req,
            res,
            'rechazada'
        )
);

module.exports = router;