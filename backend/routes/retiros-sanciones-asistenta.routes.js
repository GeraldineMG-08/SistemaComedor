'use strict';

const express = require('express');
const pool = require('../config/db');

const {
    verificarToken
} = require('../middlewares/authMiddleware');

const {
    FaltasServiceError,
    CAUSALES_RETIRO,
    ESTADOS_REVISION,
    obtenerHistorialEvaluacion,
    sincronizarCasosPendientesConBeneficios,
    validarCasoParaDecision,
    validarUsuarioAsistentaSocial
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

const SERVICIOS_PERMITIDOS = new Set([
    'todos',
    'desayuno',
    'almuerzo'
]);

const ESTADOS_CASO_PERMITIDOS = new Set([
    'todos',
    'pendiente',
    'atendido',
    'descartado'
]);

const CAUSALES_PERMITIDAS = new Set([
    'todos',
    'faltas_consecutivas',
    'faltas_acumuladas_mes',
    'ambas'
]);

const ORIGENES_PERMITIDOS = new Set([
    'todos',
    'calculado',
    'historico_importado'
]);

const ORDENES_CASOS_PERMITIDOS = Object.freeze({
    fecha_deteccion: 'cf.fecha_deteccion',
    becario: 'pe.apellido_paterno',
    periodo: 'cf.anio',
    servicio: 'cf.servicio',
    causal: 'cf.causal_detectada',
    estado: 'cf.estado_revision',
    faltas: 'cf.faltas_acumuladas_mes'
});

const ORDENES_HISTORIAL_PERMITIDOS = Object.freeze({
    fecha_sancion: 'hs.fecha_sancion',
    becario: 'pe.apellido_paterno',
    periodo: 'hs.anio',
    servicio: 'hs.servicio',
    causal: 'hs.causal',
    tipo: 'ts.nombre'
});

const MAXIMO_BUSQUEDA = 120;
const MAXIMO_OBSERVACION = 600;
const MINIMO_OBSERVACION = 5;

const ETIQUETAS_SERVICIO = Object.freeze({
    desayuno: 'Desayuno',
    almuerzo: 'Almuerzo'
});

const ETIQUETAS_CAUSAL = Object.freeze({
    faltas_consecutivas:
        'Tres faltas injustificadas consecutivas',

    faltas_acumuladas_mes:
        'Cinco faltas injustificadas acumuladas en el mes',

    ambas:
        'Tres faltas consecutivas y cinco acumuladas en el mes'
});

const ETIQUETAS_ESTADO_REVISION = Object.freeze({
    pendiente: 'Pendiente',
    atendido: 'Atendido',
    descartado: 'Descartado'
});

const ETIQUETAS_ORIGEN = Object.freeze({
    calculado: 'Calculado por el sistema',
    historico_importado: 'Histórico importado'
});

/* =========================================================
   FUNCIONES AUXILIARES
========================================================= */

function normalizarTexto(
    valor,
    longitudMaxima = 150
) {
    if (
        valor === null ||
        valor === undefined
    ) {
        return '';
    }

    return String(valor)
        .trim()
        .slice(
            0,
            longitudMaxima
        );
}

function obtenerEnteroPositivo(valor) {
    const numero = Number(valor);

    if (
        !Number.isSafeInteger(numero) ||
        numero <= 0
    ) {
        return null;
    }

    return numero;
}

function obtenerPagina(valor) {
    const pagina = Number(valor);

    return (
        Number.isSafeInteger(pagina) &&
        pagina > 0
    )
        ? pagina
        : 1;
}

function obtenerLimite(valor) {
    const limite = Number(valor);

    return LIMITES_PERMITIDOS.has(limite)
        ? limite
        : 5;
}

function normalizarOpcion(
    valor,
    opciones,
    valorPredeterminado
) {
    const opcion = normalizarTexto(
        valor,
        80
    ).toLowerCase();

    return opciones.has(opcion)
        ? opcion
        : valorPredeterminado;
}

function normalizarDireccion(valor) {
    return normalizarTexto(
        valor,
        4
    ).toLowerCase() === 'asc'
        ? 'ASC'
        : 'DESC';
}

function normalizarPeriodo(valor) {
    const periodo = normalizarTexto(
        valor,
        20
    ).toLowerCase();

    if (
        periodo === '' ||
        periodo === 'todos'
    ) {
        return 'todos';
    }

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)) {
        return 'todos';
    }

    return periodo;
}

function normalizarFechaBaseDatos(valor) {
    if (!valor) {
        return null;
    }

    if (valor instanceof Date) {
        return valor
            .toISOString()
            .slice(0, 10);
    }

    return String(valor)
        .slice(0, 10);
}

function obtenerFechaActualPeru() {
    const partes = new Intl.DateTimeFormat(
        'en-CA',
        {
            timeZone: ZONA_HORARIA,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }
    ).formatToParts(new Date());

    const valores = Object.fromEntries(
        partes.map((parte) => [
            parte.type,
            parte.value
        ])
    );

    return (
        `${valores.year}-` +
        `${valores.month}-` +
        `${valores.day}`
    );
}

function obtenerNombreMes(mes) {
    const numeroMes = Number(mes);

    if (
        !Number.isInteger(numeroMes) ||
        numeroMes < 1 ||
        numeroMes > 12
    ) {
        return '';
    }

    const nombre = new Intl.DateTimeFormat(
        'es-PE',
        {
            month: 'long',
            timeZone: 'UTC'
        }
    ).format(
        new Date(
            Date.UTC(
                2026,
                numeroMes - 1,
                1
            )
        )
    );

    return (
        nombre.charAt(0).toUpperCase() +
        nombre.slice(1)
    );
}

function obtenerEtiquetaPeriodo(
    mes,
    anio
) {
    return `${obtenerNombreMes(mes)} ${anio}`;
}

function generarIniciales(
    nombres,
    apellidoPaterno
) {
    const inicialNombre = normalizarTexto(
        nombres,
        100
    ).charAt(0);

    const inicialApellido = normalizarTexto(
        apellidoPaterno,
        100
    ).charAt(0);

    return (
        `${inicialNombre}${inicialApellido}`
            .toUpperCase() ||
        'BE'
    );
}

function numeroSeguro(
    valor,
    predeterminado = 0
) {
    const numero = Number(valor);

    return Number.isFinite(numero)
        ? numero
        : predeterminado;
}

function normalizarObservacion(valor) {
    const observacion = normalizarTexto(
        valor,
        MAXIMO_OBSERVACION
    );

    if (
        observacion.length <
        MINIMO_OBSERVACION
    ) {
        throw new FaltasServiceError({
            codigo:
                'OBSERVACION_REQUERIDA',

            mensaje:
                `La observación debe tener al menos ${MINIMO_OBSERVACION} caracteres.`,

            status:
                400
        });
    }

    return observacion;
}

function obtenerObservacionBody(body) {
    return normalizarObservacion(
        body?.observacionRevision ??
        body?.motivoDetallado ??
        body?.observacion
    );
}

function construirWhere(condiciones) {
    return condiciones.length > 0
        ? `WHERE ${condiciones.join('\n AND ')}`
        : '';
}

function crearConstructorFiltros() {
    const condiciones = [];
    const parametros = [];

    function agregarParametro(valor) {
        parametros.push(valor);
        return `$${parametros.length}`;
    }

    return {
        condiciones,
        parametros,
        agregarParametro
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
    const idUsuario = obtenerEnteroPositivo(
        req.usuario?.id ??
        req.usuario?.id_usuario
    );

    const rol = normalizarTexto(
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

    if (rol !== 'asistenta_social') {
        return res
            .status(403)
            .json({
                ok: false,
                mensaje:
                    'No tiene autorización para gestionar retiros y sanciones.'
            });
    }

    req.usuario = {
        ...(req.usuario || {}),
        id: idUsuario,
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

const CATALOGO_SERVICIOS = [
    {
        valor: 'todos',
        etiqueta: 'Todos los servicios'
    },
    {
        valor: 'desayuno',
        etiqueta: 'Desayuno'
    },
    {
        valor: 'almuerzo',
        etiqueta: 'Almuerzo'
    }
];

const CATALOGO_ESTADOS_CASO = [
    {
        valor: 'todos',
        etiqueta: 'Todos los estados'
    },
    ...Object.entries(
        ETIQUETAS_ESTADO_REVISION
    ).map(([
        valor,
        etiqueta
    ]) => ({
        valor,
        etiqueta
    }))
];

const CATALOGO_CAUSALES = [
    {
        valor: 'todos',
        etiqueta: 'Todas las causales'
    },
    ...Object.entries(
        ETIQUETAS_CAUSAL
    ).map(([
        valor,
        etiqueta
    ]) => ({
        valor,
        etiqueta
    }))
];

const CATALOGO_ORIGENES = [
    {
        valor: 'todos',
        etiqueta: 'Todos los orígenes'
    },
    ...Object.entries(
        ETIQUETAS_ORIGEN
    ).map(([
        valor,
        etiqueta
    ]) => ({
        valor,
        etiqueta
    }))
];

async function obtenerCatalogos(
    ejecutor = pool
) {
    const [
        resultadoEscuelas,
        resultadoPeriodos,
        resultadoTipos
    ] = await Promise.all([
        ejecutor.query(
            `
            SELECT
                ep.id,
                ep.nombre_escuela AS nombre,
                COUNT(DISTINCT cf.id)::INTEGER AS cantidad_casos
            FROM public.escuelas_profesionales ep
            LEFT JOIN public.padron_estudiantes pe
                ON pe.id_escuela = ep.id
            LEFT JOIN public.becarios b
                ON b.id_estudiante = pe.id
            LEFT JOIN public.contador_faltas cf
                ON cf.id_becario = b.id
               AND cf.estado_revision IS NOT NULL
            GROUP BY
                ep.id,
                ep.nombre_escuela
            ORDER BY
                ep.nombre_escuela ASC
            `
        ),

        ejecutor.query(
            `
            SELECT DISTINCT
                cf.anio,
                cf.mes
            FROM public.contador_faltas cf
            WHERE cf.estado_revision IS NOT NULL
            ORDER BY
                cf.anio DESC,
                cf.mes DESC
            `
        ),

        ejecutor.query(
            `
            SELECT
                ts.id,
                BTRIM(ts.codigo::TEXT) AS codigo,
                ts.nombre,
                ts.descripcion,
                ts.es_definitiva,
                ts.retira_servicio
            FROM public.tipos_sanciones ts
            ORDER BY
                ts.retira_servicio DESC,
                ts.nombre ASC,
                ts.id ASC
            `
        )
    ]);

    return {
        estadosCasos:
            CATALOGO_ESTADOS_CASO,

        servicios:
            CATALOGO_SERVICIOS,

        causales:
            CATALOGO_CAUSALES,

        origenes:
            CATALOGO_ORIGENES,

        periodos: [
            {
                valor: 'todos',
                etiqueta: 'Todos los periodos'
            },
            ...resultadoPeriodos.rows.map(
                (fila) => ({
                    valor:
                        `${fila.anio}-${String(fila.mes).padStart(2, '0')}`,

                    etiqueta:
                        obtenerEtiquetaPeriodo(
                            fila.mes,
                            fila.anio
                        )
                })
            )
        ],

        escuelas:
            resultadoEscuelas.rows.map(
                (fila) => ({
                    id: Number(fila.id),
                    nombre: fila.nombre,
                    cantidadCasos:
                        Number(
                            fila.cantidad_casos ||
                            0
                        )
                })
            ),

        tiposSanciones:
            resultadoTipos.rows.map(
                (fila) => ({
                    id: Number(fila.id),
                    codigo: fila.codigo,
                    nombre: fila.nombre,
                    descripcion:
                        fila.descripcion ||
                        null,
                    esDefinitiva:
                        Boolean(
                            fila.es_definitiva
                        ),
                    retiraServicio:
                        Boolean(
                            fila.retira_servicio
                        )
                })
            ),

        limites:
            Array.from(
                LIMITES_PERMITIDOS
            )
    };
}

/* =========================================================
   CONSULTA BASE DE CASOS
========================================================= */

const SELECT_CASOS = `
    SELECT
        cf.id AS id_caso,
        cf.id_becario,
        cf.servicio::TEXT AS servicio,
        cf.mes,
        cf.anio,
        cf.faltas_consecutivas,
        cf.faltas_acumuladas_mes,
        cf.alerta_retiro,
        cf.causal_detectada::TEXT AS causal_detectada,
        cf.estado_revision::TEXT AS estado_revision,
        cf.fecha_deteccion,
        cf.fecha_revision,
        cf.revisado_por,
        cf.observacion_revision,
        cf.notificado,
        cf.origen::TEXT AS origen,
        cf.ultima_recalculacion,

        b.id_usuario AS id_usuario_becario,
        BTRIM(b.codigo_becario::TEXT) AS codigo_becario,
        b.estado::TEXT AS estado_becario,
        b.tiene_desayuno,
        b.tiene_almuerzo,
        b.tipo_retiro::TEXT AS tipo_retiro,
        b.fecha_retiro,
        b.retirado_por,

        pe.id AS id_estudiante,
        BTRIM(pe.codigo_universitario::TEXT) AS codigo_universitario,
        BTRIM(pe.dni::TEXT) AS dni,
        BTRIM(pe.nombres::TEXT) AS nombres,
        BTRIM(pe.apellido_paterno::TEXT) AS apellido_paterno,
        BTRIM(pe.apellido_materno::TEXT) AS apellido_materno,
        pe.sexo,
        pe.ciclo_actual,
        pe.promedio_ponderado,

        ep.id AS id_escuela,
        ep.nombre_escuela,

        f.id AS id_facultad,
        f.nombre_facultad,

        ultima_falta.fecha AS fecha_ultima_falta,
        ultima_falta.id AS id_ultima_falta,

        COALESCE(
            justificaciones_pendientes.cantidad,
            0
        )::INTEGER AS cantidad_justificaciones_pendientes,

        BTRIM(ur.codigo_usuario::TEXT) AS codigo_revisor,

        COALESCE(
            NULLIF(
                CONCAT_WS(
                    ' ',
                    BTRIM(pa.nombres),
                    BTRIM(pa.apellidos)
                ),
                ''
            ),
            BTRIM(ur.codigo_usuario::TEXT)
        ) AS nombre_revisor,

        hs.id AS id_sancion,
        hs.fecha_sancion,
        hs.motivo_detallado,
        hs.retiro_servicio,

        ts.id AS id_tipo_sancion,
        BTRIM(ts.codigo::TEXT) AS codigo_tipo_sancion,
        ts.nombre AS nombre_tipo_sancion

    FROM public.contador_faltas cf

    INNER JOIN public.becarios b
        ON b.id = cf.id_becario

    INNER JOIN public.padron_estudiantes pe
        ON pe.id = b.id_estudiante

    INNER JOIN public.escuelas_profesionales ep
        ON ep.id = pe.id_escuela

    LEFT JOIN public.facultades f
        ON f.id = ep.id_facultad

    LEFT JOIN public.usuarios ur
        ON ur.id = cf.revisado_por

    LEFT JOIN LATERAL (
        SELECT
            p.nombres,
            p.apellidos
        FROM public.personal_administrativo p
        WHERE p.id_usuario = cf.revisado_por
        ORDER BY p.id ASC
        LIMIT 1
    ) pa
        ON TRUE

    LEFT JOIN LATERAL (
        SELECT
            ra.id,
            ra.fecha
        FROM public.registros_asistencia ra
        WHERE ra.id_becario = cf.id_becario
          AND ra.servicio::TEXT = cf.servicio::TEXT
          AND EXTRACT(MONTH FROM ra.fecha)::SMALLINT = cf.mes
          AND EXTRACT(YEAR FROM ra.fecha)::SMALLINT = cf.anio
          AND ra.estado =
              'falta_injustificada'::public.estado_asistencia
        ORDER BY
            ra.fecha DESC,
            ra.id DESC
        LIMIT 1
    ) ultima_falta
        ON TRUE

    LEFT JOIN LATERAL (
        SELECT
            COUNT(j.id)::INTEGER AS cantidad
        FROM public.justificaciones j
        INNER JOIN public.registros_asistencia ra
            ON ra.id = j.id_registro_asistencia
        WHERE ra.id_becario = cf.id_becario
          AND ra.servicio::TEXT = cf.servicio::TEXT
          AND EXTRACT(MONTH FROM ra.fecha)::SMALLINT = cf.mes
          AND EXTRACT(YEAR FROM ra.fecha)::SMALLINT = cf.anio
          AND j.estado =
              'pendiente'::public.estado_justificacion
    ) justificaciones_pendientes
        ON TRUE

    LEFT JOIN public.historial_sanciones hs
        ON hs.id_contador_faltas = cf.id

    LEFT JOIN public.tipos_sanciones ts
        ON ts.id = hs.id_tipo_sancion
`;

function transformarCaso(fila) {
    const servicio = fila.servicio;
    const causal = fila.causal_detectada;
    const estadoRevision = fila.estado_revision;
    const origen = fila.origen;

    const cantidadPendientes = Number(
        fila.cantidad_justificaciones_pendientes ||
        0
    );

    const servicioHabilitado = servicio === 'desayuno'
        ? Boolean(fila.tiene_desayuno)
        : Boolean(fila.tiene_almuerzo);

    const casoPendiente =
        estadoRevision === 'pendiente';

    const casoCalculado =
        origen === 'calculado';

    const puedeResolver = Boolean(
        casoPendiente &&
        casoCalculado &&
        fila.alerta_retiro &&
        servicioHabilitado &&
        cantidadPendientes === 0
    );

    const nombres = fila.nombres || '';
    const apellidoPaterno =
        fila.apellido_paterno || '';
    const apellidoMaterno =
        fila.apellido_materno || '';

    return {
        idCaso:
            Number(fila.id_caso),

        idContadorFaltas:
            Number(fila.id_caso),

        becario: {
            idBecario:
                Number(fila.id_becario),

            idUsuario:
                fila.id_usuario_becario === null
                    ? null
                    : Number(
                        fila.id_usuario_becario
                    ),

            idEstudiante:
                Number(fila.id_estudiante),

            codigoBecario:
                fila.codigo_becario || '',

            codigoUniversitario:
                fila.codigo_universitario || '',

            dni:
                fila.dni || '',

            nombres,

            apellidoPaterno,

            apellidoMaterno,

            nombreCompleto:
                [
                    nombres,
                    apellidoPaterno,
                    apellidoMaterno
                ]
                    .filter(Boolean)
                    .join(' '),

            iniciales:
                generarIniciales(
                    nombres,
                    apellidoPaterno
                ),

            sexo:
                fila.sexo || null,

            cicloActual:
                fila.ciclo_actual === null
                    ? null
                    : Number(
                        fila.ciclo_actual
                    ),

            promedioPonderado:
                fila.promedio_ponderado === null
                    ? null
                    : Number(
                        fila.promedio_ponderado
                    ),

            estado:
                fila.estado_becario || null,

            escuela: {
                id:
                    Number(fila.id_escuela),

                nombre:
                    fila.nombre_escuela || ''
            },

            facultad: {
                id:
                    fila.id_facultad === null
                        ? null
                        : Number(
                            fila.id_facultad
                        ),

                nombre:
                    fila.nombre_facultad || ''
            }
        },

        beneficio: {
            desayuno:
                Boolean(
                    fila.tiene_desayuno
                ),

            almuerzo:
                Boolean(
                    fila.tiene_almuerzo
                ),

            servicioEvaluadoHabilitado:
                servicioHabilitado,

            tipoRetiroGeneral:
                fila.tipo_retiro || null,

            fechaRetiroGeneral:
                normalizarFechaBaseDatos(
                    fila.fecha_retiro
                ),

            retiradoPor:
                fila.retirado_por === null
                    ? null
                    : Number(
                        fila.retirado_por
                    )
        },

        servicio,

        servicioEtiqueta:
            ETIQUETAS_SERVICIO[servicio] ||
            servicio,

        periodo: {
            mes:
                Number(fila.mes),

            anio:
                Number(fila.anio),

            valor:
                `${fila.anio}-${String(fila.mes).padStart(2, '0')}`,

            etiqueta:
                obtenerEtiquetaPeriodo(
                    fila.mes,
                    fila.anio
                )
        },

        faltas: {
            consecutivas:
                Number(
                    fila.faltas_consecutivas ||
                    0
                ),

            acumuladasMes:
                Number(
                    fila.faltas_acumuladas_mes ||
                    0
                )
        },

        causal,

        causalEtiqueta:
            ETIQUETAS_CAUSAL[causal] ||
            CAUSALES_RETIRO[causal] ||
            causal ||
            null,

        alertaRetiro:
            Boolean(
                fila.alerta_retiro
            ),

        estadoRevision,

        estadoRevisionEtiqueta:
            ETIQUETAS_ESTADO_REVISION[
                estadoRevision
            ] ||
            ESTADOS_REVISION[
                estadoRevision
            ] ||
            estadoRevision ||
            null,

        origen,

        origenEtiqueta:
            ETIQUETAS_ORIGEN[origen] ||
            origen,

        fechaDeteccion:
            fila.fecha_deteccion || null,

        fechaRevision:
            fila.fecha_revision || null,

        ultimaRecalculacion:
            fila.ultima_recalculacion || null,

        ultimaFalta: fila.id_ultima_falta
            ? {
                idRegistro:
                    Number(
                        fila.id_ultima_falta
                    ),

                fecha:
                    normalizarFechaBaseDatos(
                        fila.fecha_ultima_falta
                    )
            }
            : null,

        justificacionesPendientes: {
            cantidad:
                cantidadPendientes,

            existen:
                cantidadPendientes > 0
        },

        revision: {
            revisadoPor:
                fila.revisado_por === null
                    ? null
                    : Number(
                        fila.revisado_por
                    ),

            codigoRevisor:
                fila.codigo_revisor || null,

            nombreRevisor:
                fila.nombre_revisor || null,

            observacion:
                fila.observacion_revision || null
        },

        sancion: fila.id_sancion
            ? {
                id:
                    Number(
                        fila.id_sancion
                    ),

                fecha:
                    fila.fecha_sancion,

                motivo:
                    fila.motivo_detallado,

                retiroServicio:
                    Boolean(
                        fila.retiro_servicio
                    ),

                tipo: {
                    id:
                        Number(
                            fila.id_tipo_sancion
                        ),

                    codigo:
                        fila.codigo_tipo_sancion,

                    nombre:
                        fila.nombre_tipo_sancion
                }
            }
            : null,

        bloqueos: {
            tieneJustificacionesPendientes:
                cantidadPendientes > 0,

            servicioYaRetirado:
                !servicioHabilitado,

            casoHistorico:
                !casoCalculado,

            casoYaResuelto:
                !casoPendiente,

            causalNoVigente:
                !fila.alerta_retiro
        },

        permisos: {
            puedeRevisar:
                casoPendiente,

            puedeRetirarServicio:
                puedeResolver,

            puedeDescartar:
                puedeResolver,

            soloLectura:
                !casoPendiente ||
                !casoCalculado
        },

        notificado:
            Boolean(
                fila.notificado
            )
    };
}

/* =========================================================
   FILTROS DE CASOS
========================================================= */

function construirFiltrosCasos({
    buscar,
    servicio,
    causal,
    estado,
    origen,
    periodo,
    escuela
}) {
    const constructor =
        crearConstructorFiltros();

    const {
        condiciones,
        parametros,
        agregarParametro
    } = constructor;

    condiciones.push(
        'cf.estado_revision IS NOT NULL'
    );

    if (buscar) {
        const referencia = agregarParametro(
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

                OR BTRIM(pe.codigo_universitario::TEXT)
                    ILIKE ${referencia}

                OR BTRIM(b.codigo_becario::TEXT)
                    ILIKE ${referencia}

                OR BTRIM(pe.dni::TEXT)
                    ILIKE ${referencia}
            )
            `
        );
    }

    if (servicio !== 'todos') {
        const referencia = agregarParametro(
            servicio
        );

        condiciones.push(
            `cf.servicio::TEXT = ${referencia}`
        );
    }

    if (causal !== 'todos') {
        const referencia = agregarParametro(
            causal
        );

        condiciones.push(
            `cf.causal_detectada::TEXT = ${referencia}`
        );
    }

    if (estado !== 'todos') {
        const referencia = agregarParametro(
            estado
        );

        condiciones.push(
            `cf.estado_revision::TEXT = ${referencia}`
        );
    }

    if (estado === 'pendiente') {
        condiciones.push(
            `
            (
                (
                    cf.servicio =
                        'desayuno'::public.servicio_comedor

                    AND b.tiene_desayuno
                )

                OR

                (
                    cf.servicio =
                        'almuerzo'::public.servicio_comedor

                    AND b.tiene_almuerzo
                )
            )
            `
        );
    }

    if (origen !== 'todos') {
        const referencia = agregarParametro(
            origen
        );

        condiciones.push(
            `cf.origen::TEXT = ${referencia}`
        );
    }

    if (periodo !== 'todos') {
        const [
            anio,
            mes
        ] = periodo
            .split('-')
            .map(Number);

        const referenciaAnio =
            agregarParametro(anio);

        const referenciaMes =
            agregarParametro(mes);

        condiciones.push(
            `cf.anio = ${referenciaAnio}`
        );

        condiciones.push(
            `cf.mes = ${referenciaMes}`
        );
    }

    if (escuela !== 'todos') {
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
                `ep.id = ${referencia}`
            );
        }
    }

    return {
        condiciones,
        parametros
    };
}

async function obtenerResumenCasos(
    ejecutor,
    filtrosSinEstado
) {
    const resultado = await ejecutor.query(
        `
        SELECT
            COUNT(*)::INTEGER AS casos_detectados,

            COUNT(*) FILTER (
                WHERE cf.estado_revision =
                    'pendiente'::public.estado_revision_caso_retiro

                  AND (
                      (
                          cf.servicio =
                              'desayuno'::public.servicio_comedor

                          AND b.tiene_desayuno
                      )

                      OR

                      (
                          cf.servicio =
                              'almuerzo'::public.servicio_comedor

                          AND b.tiene_almuerzo
                      )
                  )
            )::INTEGER AS pendientes_revision,

            COUNT(*) FILTER (
                WHERE cf.estado_revision =
                    'atendido'::public.estado_revision_caso_retiro
            )::INTEGER AS atendidos,

            COUNT(*) FILTER (
                WHERE cf.estado_revision =
                    'descartado'::public.estado_revision_caso_retiro
            )::INTEGER AS descartados,

            COUNT(*) FILTER (
                WHERE cf.estado_revision =
                    'pendiente'::public.estado_revision_caso_retiro

                  AND (
                      (
                          cf.servicio =
                              'desayuno'::public.servicio_comedor

                          AND b.tiene_desayuno
                      )

                      OR

                      (
                          cf.servicio =
                              'almuerzo'::public.servicio_comedor

                          AND b.tiene_almuerzo
                      )
                  )

                  AND EXISTS (
                      SELECT 1
                      FROM public.justificaciones j
                      INNER JOIN public.registros_asistencia ra
                          ON ra.id = j.id_registro_asistencia
                      WHERE ra.id_becario = cf.id_becario
                        AND ra.servicio::TEXT = cf.servicio::TEXT
                        AND EXTRACT(MONTH FROM ra.fecha)::SMALLINT = cf.mes
                        AND EXTRACT(YEAR FROM ra.fecha)::SMALLINT = cf.anio
                        AND j.estado =
                            'pendiente'::public.estado_justificacion
                  )
            )::INTEGER AS bloqueados_justificacion

        FROM public.contador_faltas cf
        INNER JOIN public.becarios b
            ON b.id = cf.id_becario
        INNER JOIN public.padron_estudiantes pe
            ON pe.id = b.id_estudiante
        INNER JOIN public.escuelas_profesionales ep
            ON ep.id = pe.id_escuela

        ${construirWhere(
            filtrosSinEstado.condiciones
        )}
        `,
        filtrosSinEstado.parametros
    );

    const resultadoBecarios = await ejecutor.query(
        `
        SELECT
            COUNT(*) FILTER (
                WHERE estado =
                    'suspendido_temporal'::public.estado_becario
            )::INTEGER AS suspendidos_temporales,

            COUNT(*) FILTER (
                WHERE estado =
                    'retirado'::public.estado_becario
            )::INTEGER AS retirados,

            COUNT(*) FILTER (
                WHERE estado =
                    'activo'::public.estado_becario
                  AND (
                      tiene_desayuno <> tiene_almuerzo
                  )
            )::INTEGER AS retiros_parciales

        FROM public.becarios
        `
    );

    const casos = resultado.rows[0] || {};
    const becarios =
        resultadoBecarios.rows[0] || {};

    return {
        casosDetectados:
            Number(
                casos.casos_detectados ||
                0
            ),

        pendientesRevision:
            Number(
                casos.pendientes_revision ||
                0
            ),

        bloqueadosJustificacion:
            Number(
                casos.bloqueados_justificacion ||
                0
            ),

        atendidos:
            Number(
                casos.atendidos ||
                0
            ),

        descartados:
            Number(
                casos.descartados ||
                0
            ),

        suspendidosTemporales:
            Number(
                becarios.suspendidos_temporales ||
                0
            ),

        retirados:
            Number(
                becarios.retirados ||
                0
            ),

        retirosParciales:
            Number(
                becarios.retiros_parciales ||
                0
            )
    };
}

/* =========================================================
   RESPUESTA DEL LISTADO DE CASOS
========================================================= */

async function listarCasos(req, res) {
    try {
        const buscar = normalizarTexto(
            req.query.buscar,
            MAXIMO_BUSQUEDA
        );

        const servicio = normalizarOpcion(
            req.query.servicio,
            SERVICIOS_PERMITIDOS,
            'todos'
        );

        const causal = normalizarOpcion(
            req.query.causal,
            CAUSALES_PERMITIDAS,
            'todos'
        );

        const estado = normalizarOpcion(
            req.query.estado,
            ESTADOS_CASO_PERMITIDOS,
            'pendiente'
        );

        const origen = normalizarOpcion(
            req.query.origen,
            ORIGENES_PERMITIDOS,
            'todos'
        );

        const periodo = normalizarPeriodo(
            req.query.periodo
        );

        const escuela = req.query.escuela === undefined
            ? 'todos'
            : String(req.query.escuela);

        const paginaSolicitada =
            obtenerPagina(
                req.query.pagina
            );

        const limite = obtenerLimite(
            req.query.limite
        );

        const ordenSolicitado = normalizarTexto(
            req.query.orden,
            40
        ).toLowerCase();

        const columnaOrden =
            ORDENES_CASOS_PERMITIDOS[
                ordenSolicitado
            ] ||
            ORDENES_CASOS_PERMITIDOS
                .fecha_deteccion;

        const direccion = normalizarDireccion(
            req.query.direccion
        );

        const filtros = construirFiltrosCasos({
            buscar,
            servicio,
            causal,
            estado,
            origen,
            periodo,
            escuela
        });

        const filtrosResumen = construirFiltrosCasos({
            buscar,
            servicio,
            causal,
            estado: 'todos',
            origen,
            periodo,
            escuela
        });

        const consultaConteo = `
            SELECT
                COUNT(*)::INTEGER AS total
            FROM public.contador_faltas cf
            INNER JOIN public.becarios b
                ON b.id = cf.id_becario
            INNER JOIN public.padron_estudiantes pe
                ON pe.id = b.id_estudiante
            INNER JOIN public.escuelas_profesionales ep
                ON ep.id = pe.id_escuela
            ${construirWhere(
                filtros.condiciones
            )}
        `;

        const resultadoConteo = await pool.query(
            consultaConteo,
            filtros.parametros
        );

        const totalRegistros = Number(
            resultadoConteo.rows[0]?.total ||
            0
        );

        const totalPaginas = totalRegistros === 0
            ? 0
            : Math.ceil(
                totalRegistros /
                limite
            );

        const pagina = totalPaginas === 0
            ? 1
            : Math.min(
                paginaSolicitada,
                totalPaginas
            );

        const offset = (
            pagina - 1
        ) * limite;

        const parametrosListado = [
            ...filtros.parametros,
            limite,
            offset
        ];

        const parametroLimite =
            `$${parametrosListado.length - 1}`;

        const parametroOffset =
            `$${parametrosListado.length}`;

        const consultaListado = `
            ${SELECT_CASOS}
            ${construirWhere(
                filtros.condiciones
            )}
            ORDER BY
                ${columnaOrden} ${direccion} NULLS LAST,
                cf.anio DESC,
                cf.mes DESC,
                cf.id DESC
            LIMIT ${parametroLimite}
            OFFSET ${parametroOffset}
        `;

        const [
            resultadoListado,
            resumen,
            catalogos
        ] = await Promise.all([
            pool.query(
                consultaListado,
                parametrosListado
            ),
            obtenerResumenCasos(
                pool,
                filtrosResumen
            ),
            obtenerCatalogos(pool)
        ]);

        const desde = totalRegistros === 0
            ? 0
            : offset + 1;

        const hasta = Math.min(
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

                filtrosDisponibles:
                    catalogos,

                filtrosAplicados: {
                    buscar,
                    servicio,
                    causal,
                    estado,
                    origen,
                    periodo,
                    escuela,
                    orden:
                        ordenSolicitado ||
                        'fecha_deteccion',
                    direccion:
                        direccion.toLowerCase()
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

                casos:
                    resultadoListado.rows.map(
                        transformarCaso
                    )
            });

    } catch (error) {
        return manejarError(
            res,
            error,
            'Error cargando casos de retiro:',
            'No fue posible cargar los casos de retiro.'
        );
    }
}

/* =========================================================
   HISTORIAL DE SANCIONES
========================================================= */

const SELECT_HISTORIAL = `
    SELECT
        hs.id AS id_sancion,
        hs.id_becario,
        hs.id_contador_faltas,
        hs.id_tipo_sancion,
        hs.fecha_sancion,
        hs.motivo_detallado,
        hs.sancionado_por,
        hs.servicio::TEXT AS servicio,
        hs.causal::TEXT AS causal,
        hs.mes,
        hs.anio,
        hs.faltas_consecutivas_snapshot,
        hs.faltas_acumuladas_mes_snapshot,
        hs.retiro_servicio,
        hs.origen_registro::TEXT AS origen_registro,

        ts.codigo::TEXT AS codigo_tipo_sancion,
        ts.nombre AS nombre_tipo_sancion,
        ts.descripcion AS descripcion_tipo_sancion,
        ts.es_definitiva,
        ts.retira_servicio,

        b.id_usuario AS id_usuario_becario,
        BTRIM(b.codigo_becario::TEXT) AS codigo_becario,
        b.estado::TEXT AS estado_becario,
        b.tiene_desayuno,
        b.tiene_almuerzo,
        b.tipo_retiro::TEXT AS tipo_retiro,
        b.fecha_retiro,
        b.retirado_por,

        pe.id AS id_estudiante,
        BTRIM(pe.codigo_universitario::TEXT) AS codigo_universitario,
        BTRIM(pe.dni::TEXT) AS dni,
        BTRIM(pe.nombres::TEXT) AS nombres,
        BTRIM(pe.apellido_paterno::TEXT) AS apellido_paterno,
        BTRIM(pe.apellido_materno::TEXT) AS apellido_materno,
        pe.sexo,
        pe.ciclo_actual,
        pe.promedio_ponderado,

        ep.id AS id_escuela,
        ep.nombre_escuela,

        f.id AS id_facultad,
        f.nombre_facultad,

        BTRIM(u.codigo_usuario::TEXT) AS codigo_sancionador,

        COALESCE(
            NULLIF(
                CONCAT_WS(
                    ' ',
                    BTRIM(pa.nombres),
                    BTRIM(pa.apellidos)
                ),
                ''
            ),
            BTRIM(u.codigo_usuario::TEXT)
        ) AS nombre_sancionador

    FROM public.historial_sanciones hs

    INNER JOIN public.tipos_sanciones ts
        ON ts.id = hs.id_tipo_sancion

    INNER JOIN public.becarios b
        ON b.id = hs.id_becario

    INNER JOIN public.padron_estudiantes pe
        ON pe.id = b.id_estudiante

    INNER JOIN public.escuelas_profesionales ep
        ON ep.id = pe.id_escuela

    LEFT JOIN public.facultades f
        ON f.id = ep.id_facultad

    LEFT JOIN public.usuarios u
        ON u.id = hs.sancionado_por

    LEFT JOIN LATERAL (
        SELECT
            p.nombres,
            p.apellidos
        FROM public.personal_administrativo p
        WHERE p.id_usuario = hs.sancionado_por
        ORDER BY p.id ASC
        LIMIT 1
    ) pa
        ON TRUE
`;

function transformarSancion(fila) {
    const nombres = fila.nombres || '';
    const apellidoPaterno =
        fila.apellido_paterno || '';
    const apellidoMaterno =
        fila.apellido_materno || '';

    return {
        idSancion:
            Number(fila.id_sancion),

        idContadorFaltas:
            fila.id_contador_faltas === null
                ? null
                : Number(
                    fila.id_contador_faltas
                ),

        fechaSancion:
            fila.fecha_sancion,

        motivoDetallado:
            fila.motivo_detallado,

        servicio:
            fila.servicio || null,

        servicioEtiqueta:
            fila.servicio
                ? ETIQUETAS_SERVICIO[
                    fila.servicio
                ] || fila.servicio
                : null,

        causal:
            fila.causal || null,

        causalEtiqueta:
            fila.causal
                ? ETIQUETAS_CAUSAL[
                    fila.causal
                ] || fila.causal
                : null,

        periodo: (
            fila.mes !== null &&
            fila.anio !== null
        )
            ? {
                mes:
                    Number(fila.mes),
                anio:
                    Number(fila.anio),
                valor:
                    `${fila.anio}-${String(fila.mes).padStart(2, '0')}`,
                etiqueta:
                    obtenerEtiquetaPeriodo(
                        fila.mes,
                        fila.anio
                    )
            }
            : null,

        evidencia: {
            faltasConsecutivas:
                fila.faltas_consecutivas_snapshot === null
                    ? null
                    : Number(
                        fila.faltas_consecutivas_snapshot
                    ),

            faltasAcumuladasMes:
                fila.faltas_acumuladas_mes_snapshot === null
                    ? null
                    : Number(
                        fila.faltas_acumuladas_mes_snapshot
                    )
        },

        retiroServicio:
            Boolean(
                fila.retiro_servicio
            ),

        origenRegistro:
            fila.origen_registro,

        origenEtiqueta:
            ETIQUETAS_ORIGEN[
                fila.origen_registro
            ] ||
            fila.origen_registro,

        tipoSancion: {
            id:
                Number(
                    fila.id_tipo_sancion
                ),

            codigo:
                normalizarTexto(
                    fila.codigo_tipo_sancion,
                    60
                ),

            nombre:
                fila.nombre_tipo_sancion,

            descripcion:
                fila.descripcion_tipo_sancion ||
                null,

            esDefinitiva:
                Boolean(
                    fila.es_definitiva
                ),

            retiraServicio:
                Boolean(
                    fila.retira_servicio
                )
        },

        becario: {
            idBecario:
                Number(fila.id_becario),

            idUsuario:
                fila.id_usuario_becario === null
                    ? null
                    : Number(
                        fila.id_usuario_becario
                    ),

            idEstudiante:
                Number(fila.id_estudiante),

            codigoBecario:
                fila.codigo_becario || '',

            codigoUniversitario:
                fila.codigo_universitario || '',

            dni:
                fila.dni || '',

            nombres,

            apellidoPaterno,

            apellidoMaterno,

            nombreCompleto:
                [
                    nombres,
                    apellidoPaterno,
                    apellidoMaterno
                ]
                    .filter(Boolean)
                    .join(' '),

            iniciales:
                generarIniciales(
                    nombres,
                    apellidoPaterno
                ),

            sexo:
                fila.sexo || null,

            cicloActual:
                fila.ciclo_actual === null
                    ? null
                    : Number(
                        fila.ciclo_actual
                    ),

            promedioPonderado:
                fila.promedio_ponderado === null
                    ? null
                    : Number(
                        fila.promedio_ponderado
                    ),

            estado:
                fila.estado_becario,

            escuela: {
                id:
                    Number(fila.id_escuela),
                nombre:
                    fila.nombre_escuela || ''
            },

            facultad: {
                id:
                    fila.id_facultad === null
                        ? null
                        : Number(
                            fila.id_facultad
                        ),
                nombre:
                    fila.nombre_facultad || ''
            }
        },

        beneficioActual: {
            desayuno:
                Boolean(
                    fila.tiene_desayuno
                ),

            almuerzo:
                Boolean(
                    fila.tiene_almuerzo
                ),

            tipoRetiroGeneral:
                fila.tipo_retiro || null,

            fechaRetiroGeneral:
                normalizarFechaBaseDatos(
                    fila.fecha_retiro
                ),

            retiradoPor:
                fila.retirado_por === null
                    ? null
                    : Number(
                        fila.retirado_por
                    )
        },

        responsable: {
            idUsuario:
                fila.sancionado_por === null
                    ? null
                    : Number(
                        fila.sancionado_por
                    ),

            codigoUsuario:
                fila.codigo_sancionador ||
                null,

            nombre:
                fila.nombre_sancionador ||
                null
        }
    };
}

function construirFiltrosHistorial({
    buscar,
    servicio,
    causal,
    origen,
    periodo,
    escuela
}) {
    const constructor =
        crearConstructorFiltros();

    const {
        condiciones,
        parametros,
        agregarParametro
    } = constructor;

    if (buscar) {
        const referencia = agregarParametro(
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

                OR BTRIM(pe.codigo_universitario::TEXT)
                    ILIKE ${referencia}

                OR BTRIM(b.codigo_becario::TEXT)
                    ILIKE ${referencia}

                OR BTRIM(pe.dni::TEXT)
                    ILIKE ${referencia}

                OR ts.nombre ILIKE ${referencia}
            )
            `
        );
    }

    if (servicio !== 'todos') {
        const referencia = agregarParametro(
            servicio
        );

        condiciones.push(
            `hs.servicio::TEXT = ${referencia}`
        );
    }

    if (causal !== 'todos') {
        const referencia = agregarParametro(
            causal
        );

        condiciones.push(
            `hs.causal::TEXT = ${referencia}`
        );
    }

    if (origen !== 'todos') {
        const referencia = agregarParametro(
            origen
        );

        condiciones.push(
            `hs.origen_registro::TEXT = ${referencia}`
        );
    }

    if (periodo !== 'todos') {
        const [
            anio,
            mes
        ] = periodo
            .split('-')
            .map(Number);

        const referenciaAnio =
            agregarParametro(anio);

        const referenciaMes =
            agregarParametro(mes);

        condiciones.push(
            `hs.anio = ${referenciaAnio}`
        );

        condiciones.push(
            `hs.mes = ${referenciaMes}`
        );
    }

    if (escuela !== 'todos') {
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
                `ep.id = ${referencia}`
            );
        }
    }

    return {
        condiciones,
        parametros
    };
}

async function listarHistorial(req, res) {
    try {
        const buscar = normalizarTexto(
            req.query.buscar,
            MAXIMO_BUSQUEDA
        );

        const servicio = normalizarOpcion(
            req.query.servicio,
            SERVICIOS_PERMITIDOS,
            'todos'
        );

        const causal = normalizarOpcion(
            req.query.causal,
            CAUSALES_PERMITIDAS,
            'todos'
        );

        const origen = normalizarOpcion(
            req.query.origen,
            ORIGENES_PERMITIDOS,
            'todos'
        );

        const periodo = normalizarPeriodo(
            req.query.periodo
        );

        const escuela = req.query.escuela === undefined
            ? 'todos'
            : String(req.query.escuela);

        const paginaSolicitada =
            obtenerPagina(
                req.query.pagina
            );

        const limite = obtenerLimite(
            req.query.limite
        );

        const ordenSolicitado = normalizarTexto(
            req.query.orden,
            40
        ).toLowerCase();

        const columnaOrden =
            ORDENES_HISTORIAL_PERMITIDOS[
                ordenSolicitado
            ] ||
            ORDENES_HISTORIAL_PERMITIDOS
                .fecha_sancion;

        const direccion = normalizarDireccion(
            req.query.direccion
        );

        const filtros = construirFiltrosHistorial({
            buscar,
            servicio,
            causal,
            origen,
            periodo,
            escuela
        });

        const resultadoConteo = await pool.query(
            `
            SELECT
                COUNT(*)::INTEGER AS total
            FROM public.historial_sanciones hs
            INNER JOIN public.tipos_sanciones ts
                ON ts.id = hs.id_tipo_sancion
            INNER JOIN public.becarios b
                ON b.id = hs.id_becario
            INNER JOIN public.padron_estudiantes pe
                ON pe.id = b.id_estudiante
            INNER JOIN public.escuelas_profesionales ep
                ON ep.id = pe.id_escuela
            ${construirWhere(
                filtros.condiciones
            )}
            `,
            filtros.parametros
        );

        const totalRegistros = Number(
            resultadoConteo.rows[0]?.total ||
            0
        );

        const totalPaginas = totalRegistros === 0
            ? 0
            : Math.ceil(
                totalRegistros /
                limite
            );

        const pagina = totalPaginas === 0
            ? 1
            : Math.min(
                paginaSolicitada,
                totalPaginas
            );

        const offset = (
            pagina - 1
        ) * limite;

        const parametrosListado = [
            ...filtros.parametros,
            limite,
            offset
        ];

        const parametroLimite =
            `$${parametrosListado.length - 1}`;

        const parametroOffset =
            `$${parametrosListado.length}`;

        const [
            resultadoListado,
            resultadoResumen,
            catalogos
        ] = await Promise.all([
            pool.query(
                `
                ${SELECT_HISTORIAL}
                ${construirWhere(
                    filtros.condiciones
                )}
                ORDER BY
                    ${columnaOrden} ${direccion} NULLS LAST,
                    hs.id DESC
                LIMIT ${parametroLimite}
                OFFSET ${parametroOffset}
                `,
                parametrosListado
            ),

            pool.query(
                `
                SELECT
                    COUNT(*)::INTEGER AS total,

                    COUNT(*) FILTER (
                        WHERE hs.retiro_servicio = TRUE
                    )::INTEGER AS retiros_servicio,

                    COUNT(*) FILTER (
                        WHERE hs.origen_registro =
                            'calculado'::public.origen_registro_sancion
                    )::INTEGER AS calculados,

                    COUNT(*) FILTER (
                        WHERE hs.origen_registro =
                            'historico_importado'::public.origen_registro_sancion
                    )::INTEGER AS historicos_importados

                FROM public.historial_sanciones hs
                INNER JOIN public.tipos_sanciones ts
                    ON ts.id = hs.id_tipo_sancion
                INNER JOIN public.becarios b
                    ON b.id = hs.id_becario
                INNER JOIN public.padron_estudiantes pe
                    ON pe.id = b.id_estudiante
                INNER JOIN public.escuelas_profesionales ep
                    ON ep.id = pe.id_escuela
                ${construirWhere(
                    filtros.condiciones
                )}
                `,
                filtros.parametros
            ),

            obtenerCatalogos(pool)
        ]);

        const resumenFila =
            resultadoResumen.rows[0] || {};

        const desde = totalRegistros === 0
            ? 0
            : offset + 1;

        const hasta = Math.min(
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

                resumen: {
                    total:
                        Number(
                            resumenFila.total ||
                            0
                        ),

                    retirosServicio:
                        Number(
                            resumenFila.retiros_servicio ||
                            0
                        ),

                    calculados:
                        Number(
                            resumenFila.calculados ||
                            0
                        ),

                    historicosImportados:
                        Number(
                            resumenFila.historicos_importados ||
                            0
                        )
                },

                filtrosDisponibles:
                    catalogos,

                filtrosAplicados: {
                    buscar,
                    servicio,
                    causal,
                    origen,
                    periodo,
                    escuela,
                    orden:
                        ordenSolicitado ||
                        'fecha_sancion',
                    direccion:
                        direccion.toLowerCase()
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

                sanciones:
                    resultadoListado.rows.map(
                        transformarSancion
                    )
            });

    } catch (error) {
        return manejarError(
            res,
            error,
            'Error cargando historial de sanciones:',
            'No fue posible cargar el historial de sanciones.'
        );
    }
}

/* =========================================================
   TIPO DE SANCIÓN PARA LA CAUSAL
========================================================= */

async function obtenerTipoSancionParaCausal(
    ejecutor,
    causal
) {
    const buscarAcumuladas =
        causal ===
        'faltas_acumuladas_mes';

    const resultado = await ejecutor.query(
        `
        SELECT
            ts.id,
            BTRIM(ts.codigo::TEXT) AS codigo,
            ts.nombre,
            ts.descripcion,
            ts.es_definitiva,
            ts.retira_servicio
        FROM public.tipos_sanciones ts
        WHERE ts.retira_servicio = TRUE
        ORDER BY
            CASE
                WHEN $1::BOOLEAN = TRUE
                 AND (
                    LOWER(BTRIM(ts.nombre)) LIKE '%acumul%'
                    OR LOWER(BTRIM(ts.nombre)) LIKE '%altern%'
                    OR LOWER(BTRIM(ts.codigo::TEXT)) LIKE '%acumul%'
                    OR LOWER(BTRIM(ts.codigo::TEXT)) LIKE '%altern%'
                 )
                THEN 0

                WHEN $1::BOOLEAN = FALSE
                 AND (
                    LOWER(BTRIM(ts.nombre)) LIKE '%consecut%'
                    OR LOWER(BTRIM(ts.codigo::TEXT)) LIKE '%consecut%'
                 )
                THEN 0

                WHEN LOWER(BTRIM(ts.nombre)) LIKE '%falta%'
                  OR LOWER(BTRIM(ts.codigo::TEXT)) LIKE '%falta%'
                THEN 1

                ELSE 2
            END,
            ts.id ASC
        LIMIT 1
        `,
        [
            buscarAcumuladas
        ]
    );

    const tipo = resultado.rows[0];

    if (!tipo) {
        throw new FaltasServiceError({
            codigo:
                'TIPO_SANCION_NO_CONFIGURADO',

            mensaje:
                'No existe un tipo de sanción configurado para retirar un servicio por faltas.',

            status:
                500
        });
    }

    return {
        id:
            Number(tipo.id),
        codigo:
            tipo.codigo,
        nombre:
            tipo.nombre,
        descripcion:
            tipo.descripcion || null,
        esDefinitiva:
            Boolean(
                tipo.es_definitiva
            ),
        retiraServicio:
            Boolean(
                tipo.retira_servicio
            )
    };
}

function obtenerTipoRetiroGeneral(causal) {
    return causal ===
        'faltas_acumuladas_mes'
        ? 'faltas_no_consecutivas'
        : 'faltas_consecutivas';
}

/* =========================================================
   ACTUALIZAR BENEFICIO DEL BECARIO
========================================================= */

async function retirarServicioBecario(
    ejecutor,
    {
        idBecario,
        servicio,
        causal,
        idUsuario
    }
) {
    const tipoRetiroGeneral =
        obtenerTipoRetiroGeneral(
            causal
        );

    const resultado = await ejecutor.query(
        `
        WITH actual AS (
            SELECT
                b.id,
                b.estado::TEXT AS estado_anterior,

                CASE
                    WHEN $2::TEXT = 'desayuno'
                    THEN FALSE
                    ELSE b.tiene_desayuno
                END AS nuevo_desayuno,

                CASE
                    WHEN $2::TEXT = 'almuerzo'
                    THEN FALSE
                    ELSE b.tiene_almuerzo
                END AS nuevo_almuerzo

            FROM public.becarios b
            WHERE b.id = $1
            FOR UPDATE
        )

        UPDATE public.becarios b
        SET
            tiene_desayuno =
                a.nuevo_desayuno,

            tiene_almuerzo =
                a.nuevo_almuerzo,

            estado = CASE
                WHEN a.nuevo_desayuno = FALSE
                 AND a.nuevo_almuerzo = FALSE
                THEN 'retirado'::public.estado_becario

                WHEN a.estado_anterior =
                    'suspendido_temporal'
                THEN 'suspendido_temporal'::public.estado_becario

                ELSE 'activo'::public.estado_becario
            END,

            tipo_retiro = CASE
                WHEN a.nuevo_desayuno = FALSE
                 AND a.nuevo_almuerzo = FALSE
                THEN $3::public.tipo_retiro_becario
                ELSE NULL
            END,

            fecha_retiro = CASE
                WHEN a.nuevo_desayuno = FALSE
                 AND a.nuevo_almuerzo = FALSE
                THEN (
                    CURRENT_TIMESTAMP
                    AT TIME ZONE $5
                )::DATE
                ELSE NULL
            END,

            retirado_por = CASE
                WHEN a.nuevo_desayuno = FALSE
                 AND a.nuevo_almuerzo = FALSE
                THEN $4
                ELSE NULL
            END

        FROM actual a
        WHERE b.id = a.id

        RETURNING
            b.id,
            b.estado::TEXT AS estado,
            b.tiene_desayuno,
            b.tiene_almuerzo,
            b.tipo_retiro::TEXT AS tipo_retiro,
            b.fecha_retiro,
            b.retirado_por
        `,
        [
            idBecario,
            servicio,
            tipoRetiroGeneral,
            idUsuario,
            ZONA_HORARIA
        ]
    );

    const fila = resultado.rows[0];

    if (!fila) {
        throw new FaltasServiceError({
            codigo:
                'BECARIO_NO_ENCONTRADO',

            mensaje:
                'No fue posible encontrar al becario relacionado con el caso.',

            status:
                404
        });
    }

    return {
        idBecario:
            Number(fila.id),
        estado:
            fila.estado,
        tieneDesayuno:
            Boolean(
                fila.tiene_desayuno
            ),
        tieneAlmuerzo:
            Boolean(
                fila.tiene_almuerzo
            ),
        tipoRetiroGeneral:
            fila.tipo_retiro || null,
        fechaRetiroGeneral:
            normalizarFechaBaseDatos(
                fila.fecha_retiro
            ),
        retiradoPor:
            fila.retirado_por === null
                ? null
                : Number(
                    fila.retirado_por
                ),
        retiroGeneral:
            fila.estado === 'retirado'
    };
}

/* =========================================================
   REGISTRAR SANCIÓN Y CERRAR CASOS
========================================================= */

async function registrarSancionRetiroServicio(
    ejecutor,
    {
        caso,
        tipoSancion,
        observacion,
        idUsuario
    }
) {
    const resultado = await ejecutor.query(
        `
        INSERT INTO public.historial_sanciones (
            id_becario,
            id_tipo_sancion,
            fecha_sancion,
            motivo_detallado,
            sancionado_por,
            id_contador_faltas,
            servicio,
            causal,
            mes,
            anio,
            faltas_consecutivas_snapshot,
            faltas_acumuladas_mes_snapshot,
            retiro_servicio,
            origen_registro
        )
        VALUES (
            $1,
            $2,
            CURRENT_TIMESTAMP,
            $3,
            $4,
            $5,
            $6::public.servicio_comedor,
            $7::public.causal_retiro_servicio,
            $8,
            $9,
            $10,
            $11,
            TRUE,
            'calculado'::public.origen_registro_sancion
        )
        RETURNING
            id,
            fecha_sancion
        `,
        [
            caso.contador.idBecario,
            tipoSancion.id,
            observacion,
            idUsuario,
            caso.contador.id,
            caso.contador.servicio,
            caso.contador.causalDetectada,
            caso.contador.mes,
            caso.contador.anio,
            caso.contador.faltasConsecutivas,
            caso.contador.faltasAcumuladasMes
        ]
    );

    return {
        id:
            Number(
                resultado.rows[0].id
            ),
        fechaSancion:
            resultado.rows[0]
                .fecha_sancion
    };
}

async function cerrarCasoAtendido(
    ejecutor,
    {
        idCaso,
        idUsuario,
        observacion
    }
) {
    const resultado = await ejecutor.query(
        `
        UPDATE public.contador_faltas
        SET
            estado_revision =
                'atendido'::public.estado_revision_caso_retiro,
            fecha_deteccion =
                COALESCE(
                    fecha_deteccion,
                    CURRENT_TIMESTAMP
                ),
            fecha_revision =
                CURRENT_TIMESTAMP,
            revisado_por =
                $2,
            observacion_revision =
                $3,
            notificado =
                TRUE
        WHERE id = $1
        RETURNING id
        `,
        [
            idCaso,
            idUsuario,
            observacion
        ]
    );

    if (resultado.rowCount !== 1) {
        throw new FaltasServiceError({
            codigo:
                'CASO_NO_ACTUALIZADO',
            mensaje:
                'No fue posible cerrar el caso como atendido.',
            status:
                409
        });
    }
}

async function cerrarOtrosCasosDelServicio(
    ejecutor,
    {
        idCasoAtendido,
        idBecario,
        servicio,
        idUsuario
    }
) {
    const observacion =
        'Caso cerrado automáticamente porque el servicio ya fue retirado mediante otro caso revisado.';

    const resultado = await ejecutor.query(
        `
        UPDATE public.contador_faltas
        SET
            estado_revision =
                'descartado'::public.estado_revision_caso_retiro,
            fecha_deteccion =
                COALESCE(
                    fecha_deteccion,
                    CURRENT_TIMESTAMP
                ),
            fecha_revision =
                CURRENT_TIMESTAMP,
            revisado_por =
                $4,
            observacion_revision =
                $5,
            notificado =
                TRUE
        WHERE id <> $1
          AND id_becario = $2
          AND servicio::TEXT = $3
          AND origen =
              'calculado'::public.origen_contador_faltas
          AND estado_revision =
              'pendiente'::public.estado_revision_caso_retiro
        RETURNING id
        `,
        [
            idCasoAtendido,
            idBecario,
            servicio,
            idUsuario,
            observacion
        ]
    );

    return resultado.rows.map(
        (fila) => Number(fila.id)
    );
}

async function descartarCaso(
    ejecutor,
    {
        idCaso,
        idUsuario,
        observacion
    }
) {
    const resultado = await ejecutor.query(
        `
        UPDATE public.contador_faltas
        SET
            estado_revision =
                'descartado'::public.estado_revision_caso_retiro,
            fecha_deteccion =
                COALESCE(
                    fecha_deteccion,
                    CURRENT_TIMESTAMP
                ),
            fecha_revision =
                CURRENT_TIMESTAMP,
            revisado_por =
                $2,
            observacion_revision =
                $3,
            notificado =
                TRUE
        WHERE id = $1
        RETURNING id
        `,
        [
            idCaso,
            idUsuario,
            observacion
        ]
    );

    if (resultado.rowCount !== 1) {
        throw new FaltasServiceError({
            codigo:
                'CASO_NO_ACTUALIZADO',
            mensaje:
                'No fue posible descartar el caso.',
            status:
                409
        });
    }
}

/* =========================================================
   NOTIFICACIÓN AL BECARIO
========================================================= */

async function crearNotificacionRetiroServicio(
    ejecutor,
    {
        idUsuarioBecario,
        servicio,
        periodoEtiqueta,
        retiroGeneral
    }
) {
    if (!idUsuarioBecario) {
        return null;
    }

    const servicioEtiqueta =
        ETIQUETAS_SERVICIO[servicio] ||
        servicio;

    const titulo = retiroGeneral
        ? 'Retiro del comedor universitario'
        : `Retiro del servicio de ${servicioEtiqueta.toLowerCase()}`;

    const mensaje = retiroGeneral
        ? (
            `Se retiró tu beneficio de ${servicioEtiqueta.toLowerCase()} ` +
            `por faltas correspondientes a ${periodoEtiqueta}. ` +
            'Como ya no conservas desayuno ni almuerzo, tu estado cambió a retirado.'
        )
        : (
            `Se retiró tu beneficio de ${servicioEtiqueta.toLowerCase()} ` +
            `por faltas correspondientes a ${periodoEtiqueta}. ` +
            'El otro servicio que conservas continúa habilitado.'
        );

    const resultado = await ejecutor.query(
        `
        INSERT INTO public.notificaciones (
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
            'advertencia'::public.tipo_notificacion,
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
            mensaje
        ]
    );

    return {
        id:
            Number(
                resultado.rows[0].id
            ),
        titulo,
        mensaje,
        tipo:
            'advertencia',
        fechaCreacion:
            resultado.rows[0]
                .fecha_creacion
    };
}

/* =========================================================
   MANEJO CENTRALIZADO DE ERRORES
========================================================= */

function manejarError(
    res,
    error,
    mensajeConsola,
    mensajeUsuario
) {
    console.error(
        mensajeConsola,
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

    if (error.code === '23505') {
        return res
            .status(409)
            .json({
                ok: false,
                codigo:
                    'REGISTRO_DUPLICADO',
                mensaje:
                    'El caso ya cuenta con una sanción registrada.'
            });
    }

    if (error.code === '23503') {
        return res
            .status(400)
            .json({
                ok: false,
                codigo:
                    'RELACION_INVALIDA',
                mensaje:
                    'No fue posible relacionar el caso con el becario, el usuario o el tipo de sanción.'
            });
    }

    if (error.code === '23514') {
        return res
            .status(409)
            .json({
                ok: false,
                codigo:
                    'REGLA_CONSISTENCIA',
                mensaje:
                    'La operación no cumple las reglas de consistencia de retiros y sanciones.'
            });
    }

    if (error.code === '23502') {
        return res
            .status(400)
            .json({
                ok: false,
                codigo:
                    'DATO_OBLIGATORIO',
                mensaje:
                    'Falta información obligatoria para completar la operación.'
            });
    }

    if (error.code === '22P02') {
        return res
            .status(400)
            .json({
                ok: false,
                codigo:
                    'VALOR_INVALIDO',
                mensaje:
                    'Uno de los valores enviados no es válido.'
            });
    }

    return res
        .status(500)
        .json({
            ok: false,
            mensaje:
                mensajeUsuario
        });
}

/* =========================================================
   POST /api/asistenta/retiros-sanciones/sincronizar
========================================================= */

router.post(
    '/sincronizar',
    async (
        req,
        res
    ) => {
        const client =
            await pool.connect();

        let transaccionIniciada =
            false;

        try {
            await client.query('BEGIN');
            transaccionIniciada = true;

            const usuario =
                await validarUsuarioAsistentaSocial(
                    client,
                    req.usuario.id
                );

            const casosRegularizados =
                await sincronizarCasosPendientesConBeneficios(
                    client,
                    {
                        idUsuario:
                            usuario.id
                    }
                );

            await client.query('COMMIT');
            transaccionIniciada = false;

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res
                .status(200)
                .json({
                    ok: true,
                    cantidadRegularizados:
                        casosRegularizados.length,
                    casosRegularizados
                });

        } catch (error) {
            if (transaccionIniciada) {
                try {
                    await client.query(
                        'ROLLBACK'
                    );
                } catch (errorRollback) {
                    console.error(
                        'Error realizando rollback de sincronización:',
                        errorRollback
                    );
                }
            }

            return manejarError(
                res,
                error,
                'Error sincronizando casos de retiro:',
                'No fue posible regularizar los casos inconsistentes.'
            );

        } finally {
            client.release();
        }
    }
);

/* =========================================================
   GET /api/asistenta/retiros-sanciones/catalogos
========================================================= */

router.get(
    '/catalogos',
    async (
        req,
        res
    ) => {
        try {
            const catalogos =
                await obtenerCatalogos();

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res
                .status(200)
                .json({
                    ok: true,
                    catalogos
                });

        } catch (error) {
            return manejarError(
                res,
                error,
                'Error cargando catálogos de retiros y sanciones:',
                'No fue posible cargar los catálogos de retiros y sanciones.'
            );
        }
    }
);

/* =========================================================
   GET /api/asistenta/retiros-sanciones
   GET /api/asistenta/retiros-sanciones/casos
========================================================= */

router.get(
    '/',
    listarCasos
);

router.get(
    '/casos',
    listarCasos
);

/* =========================================================
   GET /api/asistenta/retiros-sanciones/casos/:id
========================================================= */

router.get(
    '/casos/:id',
    async (
        req,
        res
    ) => {
        try {
            const idCaso =
                obtenerEnteroPositivo(
                    req.params.id
                );

            if (!idCaso) {
                return res
                    .status(400)
                    .json({
                        ok: false,
                        mensaje:
                            'El identificador del caso no es válido.'
                    });
            }

            const detalle =
                await obtenerHistorialEvaluacion(
                    pool,
                    {
                        idContador:
                            idCaso,
                        limiteAsistencias:
                            50,
                        limiteSanciones:
                            25
                    }
                );

            if (!detalle) {
                return res
                    .status(404)
                    .json({
                        ok: false,
                        mensaje:
                            'El caso solicitado no existe.'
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
                    caso: detalle
                });

        } catch (error) {
            return manejarError(
                res,
                error,
                'Error cargando detalle del caso:',
                'No fue posible cargar el detalle del caso.'
            );
        }
    }
);

/* =========================================================
   GET /api/asistenta/retiros-sanciones/historial
========================================================= */

router.get(
    '/historial',
    listarHistorial
);

/* =========================================================
   GET /api/asistenta/retiros-sanciones/historial/:id
========================================================= */

router.get(
    '/historial/:id',
    async (
        req,
        res
    ) => {
        try {
            const idSancion =
                obtenerEnteroPositivo(
                    req.params.id
                );

            if (!idSancion) {
                return res
                    .status(400)
                    .json({
                        ok: false,
                        mensaje:
                            'El identificador de la sanción no es válido.'
                    });
            }

            const resultado = await pool.query(
                `
                ${SELECT_HISTORIAL}
                WHERE hs.id = $1
                LIMIT 1
                `,
                [
                    idSancion
                ]
            );

            if (resultado.rowCount === 0) {
                return res
                    .status(404)
                    .json({
                        ok: false,
                        mensaje:
                            'La sanción solicitada no existe.'
                    });
            }

            const sancion =
                transformarSancion(
                    resultado.rows[0]
                );

            let caso = null;

            if (
                sancion.idContadorFaltas
            ) {
                caso =
                    await obtenerHistorialEvaluacion(
                        pool,
                        {
                            idContador:
                                sancion.idContadorFaltas,
                            limiteAsistencias:
                                50,
                            limiteSanciones:
                                25
                        }
                    );
            }

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res
                .status(200)
                .json({
                    ok: true,
                    sancion,
                    caso
                });

        } catch (error) {
            return manejarError(
                res,
                error,
                'Error cargando detalle de la sanción:',
                'No fue posible cargar el detalle de la sanción.'
            );
        }
    }
);

/* =========================================================
   POST /api/asistenta/retiros-sanciones/casos/:id/retirar-servicio
========================================================= */

router.post(
    '/casos/:id/retirar-servicio',
    async (
        req,
        res
    ) => {
        const idCaso =
            obtenerEnteroPositivo(
                req.params.id
            );

        if (!idCaso) {
            return res
                .status(400)
                .json({
                    ok: false,
                    mensaje:
                        'El identificador del caso no es válido.'
                });
        }

        let observacion;

        try {
            observacion =
                obtenerObservacionBody(
                    req.body
                );

        } catch (error) {
            return manejarError(
                res,
                error,
                'Error validando observación del retiro:',
                'La observación enviada no es válida.'
            );
        }

        const client =
            await pool.connect();

        let transaccionIniciada =
            false;

        try {
            await client.query('BEGIN');
            transaccionIniciada = true;

            await validarUsuarioAsistentaSocial(
                client,
                req.usuario.id
            );

            const caso =
                await validarCasoParaDecision(
                    client,
                    {
                        idContador:
                            idCaso
                    }
                );

            const tipoSancion =
                await obtenerTipoSancionParaCausal(
                    client,
                    caso.contador
                        .causalDetectada
                );

            const sancion =
                await registrarSancionRetiroServicio(
                    client,
                    {
                        caso,
                        tipoSancion,
                        observacion,
                        idUsuario:
                            req.usuario.id
                    }
                );

            const beneficio =
                await retirarServicioBecario(
                    client,
                    {
                        idBecario:
                            caso.contador
                                .idBecario,
                        servicio:
                            caso.contador
                                .servicio,
                        causal:
                            caso.contador
                                .causalDetectada,
                        idUsuario:
                            req.usuario.id
                    }
                );

            await cerrarCasoAtendido(
                client,
                {
                    idCaso,
                    idUsuario:
                        req.usuario.id,
                    observacion
                }
            );

            const otrosCasosCerrados =
                await cerrarOtrosCasosDelServicio(
                    client,
                    {
                        idCasoAtendido:
                            idCaso,
                        idBecario:
                            caso.contador
                                .idBecario,
                        servicio:
                            caso.contador
                                .servicio,
                        idUsuario:
                            req.usuario.id
                    }
                );

            const notificacion =
                await crearNotificacionRetiroServicio(
                    client,
                    {
                        idUsuarioBecario:
                            caso.becario
                                .idUsuario,
                        servicio:
                            caso.contador
                                .servicio,
                        periodoEtiqueta:
                            obtenerEtiquetaPeriodo(
                                caso.contador.mes,
                                caso.contador.anio
                            ),
                        retiroGeneral:
                            beneficio.retiroGeneral
                    }
                );

            const detalleActualizado =
                await obtenerHistorialEvaluacion(
                    client,
                    {
                        idContador:
                            idCaso,
                        limiteAsistencias:
                            50,
                        limiteSanciones:
                            25
                    }
                );

            await client.query('COMMIT');
            transaccionIniciada = false;

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res
                .status(200)
                .json({
                    ok: true,

                    mensaje:
                        beneficio.retiroGeneral
                            ? 'El servicio fue retirado y el becario quedó retirado del comedor al no conservar ningún servicio.'
                            : `El servicio de ${ETIQUETAS_SERVICIO[
                                caso.contador.servicio
                            ].toLowerCase()} fue retirado correctamente. El otro servicio continúa habilitado.`,

                    operacion:
                        'retiro_servicio',

                    caso:
                        detalleActualizado,

                    sancion: {
                        ...sancion,
                        tipo:
                            tipoSancion
                    },

                    beneficio,

                    otrosCasosCerrados,

                    notificacion
                });

        } catch (error) {
            if (transaccionIniciada) {
                try {
                    await client.query(
                        'ROLLBACK'
                    );
                } catch (errorRollback) {
                    console.error(
                        'Error realizando rollback del retiro:',
                        errorRollback
                    );
                }
            }

            return manejarError(
                res,
                error,
                'Error retirando servicio del becario:',
                'No fue posible retirar el servicio del becario.'
            );

        } finally {
            client.release();
        }
    }
);

/* =========================================================
   POST /api/asistenta/retiros-sanciones/casos/:id/descartar
========================================================= */

router.post(
    '/casos/:id/descartar',
    async (
        req,
        res
    ) => {
        const idCaso =
            obtenerEnteroPositivo(
                req.params.id
            );

        if (!idCaso) {
            return res
                .status(400)
                .json({
                    ok: false,
                    mensaje:
                        'El identificador del caso no es válido.'
                });
        }

        let observacion;

        try {
            observacion =
                obtenerObservacionBody(
                    req.body
                );

        } catch (error) {
            return manejarError(
                res,
                error,
                'Error validando observación del descarte:',
                'La observación enviada no es válida.'
            );
        }

        const client =
            await pool.connect();

        let transaccionIniciada =
            false;

        try {
            await client.query('BEGIN');
            transaccionIniciada = true;

            await validarUsuarioAsistentaSocial(
                client,
                req.usuario.id
            );

            const caso =
                await validarCasoParaDecision(
                    client,
                    {
                        idContador:
                            idCaso
                    }
                );

            await descartarCaso(
                client,
                {
                    idCaso,
                    idUsuario:
                        req.usuario.id,
                    observacion
                }
            );

            const detalleActualizado =
                await obtenerHistorialEvaluacion(
                    client,
                    {
                        idContador:
                            idCaso,
                        limiteAsistencias:
                            50,
                        limiteSanciones:
                            25
                    }
                );

            await client.query('COMMIT');
            transaccionIniciada = false;

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res
                .status(200)
                .json({
                    ok: true,
                    mensaje:
                        'El caso fue descartado correctamente. No se modificó ningún servicio del becario.',
                    operacion:
                        'descartado',
                    caso:
                        detalleActualizado,
                    beneficioModificado:
                        false,
                    sancionCreada:
                        false,
                    casoEvaluado: {
                        idCaso,
                        idBecario:
                            caso.contador
                                .idBecario,
                        servicio:
                            caso.contador
                                .servicio
                    }
                });

        } catch (error) {
            if (transaccionIniciada) {
                try {
                    await client.query(
                        'ROLLBACK'
                    );
                } catch (errorRollback) {
                    console.error(
                        'Error realizando rollback del descarte:',
                        errorRollback
                    );
                }
            }

            return manejarError(
                res,
                error,
                'Error descartando caso de retiro:',
                'No fue posible descartar el caso.'
            );

        } finally {
            client.release();
        }
    }
);

module.exports = router;
