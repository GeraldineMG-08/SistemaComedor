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

const MAXIMO_REGISTROS_POR_SOLICITUD = 300;
const MAXIMO_OBSERVACION = 300;

const SERVICIOS_PERMITIDOS = new Set([
    'desayuno',
    'almuerzo'
]);

/*
 * Desde Control de asistencia solo se pueden registrar:
 *
 * - presente
 * - falta injustificada
 *
 * La falta justificada se administra exclusivamente
 * desde el módulo de Justificaciones.
 */
const ESTADOS_EDITABLES = new Set([
    'presente',
    'falta_injustificada'
]);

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
        .slice(0, longitudMaxima);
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

function esFechaIsoValida(valor) {
    if (
        typeof valor !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(valor)
    ) {
        return false;
    }

    const [
        anio,
        mes,
        dia
    ] = valor
        .split('-')
        .map(Number);

    const fecha = new Date(
        Date.UTC(
            anio,
            mes - 1,
            dia
        )
    );

    return (
        fecha.getUTCFullYear() === anio &&
        fecha.getUTCMonth() === mes - 1 &&
        fecha.getUTCDate() === dia
    );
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

function normalizarServicio(valor) {
    const servicio =
        normalizarTexto(
            valor,
            20
        ).toLowerCase();

    return SERVICIOS_PERMITIDOS.has(
        servicio
    )
        ? servicio
        : null;
}

function normalizarEstadoEntrada(valor) {
    const estado =
        normalizarTexto(
            valor,
            40
        ).toLowerCase();

    const equivalencias = {
        presente:
            'presente',

        asistio:
            'presente',

        asistió:
            'presente',

        ausente:
            'falta_injustificada',

        falta:
            'falta_injustificada',

        falta_injustificada:
            'falta_injustificada'
    };

    const estadoBase =
        equivalencias[estado];

    return ESTADOS_EDITABLES.has(
        estadoBase
    )
        ? estadoBase
        : null;
}

function obtenerEstadoInterfaz(
    estadoBase
) {
    if (!estadoBase) {
        return 'sin_marcar';
    }

    const equivalencias = {
        presente:
            'presente',

        falta_injustificada:
            'ausente',

        falta_justificada:
            'justificado'
    };

    return (
        equivalencias[estadoBase] ||
        estadoBase
    );
}

function generarIniciales(
    nombres,
    apellidoPaterno
) {
    const inicialNombre =
        normalizarTexto(
            nombres,
            100
        ).charAt(0);

    const inicialApellido =
        normalizarTexto(
            apellidoPaterno,
            100
        ).charAt(0);

    return (
        `${inicialNombre}${inicialApellido}`
            .toUpperCase() ||
        'BE'
    );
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
        return res.status(403).json({
            ok: false,

            mensaje:
                'El token no contiene un usuario válido.'
        });
    }

    if (
        rol !==
        'asistenta_social'
    ) {
        return res.status(403).json({
            ok: false,

            mensaje:
                'No tiene autorización para gestionar el control de asistencia.'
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

/*
 * Todas las rutas de este archivo requieren:
 *
 * 1. Token JWT válido.
 * 2. Rol asistenta_social.
 */
router.use(
    verificarToken,
    soloAsistentaSocial
);

/* =========================================================
   CONSULTA DE LA JORNADA
========================================================= */

async function consultarJornada(
    ejecutor,
    fecha,
    servicio
) {
    const resultado =
        await ejecutor.query(
            `
            SELECT
                b.id
                    AS id_becario,

                TRIM(
                    b.codigo_becario
                ) AS codigo_becario,

                b.estado::text
                    AS estado_becario,

                b.fecha_inicio,
                b.fecha_fin,
                b.fecha_retiro,

                b.tiene_desayuno,
                b.tiene_almuerzo,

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

                ra.id
                    AS id_registro_asistencia,

                ra.estado::text
                    AS estado_asistencia,

                TO_CHAR(
                    ra.hora_registro,
                    'HH24:MI:SS'
                ) AS hora_registro,

                ra.observacion,
                ra.fecha_registro,
                ra.registrado_por,
                ra.actualizado_por,
                ra.actualizado_at,

                TRIM(
                    ur.codigo_usuario
                ) AS codigo_registrador,

                TRIM(
                    ua.codigo_usuario
                ) AS codigo_actualizador,

                j.id
                    AS id_justificacion,

                j.estado::text
                    AS estado_justificacion,

                j.tipo::text
                    AS tipo_justificacion,

                j.motivo
                    AS motivo_justificacion,

                j.fecha_subida
                    AS fecha_subida_justificacion,

                j.fecha_revision
                    AS fecha_revision_justificacion,

                j.plazo_cumplido,

                j.observaciones_revision

            FROM public.becarios b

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
                public.registros_asistencia ra
                    ON ra.id_becario =
                       b.id

                   AND ra.fecha =
                       $1::date

                   AND ra.servicio =
                       $2::public.servicio_asistencia

            LEFT JOIN
                public.justificaciones j
                    ON j.id_registro_asistencia =
                       ra.id

            LEFT JOIN
                public.usuarios ur
                    ON ur.id =
                       ra.registrado_por

            LEFT JOIN
                public.usuarios ua
                    ON ua.id =
                       ra.actualizado_por

            WHERE
                ra.id IS NOT NULL

                OR
                (
                    b.estado::text =
                        'activo'

                    AND
                    CASE
                        WHEN $2::text =
                            'desayuno'
                        THEN
                            b.tiene_desayuno

                        WHEN $2::text =
                            'almuerzo'
                        THEN
                            b.tiene_almuerzo

                        ELSE FALSE
                    END = TRUE

                    AND
                    (
                        b.fecha_inicio
                            IS NULL

                        OR
                        b.fecha_inicio <=
                            $1::date
                    )

                    AND
                    (
                        b.fecha_fin
                            IS NULL

                        OR
                        b.fecha_fin >=
                            $1::date
                    )
                )

            ORDER BY
                pe.apellido_paterno ASC,
                pe.apellido_materno ASC,
                pe.nombres ASC,
                b.id ASC
            `,
            [
                fecha,
                servicio
            ]
        );

    return resultado.rows;
}

/* =========================================================
   TRANSFORMAR DATOS PARA ANGULAR
========================================================= */

function transformarFilaJornada(fila) {
    const estadoBase =
        fila.estado_asistencia ||
        null;

    const estadoInterfaz =
        obtenerEstadoInterfaz(
            estadoBase
        );

    const justificacionAprobada =
        [
            'aprobada',
            'aprobado'
        ].includes(
            fila.estado_justificacion
        );

    const bloqueadoPorJustificacion =
        estadoBase ===
            'falta_justificada' ||
        justificacionAprobada;

    return {
        idBecario:
            Number(
                fila.id_becario
            ),

        codigoBecario:
            fila.codigo_becario ||
            '',

        idEstudiante:
            Number(
                fila.id_estudiante
            ),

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

        escuela: {
            id:
                fila.id_escuela === null
                    ? null
                    : Number(
                        fila.id_escuela
                    ),

            nombre:
                fila.nombre_escuela ||
                ''
        },

        facultad: {
            id:
                fila.id_facultad === null
                    ? null
                    : Number(
                        fila.id_facultad
                    ),

            nombre:
                fila.nombre_facultad ||
                ''
        },

        beneficio: {
            estado:
                fila.estado_becario ||
                null,

            fechaInicio:
                fila.fecha_inicio ||
                null,

            fechaFin:
                fila.fecha_fin ||
                null,

            fechaRetiro:
                fila.fecha_retiro ||
                null,

            desayuno:
                Boolean(
                    fila.tiene_desayuno
                ),

            almuerzo:
                Boolean(
                    fila.tiene_almuerzo
                )
        },

        asistencia: {
            idRegistro:
                fila.id_registro_asistencia ===
                    null
                    ? null
                    : Number(
                        fila.id_registro_asistencia
                    ),

            registrada:
                fila.id_registro_asistencia !==
                null,

            estado:
                estadoInterfaz,

            estadoBase,

            hora:
                fila.hora_registro ||
                null,

            observacion:
                fila.observacion ||
                null,

            fechaRegistro:
                fila.fecha_registro ||
                null,

            registradoPor:
                fila.registrado_por === null
                    ? null
                    : Number(
                        fila.registrado_por
                    ),

            codigoRegistrador:
                fila.codigo_registrador ||
                null,

            actualizadoPor:
                fila.actualizado_por === null
                    ? null
                    : Number(
                        fila.actualizado_por
                    ),

            codigoActualizador:
                fila.codigo_actualizador ||
                null,

            actualizadoAt:
                fila.actualizado_at ||
                null,

            editable:
                !bloqueadoPorJustificacion,

            bloqueadoPorJustificacion
        },

        justificacion: {
            existe:
                fila.id_justificacion !==
                null,

            id:
                fila.id_justificacion === null
                    ? null
                    : Number(
                        fila.id_justificacion
                    ),

            estado:
                fila.estado_justificacion ||
                null,

            tipo:
                fila.tipo_justificacion ||
                null,

            motivo:
                fila.motivo_justificacion ||
                null,

            fechaSubida:
                fila.fecha_subida_justificacion ||
                null,

            fechaRevision:
                fila.fecha_revision_justificacion ||
                null,

            plazoCumplido:
                fila.plazo_cumplido === null
                    ? null
                    : Boolean(
                        fila.plazo_cumplido
                    ),

            observacionesRevision:
                fila.observaciones_revision ||
                null
        }
    };
}

/* =========================================================
   RESUMEN DE LA JORNADA
========================================================= */

function calcularResumen(becarios) {
    const resumen = {
        totalProgramados:
            becarios.length,

        presentes:
            0,

        ausentes:
            0,

        justificados:
            0,

        sinMarcar:
            0,

        marcados:
            0,

        porcentajeAsistencia:
            0,

        porcentajeRegistro:
            0
    };

    for (const becario of becarios) {
        switch (
            becario.asistencia.estado
        ) {
            case 'presente':

                resumen.presentes += 1;
                break;

            case 'ausente':

                resumen.ausentes += 1;
                break;

            case 'justificado':

                resumen.justificados += 1;
                break;

            default:

                resumen.sinMarcar += 1;
        }
    }

    resumen.marcados =
        resumen.totalProgramados -
        resumen.sinMarcar;

    if (
        resumen.totalProgramados >
        0
    ) {
        resumen.porcentajeAsistencia =
            Number(
                (
                    (
                        resumen.presentes /
                        resumen.totalProgramados
                    ) *
                    100
                ).toFixed(1)
            );

        resumen.porcentajeRegistro =
            Number(
                (
                    (
                        resumen.marcados /
                        resumen.totalProgramados
                    ) *
                    100
                ).toFixed(1)
            );
    }

    return resumen;
}

function obtenerEstadoJornada(resumen) {
    if (
        resumen.marcados ===
        0
    ) {
        return 'nueva';
    }

    if (
        resumen.sinMarcar >
        0
    ) {
        return 'incompleta';
    }

    return 'completa';
}

function obtenerEscuelasJornada(becarios) {
    const mapa =
        new Map();

    for (const becario of becarios) {
        const id =
            becario.escuela.id;

        if (!id) {
            continue;
        }

        if (!mapa.has(id)) {
            mapa.set(
                id,
                {
                    id,

                    nombre:
                        becario
                            .escuela
                            .nombre,

                    cantidadBecarios:
                        0
                }
            );
        }

        mapa.get(id)
            .cantidadBecarios += 1;
    }

    return Array.from(
        mapa.values()
    ).sort(
        (a, b) =>
            a.nombre.localeCompare(
                b.nombre,
                'es'
            )
    );
}

/* =========================================================
   VALIDAR BECARIOS ANTES DE GUARDAR
========================================================= */

async function validarBecariosParaGuardado(
    client,
    idsBecarios,
    fecha,
    servicio
) {
    const resultadoBecarios =
        await client.query(
            `
            SELECT
                b.id,

                b.estado::text
                    AS estado_becario,

                b.fecha_inicio,
                b.fecha_fin,

                b.tiene_desayuno,
                b.tiene_almuerzo,

                (
                    b.estado::text =
                    'activo'
                ) AS estado_activo,

                (
                    CASE
                        WHEN $3::text =
                            'desayuno'
                        THEN
                            b.tiene_desayuno

                        WHEN $3::text =
                            'almuerzo'
                        THEN
                            b.tiene_almuerzo

                        ELSE FALSE
                    END
                ) AS servicio_habilitado,

                (
                    b.fecha_inicio
                        IS NULL

                    OR
                    b.fecha_inicio <=
                        $2::date
                ) AS fecha_inicio_valida,

                (
                    b.fecha_fin
                        IS NULL

                    OR
                    b.fecha_fin >=
                        $2::date
                ) AS fecha_fin_valida,

                (
                    b.estado::text =
                    'activo'

                    AND
                    CASE
                        WHEN $3::text =
                            'desayuno'
                        THEN
                            b.tiene_desayuno

                        WHEN $3::text =
                            'almuerzo'
                        THEN
                            b.tiene_almuerzo

                        ELSE FALSE
                    END

                    AND
                    (
                        b.fecha_inicio
                            IS NULL

                        OR
                        b.fecha_inicio <=
                            $2::date
                    )

                    AND
                    (
                        b.fecha_fin
                            IS NULL

                        OR
                        b.fecha_fin >=
                            $2::date
                    )
                ) AS habilitado_para_jornada

            FROM public.becarios b

            WHERE b.id =
                ANY(
                    $1::integer[]
                )

            FOR SHARE
            `,
            [
                idsBecarios,
                fecha,
                servicio
            ]
        );

    const resultadoRegistros =
        await client.query(
            `
            SELECT
                ra.id,
                ra.id_becario,

                ra.estado::text
                    AS estado_asistencia,

                ra.hora_registro,

                j.estado::text
                    AS estado_justificacion

            FROM
                public.registros_asistencia ra

            LEFT JOIN
                public.justificaciones j
                    ON j.id_registro_asistencia =
                       ra.id

            WHERE
                ra.id_becario =
                    ANY(
                        $1::integer[]
                    )

                AND ra.fecha =
                    $2::date

                AND ra.servicio =
                    $3::public.servicio_asistencia

            FOR UPDATE OF ra
            `,
            [
                idsBecarios,
                fecha,
                servicio
            ]
        );

    const mapaBecarios =
        new Map(
            resultadoBecarios.rows.map(
                (fila) => [
                    Number(fila.id),
                    fila
                ]
            )
        );

    const mapaRegistros =
        new Map(
            resultadoRegistros.rows.map(
                (fila) => [
                    Number(
                        fila.id_becario
                    ),

                    fila
                ]
            )
        );

    const errores = [];

    for (
        const idBecario
        of idsBecarios
    ) {
        const becario =
            mapaBecarios.get(
                idBecario
            );

        const registro =
            mapaRegistros.get(
                idBecario
            );

        if (!becario) {
            errores.push({
                idBecario,

                motivo:
                    'El becario no existe.'
            });

            continue;
        }

        const justificacionAprobada =
            [
                'aprobada',
                'aprobado'
            ].includes(
                registro
                    ?.estado_justificacion
            );

        /*
         * Una falta justificada ya aprobada no puede
         * modificarse desde Control de asistencia.
         */
        if (
            registro
                ?.estado_asistencia ===
                'falta_justificada' ||

            justificacionAprobada
        ) {
            errores.push({
                idBecario,

                motivo:
                    'La asistencia tiene una justificación aprobada y debe gestionarse desde Justificaciones.'
            });

            continue;
        }

        /*
         * Si el registro ya existe, se permite corregirlo
         * aunque el becario actualmente esté retirado.
         *
         * Si el registro no existe, el becario debe estar
         * activo y habilitado para la fecha y servicio.
         */
        if (!registro) {
            if (
                becario.habilitado_para_jornada !==
                true
            ) {
                let motivo =
                    'El becario no está habilitado para este servicio y fecha.';

                if (
                    becario.estado_activo !==
                    true
                ) {
                    motivo =
                        'El becario no se encuentra activo.';
                } else if (
                    becario.servicio_habilitado !==
                    true
                ) {
                    motivo =
                        servicio ===
                        'desayuno'
                            ? 'El becario no tiene habilitado el servicio de desayuno.'
                            : 'El becario no tiene habilitado el servicio de almuerzo.';
                } else if (
                    becario.fecha_inicio_valida !==
                    true
                ) {
                    motivo =
                        'La fecha seleccionada es anterior al inicio del beneficio del becario.';
                } else if (
                    becario.fecha_fin_valida !==
                    true
                ) {
                    motivo =
                        'La fecha seleccionada es posterior al término del beneficio del becario.';
                }

                errores.push({
                    idBecario,

                    motivo
                });
            }
        }
    }

    return errores;
}

/* =========================================================
   GUARDADO MASIVO
========================================================= */

async function guardarRegistrosMasivos(
    client,
    fecha,
    servicio,
    idUsuario,
    registros
) {
    const resultado =
        await client.query(
            `
            WITH entrada AS (
                SELECT
                    x.id_becario,
                    x.estado,

                    NULLIF(
                        BTRIM(
                            x.observacion
                        ),
                        ''
                    ) AS observacion

                FROM
                    JSONB_TO_RECORDSET(
                        $4::jsonb
                    ) AS x(
                        id_becario INTEGER,
                        estado TEXT,
                        observacion TEXT
                    )
            ),

            datos AS (
                SELECT
                    e.id_becario,
                    e.estado,
                    e.observacion,

                    ra.estado::text
                        AS estado_anterior,

                    ra.hora_registro
                        AS hora_anterior

                FROM entrada e

                LEFT JOIN
                    public.registros_asistencia ra
                        ON ra.id_becario =
                           e.id_becario

                       AND ra.fecha =
                           $1::date

                       AND ra.servicio =
                           $2::public.servicio_asistencia
            )

            INSERT INTO
                public.registros_asistencia (
                    id_becario,
                    fecha,
                    servicio,
                    hora_registro,
                    estado,
                    registrado_por,
                    fecha_registro,
                    observacion
                )

            SELECT
                d.id_becario,

                $1::date,

                $2::public.servicio_asistencia,

                CASE
                    WHEN d.estado =
                        'presente'
                    THEN
                        CASE
                            WHEN
                                d.estado_anterior =
                                    'presente'

                                AND

                                d.hora_anterior
                                    IS NOT NULL

                            THEN
                                d.hora_anterior

                            ELSE
                                (
                                    CURRENT_TIMESTAMP
                                    AT TIME ZONE $5
                                )::time
                        END

                    ELSE NULL
                END,

                d.estado::public.estado_asistencia,

                $3,

                CURRENT_TIMESTAMP,

                d.observacion

            FROM datos d

            ON CONFLICT (
                id_becario,
                fecha,
                servicio
            )

            DO UPDATE SET
                estado =
                    EXCLUDED.estado,

                hora_registro =
                    CASE
                        WHEN
                            EXCLUDED.estado =
                                'presente'::public.estado_asistencia
                        THEN
                            CASE
                                WHEN
                                    public.registros_asistencia.estado =
                                        'presente'::public.estado_asistencia

                                    AND

                                    public.registros_asistencia.hora_registro
                                        IS NOT NULL

                                THEN
                                    public.registros_asistencia.hora_registro

                                ELSE
                                    (
                                        CURRENT_TIMESTAMP
                                        AT TIME ZONE $5
                                    )::time
                            END

                        ELSE NULL
                    END,

                observacion =
                    EXCLUDED.observacion,

                actualizado_por =
                    $3,

                actualizado_at =
                    CURRENT_TIMESTAMP

            RETURNING
                id,
                id_becario,
                fecha,

                servicio::text
                    AS servicio,

                estado::text
                    AS estado,

                TO_CHAR(
                    hora_registro,
                    'HH24:MI:SS'
                ) AS hora_registro,

                observacion,
                registrado_por,
                fecha_registro,
                actualizado_por,
                actualizado_at
            `,
            [
                fecha,
                servicio,
                idUsuario,
                JSON.stringify(
                    registros
                ),
                ZONA_HORARIA
            ]
        );

    return resultado.rows;
}

/* =========================================================
   DETECCIÓN DE REGLAS DE FALTAS
========================================================= */

/*
 * La pantalla Angular ya consume estas claves históricas:
 *
 * - faltasMes
 * - tres_faltas_consecutivas
 * - cinco_faltas_mensuales
 *
 * Se mantienen para no alterar asistencia.ts, asistencia.html
 * ni asistencia.scss. El cálculo interno, sin embargo, se toma
 * exclusivamente de faltas.service.js y de la función oficial
 * creada por la migración 03.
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

async function detectarAlertasFaltas(
    ejecutor,
    idsBecarios,
    fechaReferencia,
    servicioReferencia
) {
    const idsUnicos = Array.from(
        new Set(
            idsBecarios
                .map(
                    (idBecario) =>
                        obtenerEnteroPositivo(
                            idBecario
                        )
                )
                .filter(Boolean)
        )
    );

    if (
        idsUnicos.length ===
        0
    ) {
        return [];
    }

    const contadoresPendientes = [];

    /*
     * El trigger de PostgreSQL ya recalcula cada asistencia.
     * Esta llamada vuelve a obtener el contador oficial y evita
     * que el router reproduzca o contradiga la fórmula de faltas.
     */
    for (
        const idBecario
        of idsUnicos
    ) {
        const contador =
            await sincronizarContadorFaltas(
                ejecutor,
                {
                    idBecario,
                    servicio:
                        servicioReferencia,
                    fecha:
                        fechaReferencia
                }
            );

        const requiereRevision =
            contador.alertaRetiro ===
                true &&
            contador.estadoRevision ===
                'pendiente';

        if (requiereRevision) {
            contadoresPendientes.push(
                contador
            );
        }
    }

    if (
        contadoresPendientes.length ===
        0
    ) {
        return [];
    }

    const idsConAlerta =
        contadoresPendientes.map(
            (contador) =>
                contador.idBecario
        );

    const resultadoBecarios =
        await ejecutor.query(
            `
            SELECT
                b.id
                    AS id_becario,

                TRIM(
                    b.codigo_becario
                ) AS codigo_becario,

                CONCAT_WS(
                    ' ',
                    TRIM(pe.nombres),
                    TRIM(pe.apellido_paterno),
                    TRIM(pe.apellido_materno)
                ) AS nombre_completo

            FROM public.becarios b

            INNER JOIN
                public.padron_estudiantes pe
                    ON pe.id =
                       b.id_estudiante

            WHERE
                b.id =
                    ANY(
                        $1::integer[]
                    )

            ORDER BY
                pe.apellido_paterno ASC,
                pe.apellido_materno ASC,
                pe.nombres ASC,
                b.id ASC
            `,
            [
                idsConAlerta
            ]
        );

    const mapaBecarios =
        new Map(
            resultadoBecarios.rows.map(
                (fila, indice) => [
                    Number(
                        fila.id_becario
                    ),
                    {
                        indice,
                        codigoBecario:
                            fila.codigo_becario ||
                            '',
                        nombreCompleto:
                            fila.nombre_completo ||
                            ''
                    }
                ]
            )
        );

    return contadoresPendientes
        .map(
            (contador) => {
                const becario =
                    mapaBecarios.get(
                        contador.idBecario
                    );

                return {
                    idBecario:
                        contador.idBecario,

                    codigoBecario:
                        becario
                            ?.codigoBecario ||
                        '',

                    nombreCompleto:
                        becario
                            ?.nombreCompleto ||
                        '',

                    /*
                     * Propiedades esperadas actualmente por
                     * asistencia.ts. No se cambian sus nombres.
                     */
                    faltasConsecutivas:
                        contador
                            .faltasConsecutivas,

                    faltasMes:
                        contador
                            .faltasAcumuladasMes,

                    requiereRevision:
                        true,

                    causales:
                        obtenerCausalesCompatibles(
                            contador
                                .causalDetectada
                        ),

                    /*
                     * Datos adicionales compatibles con futuras
                     * pantallas. Angular ignora las propiedades
                     * que todavía no utiliza.
                     */
                    idContador:
                        contador.id,

                    servicio:
                        contador.servicio,

                    mes:
                        contador.mes,

                    anio:
                        contador.anio,

                    causalDetectada:
                        contador
                            .causalDetectada,

                    estadoRevision:
                        contador
                            .estadoRevision,

                    fechaDeteccion:
                        contador
                            .fechaDeteccion
                };
            }
        )
        .sort(
            (a, b) =>
                (
                    mapaBecarios.get(
                        a.idBecario
                    )?.indice ??
                    Number.MAX_SAFE_INTEGER
                ) -
                (
                    mapaBecarios.get(
                        b.idBecario
                    )?.indice ??
                    Number.MAX_SAFE_INTEGER
                )
        );
}

/* =========================================================
   GET /api/asistenta/asistencia
========================================================= */

router.get(
    '/',
    async (req, res) => {
        try {
            const fecha =
                normalizarTexto(
                    req.query.fecha,
                    10
                );

            const servicio =
                normalizarServicio(
                    req.query.servicio
                );

            if (
                !esFechaIsoValida(
                    fecha
                )
            ) {
                return res
                    .status(400)
                    .json({
                        ok: false,

                        mensaje:
                            'La fecha debe tener el formato YYYY-MM-DD.'
                    });
            }

            if (!servicio) {
                return res
                    .status(400)
                    .json({
                        ok: false,

                        mensaje:
                            'El servicio debe ser desayuno o almuerzo.'
                    });
            }

            const filas =
                await consultarJornada(
                    pool,
                    fecha,
                    servicio
                );

            const becarios =
                filas.map(
                    transformarFilaJornada
                );

            const resumen =
                calcularResumen(
                    becarios
                );

            const fechaActual =
                obtenerFechaActualPeru();

            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );

            return res
                .status(200)
                .json({
                    ok: true,

                    jornada: {
                        fecha,
                        servicio,

                        estado:
                            obtenerEstadoJornada(
                                resumen
                            ),

                        registrada:
                            resumen.marcados >
                            0,

                        completa:
                            resumen.sinMarcar ===
                                0 &&
                            resumen.totalProgramados >
                                0,

                        puedeEditar:
                            fecha <=
                            fechaActual,

                        fechaActual
                    },

                    resumen,

                    catalogos: {
                        servicios: [
                            {
                                valor:
                                    'desayuno',

                                etiqueta:
                                    'Desayuno'
                            },
                            {
                                valor:
                                    'almuerzo',

                                etiqueta:
                                    'Almuerzo'
                            }
                        ],

                        estados: [
                            {
                                valor:
                                    'todos',

                                etiqueta:
                                    'Todos'
                            },
                            {
                                valor:
                                    'sin_marcar',

                                etiqueta:
                                    'Sin marcar'
                            },
                            {
                                valor:
                                    'presente',

                                etiqueta:
                                    'Presente'
                            },
                            {
                                valor:
                                    'ausente',

                                etiqueta:
                                    'Ausente'
                            },
                            {
                                valor:
                                    'justificado',

                                etiqueta:
                                    'Justificado'
                            }
                        ],

                        escuelas:
                            obtenerEscuelasJornada(
                                becarios
                            )
                    },

                    becarios
                });

        } catch (error) {
            console.error(
                'Error cargando la jornada de asistencia:',
                error
            );

            return res
                .status(500)
                .json({
                    ok: false,

                    mensaje:
                        'No fue posible cargar el control de asistencia.'
                });
        }
    }
);

/* =========================================================
   POST /api/asistenta/asistencia/guardar
========================================================= */

router.post(
    '/guardar',
    async (req, res) => {
        const fecha =
            normalizarTexto(
                req.body?.fecha,
                10
            );

        const servicio =
            normalizarServicio(
                req.body?.servicio
            );

        const registrosRecibidos =
            req.body?.registros;

        const finalizarJornada =
            req.body
                ?.finalizarJornada ===
            true;

        if (
            !esFechaIsoValida(
                fecha
            )
        ) {
            return res
                .status(400)
                .json({
                    ok: false,

                    mensaje:
                        'La fecha debe tener el formato YYYY-MM-DD.'
                });
        }

        if (!servicio) {
            return res
                .status(400)
                .json({
                    ok: false,

                    mensaje:
                        'El servicio debe ser desayuno o almuerzo.'
                });
        }

        if (
            fecha >
            obtenerFechaActualPeru()
        ) {
            return res
                .status(400)
                .json({
                    ok: false,

                    codigo:
                        'FECHA_FUTURA',

                    mensaje:
                        'No se puede registrar asistencia para una fecha futura.'
                });
        }

        if (
            !Array.isArray(
                registrosRecibidos
            ) ||
            registrosRecibidos.length ===
                0
        ) {
            return res
                .status(400)
                .json({
                    ok: false,

                    mensaje:
                        'Debe enviar al menos un registro de asistencia.'
                });
        }

        if (
            registrosRecibidos.length >
            MAXIMO_REGISTROS_POR_SOLICITUD
        ) {
            return res
                .status(413)
                .json({
                    ok: false,

                    mensaje:
                        `Solo se permiten hasta ${MAXIMO_REGISTROS_POR_SOLICITUD} registros por solicitud.`
                });
        }

        const registros = [];

        const idsVistos =
            new Set();

        const idsDuplicados =
            new Set();

        const erroresValidacion = [];

        registrosRecibidos.forEach(
            (item, indice) => {
                const idBecario =
                    obtenerEnteroPositivo(
                        item?.idBecario
                    );

                const estado =
                    normalizarEstadoEntrada(
                        item?.estado
                    );

                const observacionOriginal =
                    item?.observacion;

                if (!idBecario) {
                    erroresValidacion.push({
                        indice,

                        campo:
                            'idBecario',

                        mensaje:
                            'El identificador del becario no es válido.'
                    });

                    return;
                }

                if (
                    idsVistos.has(
                        idBecario
                    )
                ) {
                    idsDuplicados.add(
                        idBecario
                    );

                    return;
                }

                idsVistos.add(
                    idBecario
                );

                if (!estado) {
                    erroresValidacion.push({
                        indice,

                        idBecario,

                        campo:
                            'estado',

                        mensaje:
                            'El estado debe ser presente o ausente.'
                    });

                    return;
                }

                if (
                    observacionOriginal !==
                        null &&

                    observacionOriginal !==
                        undefined &&

                    typeof observacionOriginal !==
                        'string'
                ) {
                    erroresValidacion.push({
                        indice,

                        idBecario,

                        campo:
                            'observacion',

                        mensaje:
                            'La observación debe ser texto.'
                    });

                    return;
                }

                if (
                    typeof observacionOriginal ===
                        'string' &&

                    observacionOriginal
                        .trim()
                        .length >
                        MAXIMO_OBSERVACION
                ) {
                    erroresValidacion.push({
                        indice,

                        idBecario,

                        campo:
                            'observacion',

                        mensaje:
                            `La observación no debe superar ${MAXIMO_OBSERVACION} caracteres.`
                    });

                    return;
                }

                registros.push({
                    id_becario:
                        idBecario,

                    estado,

                    observacion:
                        normalizarTexto(
                            observacionOriginal,
                            MAXIMO_OBSERVACION
                        ) || null
                });
            }
        );

        if (
            idsDuplicados.size >
            0
        ) {
            return res
                .status(400)
                .json({
                    ok: false,

                    codigo:
                        'BECARIOS_DUPLICADOS',

                    mensaje:
                        'La solicitud contiene becarios repetidos.',

                    idsBecarios:
                        Array.from(
                            idsDuplicados
                        )
                });
        }

        if (
            erroresValidacion.length >
            0
        ) {
            return res
                .status(400)
                .json({
                    ok: false,

                    codigo:
                        'DATOS_INVALIDOS',

                    mensaje:
                        'Algunos registros contienen información inválida.',

                    errores:
                        erroresValidacion
                });
        }

        if (
            registros.length ===
            0
        ) {
            return res
                .status(400)
                .json({
                    ok: false,

                    mensaje:
                        'No existen registros válidos para guardar.'
                });
        }

        const idsBecarios =
            registros.map(
                (registro) =>
                    registro.id_becario
            );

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

            const erroresBecarios =
                await validarBecariosParaGuardado(
                    client,
                    idsBecarios,
                    fecha,
                    servicio
                );

            if (
                erroresBecarios.length >
                0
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
                            'REGISTROS_NO_EDITABLES',

                        mensaje:
                            'Algunas asistencias no pueden modificarse.',

                        errores:
                            erroresBecarios
                    });
            }

            const guardados =
                await guardarRegistrosMasivos(
                    client,
                    fecha,
                    servicio,
                    req.usuario.id,
                    registros
                );

            const filasJornada =
                await consultarJornada(
                    client,
                    fecha,
                    servicio
                );

            const becariosJornada =
                filasJornada.map(
                    transformarFilaJornada
                );

            const resumen =
                calcularResumen(
                    becariosJornada
                );

            /*
             * Si se intenta finalizar una jornada,
             * todos los becarios deben estar marcados.
             *
             * Si faltan registros, se revierte toda
             * la operación mediante ROLLBACK.
             */
            if (
                finalizarJornada &&
                resumen.sinMarcar >
                    0
            ) {
                const pendientes =
                    becariosJornada
                        .filter(
                            (becario) =>
                                becario
                                    .asistencia
                                    .estado ===
                                'sin_marcar'
                        )
                        .map(
                            (becario) => ({
                                idBecario:
                                    becario.idBecario,

                                codigoUniversitario:
                                    becario
                                        .codigoUniversitario,

                                nombreCompleto:
                                    becario
                                        .nombreCompleto
                            })
                        );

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
                            'JORNADA_INCOMPLETA',

                        mensaje:
                            `Quedan ${resumen.sinMarcar} becarios sin marcar.`,

                        cantidadPendientes:
                            resumen.sinMarcar,

                        pendientes:
                            pendientes.slice(
                                0,
                                50
                            )
                    });
            }

            /*
             * Solo se revisan las reglas de faltas para
             * los registros que terminaron como ausencia.
             */
            const idsAusentes =
                guardados
                    .filter(
                        (registro) =>
                            registro.estado ===
                            'falta_injustificada'
                    )
                    .map(
                        (registro) =>
                            Number(
                                registro.id_becario
                            )
                    );

            const alertasRetiro =
                await detectarAlertasFaltas(
                    client,
                    idsAusentes,
                    fecha,
                    servicio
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
                        finalizarJornada
                            ? 'La jornada de asistencia se guardó correctamente.'
                            : 'Los cambios de asistencia se guardaron correctamente.',

                    jornada: {
                        fecha,
                        servicio,

                        estado:
                            obtenerEstadoJornada(
                                resumen
                            ),

                        registrada:
                            resumen.marcados >
                            0,

                        completa:
                            resumen.sinMarcar ===
                                0 &&
                            resumen.totalProgramados >
                                0
                    },

                    resumen,

                    guardado: {
                        cantidad:
                            guardados.length,

                        finalizarJornada,

                        registros:
                            guardados.map(
                                (registro) => ({
                                    id:
                                        Number(
                                            registro.id
                                        ),

                                    idBecario:
                                        Number(
                                            registro.id_becario
                                        ),

                                    fecha:
                                        registro.fecha,

                                    servicio:
                                        registro.servicio,

                                    estadoBase:
                                        registro.estado,

                                    estado:
                                        obtenerEstadoInterfaz(
                                            registro.estado
                                        ),

                                    hora:
                                        registro.hora_registro ||
                                        null,

                                    observacion:
                                        registro.observacion ||
                                        null,

                                    fechaRegistro:
                                        registro.fecha_registro,

                                    actualizadoAt:
                                        registro.actualizado_at ||
                                        null
                                })
                            )
                    },

                    alertasRetiro,

                    becarios:
                        becariosJornada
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
                        'Error realizando rollback:',
                        errorRollback
                    );
                }
            }

            console.error(
                'Error guardando asistencia:',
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
                '23503'
            ) {
                return res
                    .status(400)
                    .json({
                        ok: false,

                        mensaje:
                            'No fue posible relacionar la asistencia con el becario o usuario.'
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
                            'El estado y la hora de asistencia no cumplen las reglas de la base de datos.'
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
                            'Falta información obligatoria para guardar la asistencia.'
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
                            'El servicio o estado de asistencia no es válido.'
                    });
            }

            return res
                .status(500)
                .json({
                    ok: false,

                    mensaje:
                        'Ocurrió un error interno al guardar la asistencia.'
                });

        } finally {
            client.release();
        }
    }
);

module.exports = router;
