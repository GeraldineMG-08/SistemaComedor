'use strict';

const pool = require('../config/db');

/* =========================================================
   CONFIGURACIÓN Y CATÁLOGOS
========================================================= */

const SERVICIOS_PERMITIDOS = new Set([
    'desayuno',
    'almuerzo'
]);

const CAUSALES_RETIRO = Object.freeze({
    faltas_consecutivas:
        'Tres faltas injustificadas consecutivas',

    faltas_acumuladas_mes:
        'Cinco faltas injustificadas acumuladas en el mes',

    ambas:
        'Tres faltas consecutivas y cinco acumuladas en el mes'
});

const ESTADOS_REVISION = Object.freeze({
    pendiente: 'Pendiente',
    atendido: 'Atendido',
    descartado: 'Descartado'
});

const ORIGENES_CONTADOR = new Set([
    'calculado',
    'historico_importado'
]);

const LIMITE_HISTORIAL_PREDETERMINADO = 15;
const LIMITE_HISTORIAL_MAXIMO = 100;

/* =========================================================
   ERROR CONTROLADO DEL SERVICIO
========================================================= */

class FaltasServiceError extends Error {

    constructor({
        codigo,
        mensaje,
        status = 400,
        detalles = null
    }) {
        super(mensaje);

        this.name =
            'FaltasServiceError';

        this.codigo =
            codigo;

        this.status =
            status;

        this.detalles =
            detalles;

        Error.captureStackTrace?.(
            this,
            FaltasServiceError
        );
    }
}

/* =========================================================
   VALIDACIONES Y NORMALIZADORES
========================================================= */

function esEjecutorSql(
    valor
) {
    return Boolean(
        valor &&
        typeof valor.query ===
            'function'
    );
}

function obtenerEjecutor(
    ejecutor
) {
    return esEjecutorSql(
        ejecutor
    )
        ? ejecutor
        : pool;
}

function obtenerEnteroPositivo(
    valor,
    nombreCampo =
        'identificador'
) {
    const numero =
        Number(valor);

    if (
        !Number.isSafeInteger(
            numero
        ) ||
        numero <= 0
    ) {
        throw new FaltasServiceError({
            codigo:
                'VALOR_ENTERO_INVALIDO',

            mensaje:
                `El campo ${nombreCampo} no es válido.`,

            status:
                400,

            detalles: {
                campo:
                    nombreCampo,

                valor
            }
        });
    }

    return numero;
}

function normalizarServicio(
    valor
) {
    const servicio =
        String(
            valor || ''
        )
            .trim()
            .toLowerCase();

    if (
        !SERVICIOS_PERMITIDOS
            .has(servicio)
    ) {
        throw new FaltasServiceError({
            codigo:
                'SERVICIO_INVALIDO',

            mensaje:
                'El servicio debe ser desayuno o almuerzo.',

            status:
                400,

            detalles: {
                servicio:
                    valor
            }
        });
    }

    return servicio;
}

function normalizarMes(
    valor
) {
    const mes =
        Number(valor);

    if (
        !Number.isInteger(mes) ||
        mes < 1 ||
        mes > 12
    ) {
        throw new FaltasServiceError({
            codigo:
                'MES_INVALIDO',

            mensaje:
                'El mes debe estar entre 1 y 12.',

            status:
                400,

            detalles: {
                mes:
                    valor
            }
        });
    }

    return mes;
}

function normalizarAnio(
    valor
) {
    const anio =
        Number(valor);

    if (
        !Number.isInteger(anio) ||
        anio < 2000 ||
        anio > 2100
    ) {
        throw new FaltasServiceError({
            codigo:
                'ANIO_INVALIDO',

            mensaje:
                'El año debe estar entre 2000 y 2100.',

            status:
                400,

            detalles: {
                anio:
                    valor
            }
        });
    }

    return anio;
}

function normalizarFechaIso(
    valor,
    nombreCampo =
        'fecha'
) {
    const fecha =
        String(
            valor || ''
        ).trim();

    if (
        !/^\d{4}-\d{2}-\d{2}$/
            .test(fecha)
    ) {
        throw new FaltasServiceError({
            codigo:
                'FECHA_INVALIDA',

            mensaje:
                `El campo ${nombreCampo} debe utilizar el formato YYYY-MM-DD.`,

            status:
                400,

            detalles: {
                campo:
                    nombreCampo,

                valor
            }
        });
    }

    const [
        anio,
        mes,
        dia
    ] = fecha
        .split('-')
        .map(Number);

    const fechaUtc =
        new Date(
            Date.UTC(
                anio,
                mes - 1,
                dia
            )
        );

    const coincide =
        fechaUtc.getUTCFullYear() ===
            anio &&
        fechaUtc.getUTCMonth() ===
            mes - 1 &&
        fechaUtc.getUTCDate() ===
            dia;

    if (!coincide) {
        throw new FaltasServiceError({
            codigo:
                'FECHA_INVALIDA',

            mensaje:
                `El campo ${nombreCampo} contiene una fecha inexistente.`,

            status:
                400,

            detalles: {
                campo:
                    nombreCampo,

                valor
            }
        });
    }

    return fecha;
}

function obtenerPeriodoDesdeFecha(
    valor
) {
    const fecha =
        normalizarFechaIso(valor);

    const [
        anio,
        mes
    ] = fecha
        .split('-')
        .map(Number);

    return {
        fecha,
        mes,
        anio
    };
}

function normalizarLimite(
    valor
) {
    const limite =
        Number(valor);

    if (
        !Number.isInteger(limite)
    ) {
        return (
            LIMITE_HISTORIAL_PREDETERMINADO
        );
    }

    return Math.min(
        Math.max(
            limite,
            1
        ),
        LIMITE_HISTORIAL_MAXIMO
    );
}

function normalizarTexto(
    valor,
    maximo = 600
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
            maximo
        );
}

function numeroSeguro(
    valor,
    predeterminado = 0
) {
    const numero =
        Number(valor);

    return Number.isFinite(
        numero
    )
        ? numero
        : predeterminado;
}

function fechaBaseDatos(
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

function obtenerNombreMes(
    mes
) {
    const fecha =
        new Date(
            Date.UTC(
                2026,
                normalizarMes(mes) -
                    1,
                1
            )
        );

    const nombre =
        new Intl.DateTimeFormat(
            'es-PE',
            {
                month:
                    'long',

                timeZone:
                    'UTC'
            }
        ).format(fecha);

    return (
        nombre
            .charAt(0)
            .toUpperCase() +
        nombre.slice(1)
    );
}

/* =========================================================
   TRANSFORMADORES
========================================================= */

function transformarContador(
    fila
) {
    if (!fila) {
        return null;
    }

    const id =
        fila.contador_id ??
        fila.id;

    const idBecario =
        fila.becario_id ??
        fila.id_becario;

    const servicio =
        fila.servicio_valor ??
        fila.servicio;

    const mes =
        fila.mes_valor ??
        fila.mes;

    const anio =
        fila.anio_valor ??
        fila.anio;

    const consecutivas =
        fila.consecutivas_valor ??
        fila.faltas_consecutivas;

    const acumuladas =
        fila.acumuladas_valor ??
        fila.faltas_acumuladas_mes ??
        fila.faltas_alternadas_mes;

    const causal =
        fila.causal_valor ??
        fila.causal_detectada;

    const alerta =
        fila.alerta_valor ??
        fila.alerta_retiro;

    const revision =
        fila.revision_valor ??
        fila.estado_revision;

    const deteccion =
        fila.deteccion_valor ??
        fila.fecha_deteccion;

    const recalculacion =
        fila.recalculacion_valor ??
        fila.ultima_recalculacion;

    const servicioNormalizado =
        servicio
            ? String(servicio)
            : null;

    return {
        id:
            id === null ||
            id === undefined
                ? null
                : Number(id),

        idBecario:
            idBecario === null ||
            idBecario === undefined
                ? null
                : Number(
                    idBecario
                ),

        servicio:
            servicioNormalizado,

        servicioEtiqueta:
            servicioNormalizado ===
            'desayuno'
                ? 'Desayuno'
                : servicioNormalizado ===
                    'almuerzo'
                    ? 'Almuerzo'
                    : servicioNormalizado,

        mes:
            mes === null ||
            mes === undefined
                ? null
                : Number(mes),

        mesEtiqueta:
            mes === null ||
            mes === undefined
                ? null
                : obtenerNombreMes(
                    Number(mes)
                ),

        anio:
            anio === null ||
            anio === undefined
                ? null
                : Number(anio),

        faltasConsecutivas:
            numeroSeguro(
                consecutivas
            ),

        faltasAcumuladasMes:
            numeroSeguro(
                acumuladas
            ),

        causalDetectada:
            causal || null,

        causalEtiqueta:
            causal
                ? CAUSALES_RETIRO[
                    causal
                ] ||
                    String(causal)
                : null,

        alertaRetiro:
            Boolean(alerta),

        estadoRevision:
            revision || null,

        estadoRevisionEtiqueta:
            revision
                ? ESTADOS_REVISION[
                    revision
                ] ||
                    String(revision)
                : null,

        fechaDeteccion:
            deteccion || null,

        fechaRevision:
            fila.fecha_revision ||
            null,

        revisadoPor:
            fila.revisado_por ===
                null ||
            fila.revisado_por ===
                undefined
                ? null
                : Number(
                    fila.revisado_por
                ),

        observacionRevision:
            fila
                .observacion_revision ||
            null,

        notificado:
            Boolean(
                fila.notificado
            ),

        origen:
            fila.origen ||
            null,

        ultimaRecalculacion:
            recalculacion ||
            null
    };
}

function transformarBecarioCaso(
    fila
) {
    const nombres =
        normalizarTexto(
            fila.nombres,
            120
        );

    const apellidoPaterno =
        normalizarTexto(
            fila.apellido_paterno,
            120
        );

    const apellidoMaterno =
        normalizarTexto(
            fila.apellido_materno,
            120
        );

    const nombreCompleto = [
        nombres,
        apellidoPaterno,
        apellidoMaterno
    ]
        .filter(Boolean)
        .join(' ');

    const iniciales =
        `${
            nombres.charAt(0)
        }${
            apellidoPaterno
                .charAt(0)
        }`.toUpperCase() ||
        'BE';

    return {
        idBecario:
            Number(
                fila.id_becario
            ),

        idUsuario:
            fila.id_usuario_becario ===
                null ||
            fila.id_usuario_becario ===
                undefined
                ? null
                : Number(
                    fila
                        .id_usuario_becario
                ),

        codigoBecario:
            fila.codigo_becario ||
            '',

        estado:
            fila.estado_becario ||
            null,

        tieneDesayuno:
            Boolean(
                fila.tiene_desayuno
            ),

        tieneAlmuerzo:
            Boolean(
                fila.tiene_almuerzo
            ),

        servicioHabilitado:
            fila.servicio ===
            'desayuno'
                ? Boolean(
                    fila.tiene_desayuno
                )
                : Boolean(
                    fila.tiene_almuerzo
                ),

        estudiante: {
            id:
                fila.id_estudiante ===
                    null ||
                fila.id_estudiante ===
                    undefined
                    ? null
                    : Number(
                        fila.id_estudiante
                    ),

            codigoUniversitario:
                fila
                    .codigo_universitario ||
                '',

            dni:
                fila.dni ||
                '',

            nombres,
            apellidoPaterno,
            apellidoMaterno,
            nombreCompleto,
            iniciales,

            cicloActual:
                fila.ciclo_actual ===
                    null ||
                fila.ciclo_actual ===
                    undefined
                    ? null
                    : Number(
                        fila.ciclo_actual
                    )
        },

        escuela: {
            id:
                fila.id_escuela ===
                    null ||
                fila.id_escuela ===
                    undefined
                    ? null
                    : Number(
                        fila.id_escuela
                    ),

            nombre:
                fila.nombre_escuela ||
                ''
        }
    };
}

/* =========================================================
   EVALUACIÓN Y RECÁLCULO OFICIAL
========================================================= */

async function evaluarCausalesRetiro(
    ejecutor,
    {
        idBecario,
        servicio,
        mes,
        anio
    }
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const becarioId =
        obtenerEnteroPositivo(
            idBecario,
            'idBecario'
        );

    const servicioNormalizado =
        normalizarServicio(
            servicio
        );

    const mesNormalizado =
        normalizarMes(mes);

    const anioNormalizado =
        normalizarAnio(anio);

    const resultado =
        await db.query(
            `
            SELECT
                faltas_consecutivas,
                faltas_acumuladas_mes,

                causal_detectada::TEXT
                    AS causal_detectada,

                alerta_retiro

            FROM public.fn_calcular_resumen_faltas_servicio(
                $1,
                $2::public.servicio_comedor,
                $3::SMALLINT,
                $4::SMALLINT
            )
            `,
            [
                becarioId,
                servicioNormalizado,
                mesNormalizado,
                anioNormalizado
            ]
        );

    const fila =
        resultado.rows[0] ||
        {};

    const causal =
        fila.causal_detectada ||
        null;

    return {
        idBecario:
            becarioId,

        servicio:
            servicioNormalizado,

        mes:
            mesNormalizado,

        anio:
            anioNormalizado,

        faltasConsecutivas:
            numeroSeguro(
                fila
                    .faltas_consecutivas
            ),

        faltasAcumuladasMes:
            numeroSeguro(
                fila
                    .faltas_acumuladas_mes
            ),

        causalDetectada:
            causal,

        causalEtiqueta:
            causal
                ? CAUSALES_RETIRO[
                    causal
                ] ||
                    causal
                : null,

        alertaRetiro:
            Boolean(
                fila.alerta_retiro
            )
    };
}

async function recalcularContadorFaltas(
    ejecutor,
    {
        idBecario,
        servicio,
        mes,
        anio
    }
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const becarioId =
        obtenerEnteroPositivo(
            idBecario,
            'idBecario'
        );

    const servicioNormalizado =
        normalizarServicio(
            servicio
        );

    const mesNormalizado =
        normalizarMes(mes);

    const anioNormalizado =
        normalizarAnio(anio);

    const resultado =
        await db.query(
            `
            SELECT
                contador_id,
                becario_id,

                servicio_valor::TEXT
                    AS servicio_valor,

                mes_valor,
                anio_valor,
                consecutivas_valor,
                acumuladas_valor,

                causal_valor::TEXT
                    AS causal_valor,

                alerta_valor,

                revision_valor::TEXT
                    AS revision_valor,

                deteccion_valor,
                recalculacion_valor

            FROM public.fn_recalcular_contador_faltas(
                $1,
                $2::public.servicio_comedor,
                $3::SMALLINT,
                $4::SMALLINT
            )
            `,
            [
                becarioId,
                servicioNormalizado,
                mesNormalizado,
                anioNormalizado
            ]
        );

    const contador =
        transformarContador(
            resultado.rows[0]
        );

    if (!contador) {
        throw new FaltasServiceError({
            codigo:
                'CONTADOR_NO_GENERADO',

            mensaje:
                'No fue posible generar el contador de faltas.',

            status:
                500,

            detalles: {
                idBecario:
                    becarioId,

                servicio:
                    servicioNormalizado,

                mes:
                    mesNormalizado,

                anio:
                    anioNormalizado
            }
        });
    }

    return contador;
}

async function sincronizarContadorFaltas(
    ejecutor,
    {
        idBecario,
        servicio,
        fecha,
        mes,
        anio
    }
) {
    let periodo;

    if (fecha) {
        periodo =
            obtenerPeriodoDesdeFecha(
                fecha
            );
    } else {
        periodo = {
            mes:
                normalizarMes(mes),

            anio:
                normalizarAnio(anio)
        };
    }

    return recalcularContadorFaltas(
        ejecutor,
        {
            idBecario,
            servicio,
            mes:
                periodo.mes,
            anio:
                periodo.anio
        }
    );
}

async function recalcularFaltasBecario(
    ejecutor,
    {
        idBecario,
        servicio = null,
        mes = null,
        anio = null
    }
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const becarioId =
        obtenerEnteroPositivo(
            idBecario,
            'idBecario'
        );

    const condiciones = [
        'ra.id_becario = $1'
    ];

    const parametros = [
        becarioId
    ];

    if (
        servicio !== null &&
        servicio !== undefined
    ) {
        const servicioNormalizado =
            normalizarServicio(
                servicio
            );

        parametros.push(
            servicioNormalizado
        );

        condiciones.push(
            `ra.servicio::TEXT = $${parametros.length}`
        );
    }

    if (
        mes !== null &&
        mes !== undefined
    ) {
        const mesNormalizado =
            normalizarMes(mes);

        parametros.push(
            mesNormalizado
        );

        condiciones.push(
            `EXTRACT(MONTH FROM ra.fecha)::INTEGER = $${parametros.length}`
        );
    }

    if (
        anio !== null &&
        anio !== undefined
    ) {
        const anioNormalizado =
            normalizarAnio(anio);

        parametros.push(
            anioNormalizado
        );

        condiciones.push(
            `EXTRACT(YEAR FROM ra.fecha)::INTEGER = $${parametros.length}`
        );
    }

    const periodosResultado =
        await db.query(
            `
            SELECT DISTINCT
                ra.servicio::TEXT
                    AS servicio,

                EXTRACT(
                    MONTH FROM ra.fecha
                )::SMALLINT
                    AS mes,

                EXTRACT(
                    YEAR FROM ra.fecha
                )::SMALLINT
                    AS anio

            FROM public.registros_asistencia ra

            WHERE ${
                condiciones.join(
                    '\n AND '
                )
            }

            ORDER BY
                anio DESC,
                mes DESC,
                servicio ASC
            `,
            parametros
        );

    const contadores = [];

    for (
        const periodo
        of periodosResultado.rows
    ) {
        const contador =
            await recalcularContadorFaltas(
                db,
                {
                    idBecario:
                        becarioId,

                    servicio:
                        periodo.servicio,

                    mes:
                        periodo.mes,

                    anio:
                        periodo.anio
                }
            );

        contadores.push(
            contador
        );
    }

    return contadores;
}

/* =========================================================
   CONSULTA DEL CONTADOR Y DEL CASO
========================================================= */

const SELECT_CASO_CONTADOR = `
    SELECT
        cf.id,
        cf.id_becario,

        cf.servicio::TEXT
            AS servicio,

        cf.mes,
        cf.anio,
        cf.faltas_consecutivas,
        cf.faltas_acumuladas_mes,
        cf.faltas_alternadas_mes,
        cf.alerta_retiro,

        cf.causal_detectada::TEXT
            AS causal_detectada,

        cf.estado_revision::TEXT
            AS estado_revision,

        cf.fecha_deteccion,
        cf.fecha_revision,
        cf.revisado_por,
        cf.observacion_revision,
        cf.notificado,

        cf.origen::TEXT
            AS origen,

        cf.ultima_recalculacion,

        b.id_usuario
            AS id_usuario_becario,

        BTRIM(
            b.codigo_becario::TEXT
        ) AS codigo_becario,

        b.estado::TEXT
            AS estado_becario,

        b.tiene_desayuno,
        b.tiene_almuerzo,

        pe.id
            AS id_estudiante,

        BTRIM(
            pe.codigo_universitario::TEXT
        ) AS codigo_universitario,

        BTRIM(
            pe.dni::TEXT
        ) AS dni,

        BTRIM(
            pe.nombres::TEXT
        ) AS nombres,

        BTRIM(
            pe.apellido_paterno::TEXT
        ) AS apellido_paterno,

        BTRIM(
            pe.apellido_materno::TEXT
        ) AS apellido_materno,

        pe.ciclo_actual,

        ep.id
            AS id_escuela,

        ep.nombre_escuela

    FROM public.contador_faltas cf

    INNER JOIN public.becarios b
        ON b.id =
           cf.id_becario

    INNER JOIN public.padron_estudiantes pe
        ON pe.id =
           b.id_estudiante

    INNER JOIN public.escuelas_profesionales ep
        ON ep.id =
           pe.id_escuela
`;

async function obtenerContadorPorId(
    ejecutor,
    idContador,
    {
        bloquear = false
    } = {}
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const contadorId =
        obtenerEnteroPositivo(
            idContador,
            'idContador'
        );

    const resultado =
        await db.query(
            `
            ${SELECT_CASO_CONTADOR}

            WHERE
                cf.id = $1

            ${
                bloquear
                    ? 'FOR UPDATE OF cf, b'
                    : ''
            }
            `,
            [
                contadorId
            ]
        );

    const fila =
        resultado.rows[0];

    if (!fila) {
        return null;
    }

    return {
        contador:
            transformarContador(
                fila
            ),

        becario:
            transformarBecarioCaso(
                fila
            )
    };
}

async function obtenerContadorPorPeriodo(
    ejecutor,
    {
        idBecario,
        servicio,
        mes,
        anio,
        bloquear = false
    }
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const becarioId =
        obtenerEnteroPositivo(
            idBecario,
            'idBecario'
        );

    const servicioNormalizado =
        normalizarServicio(
            servicio
        );

    const mesNormalizado =
        normalizarMes(mes);

    const anioNormalizado =
        normalizarAnio(anio);

    const resultado =
        await db.query(
            `
            ${SELECT_CASO_CONTADOR}

            WHERE
                cf.id_becario = $1

                AND
                cf.servicio::TEXT = $2

                AND
                cf.mes = $3

                AND
                cf.anio = $4

            ${
                bloquear
                    ? 'FOR UPDATE OF cf, b'
                    : ''
            }
            `,
            [
                becarioId,
                servicioNormalizado,
                mesNormalizado,
                anioNormalizado
            ]
        );

    const fila =
        resultado.rows[0];

    if (!fila) {
        return null;
    }

    return {
        contador:
            transformarContador(
                fila
            ),

        becario:
            transformarBecarioCaso(
                fila
            )
    };
}

/* =========================================================
   JUSTIFICACIONES PENDIENTES DEL PERIODO
========================================================= */

async function obtenerJustificacionesPendientes(
    ejecutor,
    {
        idBecario,
        servicio,
        mes,
        anio
    }
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const becarioId =
        obtenerEnteroPositivo(
            idBecario,
            'idBecario'
        );

    const servicioNormalizado =
        normalizarServicio(
            servicio
        );

    const mesNormalizado =
        normalizarMes(mes);

    const anioNormalizado =
        normalizarAnio(anio);

    const resultado =
        await db.query(
            `
            WITH periodo AS (
                SELECT
                    make_date(
                        $4::INTEGER,
                        $3::INTEGER,
                        1
                    ) AS desde,

                    (
                        make_date(
                            $4::INTEGER,
                            $3::INTEGER,
                            1
                        )
                        +
                        INTERVAL '1 month'
                    )::DATE AS hasta
            )

            SELECT
                j.id
                    AS id_justificacion,

                j.id_registro_asistencia,
                j.tipo::TEXT
                    AS tipo,

                j.motivo,
                j.fecha_subida,
                j.plazo_cumplido,

                j.estado::TEXT
                    AS estado,

                ra.fecha,

                ra.servicio::TEXT
                    AS servicio,

                ra.estado::TEXT
                    AS estado_asistencia

            FROM public.justificaciones j

            INNER JOIN public.registros_asistencia ra
                ON ra.id =
                   j.id_registro_asistencia

            CROSS JOIN periodo p

            WHERE
                ra.id_becario = $1

                AND
                ra.servicio::TEXT = $2

                AND
                ra.fecha >= p.desde

                AND
                ra.fecha < p.hasta

                AND
                j.estado =
                    'pendiente'
                    ::public.estado_justificacion

            ORDER BY
                ra.fecha ASC,
                j.id ASC
            `,
            [
                becarioId,
                servicioNormalizado,
                mesNormalizado,
                anioNormalizado
            ]
        );

    const solicitudes =
        resultado.rows.map(
            (fila) => ({
                idJustificacion:
                    Number(
                        fila
                            .id_justificacion
                    ),

                idRegistroAsistencia:
                    Number(
                        fila
                            .id_registro_asistencia
                    ),

                tipo:
                    fila.tipo,

                motivo:
                    fila.motivo ||
                    '',

                fechaSubida:
                    fila.fecha_subida,

                plazoCumplido:
                    Boolean(
                        fila
                            .plazo_cumplido
                    ),

                estado:
                    fila.estado,

                fechaAsistencia:
                    fechaBaseDatos(
                        fila.fecha
                    ),

                servicio:
                    fila.servicio,

                estadoAsistencia:
                    fila
                        .estado_asistencia
            })
        );

    return {
        cantidad:
            solicitudes.length,

        existen:
            solicitudes.length >
            0,

        solicitudes
    };
}

/* =========================================================
   HISTORIAL DE EVIDENCIA
========================================================= */

async function obtenerHistorialAsistenciaPeriodo(
    ejecutor,
    {
        idBecario,
        servicio,
        mes,
        anio,
        limite =
            LIMITE_HISTORIAL_PREDETERMINADO,

        soloFaltasInjustificadas = false,

        ordenAscendente = false
    }
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const becarioId =
        obtenerEnteroPositivo(
            idBecario,
            'idBecario'
        );

    const servicioNormalizado =
        normalizarServicio(
            servicio
        );

    const mesNormalizado =
        normalizarMes(mes);

    const anioNormalizado =
        normalizarAnio(anio);

    const limiteNormalizado =
        normalizarLimite(
            limite
        );

    const resultado =
        await db.query(
            `
            WITH periodo AS (
                SELECT
                    make_date(
                        $4::INTEGER,
                        $3::INTEGER,
                        1
                    ) AS desde,

                    (
                        make_date(
                            $4::INTEGER,
                            $3::INTEGER,
                            1
                        )
                        +
                        INTERVAL '1 month'
                    )::DATE AS hasta
            )

            SELECT
                ra.id,
                ra.fecha,

                ra.servicio::TEXT
                    AS servicio,

                ra.estado::TEXT
                    AS estado,

                ra.hora_registro,
                ra.observacion,
                ra.fecha_registro,
                ra.registrado_por,
                ra.actualizado_por,
                ra.actualizado_at,

                j.id
                    AS id_justificacion,

                j.estado::TEXT
                    AS estado_justificacion,

                j.tipo::TEXT
                    AS tipo_justificacion,

                j.fecha_subida
                    AS fecha_solicitud,

                j.fecha_revision
                    AS fecha_revision_justificacion

            FROM public.registros_asistencia ra

            CROSS JOIN periodo p

            LEFT JOIN LATERAL (
                SELECT
                    j.id,
                    j.estado,
                    j.tipo,
                    j.fecha_subida,
                    j.fecha_revision

                FROM public.justificaciones j

                WHERE j.id_registro_asistencia =
                    ra.id

                ORDER BY
                    j.fecha_subida DESC NULLS LAST,
                    j.id DESC

                LIMIT 1
            ) j
                ON TRUE

            WHERE
                ra.id_becario = $1

                AND
                ra.servicio::TEXT = $2

                AND
                ra.fecha >= p.desde

                AND
                ra.fecha < p.hasta

                AND
                (
                    NOT $6::BOOLEAN

                    OR
                    ra.estado =
                        'falta_injustificada'
                        ::public.estado_asistencia
                )

            ORDER BY
                ra.fecha ${
                    ordenAscendente
                        ? 'ASC'
                        : 'DESC'
                },
                ra.id ${
                    ordenAscendente
                        ? 'ASC'
                        : 'DESC'
                }

            LIMIT $5
            `,
            [
                becarioId,
                servicioNormalizado,
                mesNormalizado,
                anioNormalizado,
                limiteNormalizado,
                Boolean(
                    soloFaltasInjustificadas
                )
            ]
        );

    return resultado.rows.map(
        (fila) => ({
            id:
                Number(
                    fila.id
                ),

            fecha:
                fechaBaseDatos(
                    fila.fecha
                ),

            servicio:
                fila.servicio,

            estado:
                fila.estado,

            horaRegistro:
                fila.hora_registro ||
                null,

            observacion:
                fila.observacion ||
                null,

            fechaRegistro:
                fila.fecha_registro ||
                null,

            registradoPor:
                fila.registrado_por ===
                    null ||
                fila.registrado_por ===
                    undefined
                    ? null
                    : Number(
                        fila
                            .registrado_por
                    ),

            actualizadoPor:
                fila.actualizado_por ===
                    null ||
                fila.actualizado_por ===
                    undefined
                    ? null
                    : Number(
                        fila
                            .actualizado_por
                    ),

            actualizadoAt:
                fila.actualizado_at ||
                null,

            justificacion:
                fila.id_justificacion
                    ? {
                        id:
                            Number(
                                fila
                                    .id_justificacion
                            ),

                        estado:
                            fila
                                .estado_justificacion,

                        tipo:
                            fila
                                .tipo_justificacion,

                        fechaSolicitud:
                            fila
                                .fecha_solicitud ||
                            null,

                        fechaRevision:
                            fila
                                .fecha_revision_justificacion ||
                            null
                    }
                    : null
        })
    );
}

async function obtenerEvidenciaFaltasPeriodo(
    ejecutor,
    {
        idBecario,
        servicio,
        mes,
        anio,
        limite = 50
    }
) {
    /*
       Fallback seguro: se muestran todas las faltas injustificadas del
       periodo. La función PostgreSQL oficial calcula la racha a partir de
       la secuencia completa, por lo que no se reconstruye una racha parcial
       sin incluir presentes en la evidencia visible.
    */
    return obtenerHistorialAsistenciaPeriodo(
        ejecutor,
        {
            idBecario,
            servicio,
            mes,
            anio,
            limite,
            soloFaltasInjustificadas: true,
            ordenAscendente: true
        }
    );
}

async function obtenerResumenJustificacionesPeriodo(
    ejecutor,
    {
        idBecario,
        servicio,
        mes,
        anio
    }
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const becarioId =
        obtenerEnteroPositivo(
            idBecario,
            'idBecario'
        );

    const servicioNormalizado =
        normalizarServicio(
            servicio
        );

    const mesNormalizado =
        normalizarMes(mes);

    const anioNormalizado =
        normalizarAnio(anio);

    const resultado =
        await db.query(
            `
            WITH periodo AS (
                SELECT
                    make_date(
                        $4::INTEGER,
                        $3::INTEGER,
                        1
                    ) AS desde,

                    (
                        make_date(
                            $4::INTEGER,
                            $3::INTEGER,
                            1
                        )
                        +
                        INTERVAL '1 month'
                    )::DATE AS hasta
            )

            SELECT
                COUNT(j.id)::INTEGER
                    AS total,

                COUNT(j.id) FILTER (
                    WHERE
                        j.estado =
                            'pendiente'
                            ::public.estado_justificacion
                )::INTEGER
                    AS pendientes,

                COUNT(j.id) FILTER (
                    WHERE
                        j.estado =
                            'aprobada'
                            ::public.estado_justificacion
                )::INTEGER
                    AS aprobadas,

                COUNT(j.id) FILTER (
                    WHERE
                        j.estado =
                            'rechazada'
                            ::public.estado_justificacion
                )::INTEGER
                    AS rechazadas,

                COUNT(j.id) FILTER (
                    WHERE
                        j.estado =
                            'vencida'
                            ::public.estado_justificacion
                )::INTEGER
                    AS vencidas

            FROM public.registros_asistencia ra

            CROSS JOIN periodo p

            LEFT JOIN public.justificaciones j
                ON j.id_registro_asistencia =
                   ra.id

            WHERE
                ra.id_becario = $1

                AND
                ra.servicio::TEXT = $2

                AND
                ra.fecha >= p.desde

                AND
                ra.fecha < p.hasta
            `,
            [
                becarioId,
                servicioNormalizado,
                mesNormalizado,
                anioNormalizado
            ]
        );

    const fila =
        resultado.rows[0] ||
        {};

    return {
        total:
            numeroSeguro(
                fila.total
            ),

        pendientes:
            numeroSeguro(
                fila.pendientes
            ),

        aprobadas:
            numeroSeguro(
                fila.aprobadas
            ),

        rechazadas:
            numeroSeguro(
                fila.rechazadas
            ),

        vencidas:
            numeroSeguro(
                fila.vencidas
            )
    };
}

async function obtenerSancionesAnteriores(
    ejecutor,
    {
        idBecario,
        limite = 10
    }
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const becarioId =
        obtenerEnteroPositivo(
            idBecario,
            'idBecario'
        );

    const limiteNormalizado =
        normalizarLimite(
            limite
        );

    const resultado =
        await db.query(
            `
            SELECT
                hs.id,
                hs.id_contador_faltas,
                hs.fecha_sancion,
                hs.motivo_detallado,
                hs.sancionado_por,

                hs.servicio::TEXT
                    AS servicio,

                hs.causal::TEXT
                    AS causal,

                hs.mes,
                hs.anio,
                hs.faltas_consecutivas_snapshot,
                hs.faltas_acumuladas_mes_snapshot,
                hs.retiro_servicio,

                hs.origen_registro::TEXT
                    AS origen_registro,

                ts.id
                    AS id_tipo_sancion,

                BTRIM(
                    ts.codigo::TEXT
                ) AS codigo_sancion,

                ts.nombre
                    AS nombre_sancion,

                ts.descripcion
                    AS descripcion_sancion,

                ts.es_definitiva,
                ts.retira_servicio,

                BTRIM(
                    u.codigo_usuario::TEXT
                ) AS codigo_usuario_sancionador

            FROM public.historial_sanciones hs

            INNER JOIN public.tipos_sanciones ts
                ON ts.id =
                   hs.id_tipo_sancion

            LEFT JOIN public.usuarios u
                ON u.id =
                   hs.sancionado_por

            WHERE
                hs.id_becario = $1

            ORDER BY
                hs.fecha_sancion DESC,
                hs.id DESC

            LIMIT $2
            `,
            [
                becarioId,
                limiteNormalizado
            ]
        );

    return resultado.rows.map(
        (fila) => ({
            id:
                Number(
                    fila.id
                ),

            idContadorFaltas:
                fila.id_contador_faltas ===
                    null ||
                fila.id_contador_faltas ===
                    undefined
                    ? null
                    : Number(
                        fila
                            .id_contador_faltas
                    ),

            fechaSancion:
                fila.fecha_sancion,

            motivoDetallado:
                fila.motivo_detallado,

            sancionadoPor:
                fila.sancionado_por ===
                    null ||
                fila.sancionado_por ===
                    undefined
                    ? null
                    : Number(
                        fila
                            .sancionado_por
                    ),

            codigoUsuarioSancionador:
                fila
                    .codigo_usuario_sancionador ||
                null,

            servicio:
                fila.servicio ||
                null,

            causal:
                fila.causal ||
                null,

            causalEtiqueta:
                fila.causal
                    ? CAUSALES_RETIRO[
                        fila.causal
                    ] ||
                        fila.causal
                    : null,

            mes:
                fila.mes ===
                    null ||
                fila.mes ===
                    undefined
                    ? null
                    : Number(
                        fila.mes
                    ),

            anio:
                fila.anio ===
                    null ||
                fila.anio ===
                    undefined
                    ? null
                    : Number(
                        fila.anio
                    ),

            faltasConsecutivas:
                fila
                    .faltas_consecutivas_snapshot ===
                    null ||
                fila
                    .faltas_consecutivas_snapshot ===
                    undefined
                    ? null
                    : Number(
                        fila
                            .faltas_consecutivas_snapshot
                    ),

            faltasAcumuladasMes:
                fila
                    .faltas_acumuladas_mes_snapshot ===
                    null ||
                fila
                    .faltas_acumuladas_mes_snapshot ===
                    undefined
                    ? null
                    : Number(
                        fila
                            .faltas_acumuladas_mes_snapshot
                    ),

            retiroServicio:
                Boolean(
                    fila.retiro_servicio
                ),

            origenRegistro:
                fila.origen_registro,

            tipoSancion: {
                id:
                    Number(
                        fila
                            .id_tipo_sancion
                    ),

                codigo:
                    fila
                        .codigo_sancion,

                nombre:
                    fila
                        .nombre_sancion,

                descripcion:
                    fila
                        .descripcion_sancion ||
                    null,

                esDefinitiva:
                    Boolean(
                        fila
                            .es_definitiva
                    ),

                retiraServicio:
                    Boolean(
                        fila
                            .retira_servicio
                    )
            }
        })
    );
}

async function obtenerHistorialEvaluacion(
    ejecutor,
    {
        idContador,
        limiteAsistencias =
            LIMITE_HISTORIAL_PREDETERMINADO,

        limiteSanciones = 10,

        bloquear = false
    }
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const caso =
        await obtenerContadorPorId(
            db,
            idContador,
            {
                bloquear
            }
        );

    if (!caso) {
        return null;
    }

    const datosPeriodo = {
        idBecario:
            caso
                .contador
                .idBecario,

        servicio:
            caso
                .contador
                .servicio,

        mes:
            caso
                .contador
                .mes,

        anio:
            caso
                .contador
                .anio
    };

    const faltasQueSustentanCausal =
        await obtenerEvidenciaFaltasPeriodo(
            db,
            {
                ...datosPeriodo,

                limite:
                    limiteAsistencias
            }
        );

    const resumenJustificaciones =
        await obtenerResumenJustificacionesPeriodo(
            db,
            datosPeriodo
        );

    const justificacionesPendientes =
        await obtenerJustificacionesPendientes(
            db,
            datosPeriodo
        );

    const ultimaFalta =
        faltasQueSustentanCausal.at(-1) ||
        null;

    return {
        ...caso,

        periodo: {
            mes:
                caso.contador.mes,

            mesEtiqueta:
                caso
                    .contador
                    .mesEtiqueta,

            anio:
                caso.contador.anio
        },

        evidencia: {
            faltasQueSustentanCausal,

            ultimaFalta,

            resumenJustificaciones,
            justificacionesPendientes
        },

        bloqueos: {
            servicioYaRetirado:
                !caso
                    .becario
                    .servicioHabilitado,

            tieneJustificacionesPendientes:
                justificacionesPendientes
                    .existen,

            casoHistorico:
                caso
                    .contador
                    .origen ===
                'historico_importado',

            casoYaResuelto:
                caso
                    .contador
                    .estadoRevision !==
                'pendiente',

            causalNoVigente:
                !caso
                    .contador
                    .alertaRetiro
        },

        puedeResolver:
            caso
                .contador
                .origen ===
                'calculado' &&

            caso
                .contador
                .estadoRevision ===
                'pendiente' &&

            caso
                .contador
                .alertaRetiro &&

            caso
                .becario
                .servicioHabilitado &&

            !justificacionesPendientes
                .existen
    };
}

/* =========================================================
   SINCRONIZACIÓN EXPLÍCITA DE CASOS INCONSISTENTES
========================================================= */

async function sincronizarCasosPendientesConBeneficios(
    ejecutor,
    {
        idUsuario,
        idBecario = null,
        servicio = null,
        idContador = null
    }
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const usuarioId =
        obtenerEnteroPositivo(
            idUsuario,
            'idUsuario'
        );

    const becarioId =
        idBecario === null ||
        idBecario === undefined
            ? null
            : obtenerEnteroPositivo(
                idBecario,
                'idBecario'
            );

    const contadorId =
        idContador === null ||
        idContador === undefined
            ? null
            : obtenerEnteroPositivo(
                idContador,
                'idContador'
            );

    const servicioNormalizado =
        servicio === null ||
        servicio === undefined ||
        servicio === ''
            ? null
            : normalizarServicio(
                servicio
            );

    const observacion =
        'Caso regularizado automáticamente porque el servicio evaluado ya había sido retirado previamente.';

    const resultado =
        await db.query(
            `
            WITH casos_inconsistentes AS (
                SELECT
                    cf.id,
                    cf.servicio::TEXT
                        AS servicio,
                    cf.estado_revision::TEXT
                        AS estado_anterior

                FROM public.contador_faltas cf

                INNER JOIN public.becarios b
                    ON b.id = cf.id_becario

                WHERE cf.estado_revision =
                    'pendiente'
                    ::public.estado_revision_caso_retiro

                    AND cf.origen =
                        'calculado'
                        ::public.origen_contador_faltas

                    AND (
                        (
                            cf.servicio =
                                'desayuno'
                                ::public.servicio_comedor

                            AND NOT b.tiene_desayuno
                        )

                        OR

                        (
                            cf.servicio =
                                'almuerzo'
                                ::public.servicio_comedor

                            AND NOT b.tiene_almuerzo
                        )
                    )

                    AND (
                        $1::INTEGER IS NULL

                        OR cf.id_becario = $1
                    )

                    AND (
                        $2::TEXT IS NULL

                        OR cf.servicio::TEXT = $2
                    )

                    AND (
                        $3::INTEGER IS NULL

                        OR cf.id = $3
                    )

                FOR UPDATE OF cf, b
            )

            UPDATE public.contador_faltas cf

            SET
                estado_revision =
                    'descartado'
                    ::public.estado_revision_caso_retiro,

                fecha_revision =
                    CURRENT_TIMESTAMP,

                revisado_por = $4,

                observacion_revision = $5

            FROM casos_inconsistentes ci

            WHERE cf.id = ci.id

            RETURNING
                cf.id,
                ci.servicio,
                ci.estado_anterior,

                cf.estado_revision::TEXT
                    AS estado_final,

                cf.observacion_revision
            `,
            [
                becarioId,
                servicioNormalizado,
                contadorId,
                usuarioId,
                observacion
            ]
        );

    return resultado.rows.map(
        (fila) => ({
            id:
                Number(
                    fila.id
                ),

            servicio:
                fila.servicio,

            estadoAnterior:
                fila.estado_anterior,

            estadoFinal:
                fila.estado_final,

            observacion:
                fila.observacion_revision
        })
    );
}

/* =========================================================
   VALIDACIÓN TRANSACCIONAL ANTES DE UNA DECISIÓN
========================================================= */

async function validarCasoParaDecision(
    ejecutor,
    {
        idContador
    }
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const casoInicial =
        await obtenerContadorPorId(
            db,
            idContador,
            {
                bloquear:
                    true
            }
        );

    if (!casoInicial) {
        throw new FaltasServiceError({
            codigo:
                'CASO_NO_ENCONTRADO',

            mensaje:
                'El caso de retiro solicitado no existe.',

            status:
                404
        });
    }

    if (
        casoInicial
            .contador
            .origen !==
        'calculado'
    ) {
        throw new FaltasServiceError({
            codigo:
                'CASO_HISTORICO_SOLO_LECTURA',

            mensaje:
                'Los casos históricos solo pueden consultarse.',

            status:
                409,

            detalles:
                casoInicial
        });
    }

    if (
        casoInicial
            .contador
            .estadoRevision !==
        'pendiente'
    ) {
        throw new FaltasServiceError({
            codigo:
                'CASO_YA_REVISADO',

            mensaje:
                'Este caso ya fue atendido o descartado por otro usuario.',

            status:
                409,

            detalles: {
                estadoActual:
                    casoInicial
                        .contador
                        .estadoRevision
            }
        });
    }

    if (
        !casoInicial
            .becario
            .servicioHabilitado
    ) {
        throw new FaltasServiceError({
            codigo:
                'SERVICIO_YA_RETIRADO',

            mensaje:
                'El servicio relacionado ya fue retirado al becario.',

            status:
                409,

            detalles: {
                servicio:
                    casoInicial
                        .contador
                        .servicio
            }
        });
    }

    await recalcularContadorFaltas(
        db,
        {
            idBecario:
                casoInicial
                    .contador
                    .idBecario,

            servicio:
                casoInicial
                    .contador
                    .servicio,

            mes:
                casoInicial
                    .contador
                    .mes,

            anio:
                casoInicial
                    .contador
                    .anio
        }
    );

    const casoActualizado =
        await obtenerContadorPorId(
            db,
            idContador,
            {
                bloquear:
                    true
            }
        );

    if (
        !casoActualizado ||
        !casoActualizado
            .contador
            .alertaRetiro ||
        casoActualizado
            .contador
            .estadoRevision !==
            'pendiente'
    ) {
        throw new FaltasServiceError({
            codigo:
                'CAUSAL_YA_NO_VIGENTE',

            mensaje:
                'La causal ya no se encuentra vigente después de recalcular las faltas.',

            status:
                409,

            detalles:
                casoActualizado
        });
    }

    const pendientes =
        await obtenerJustificacionesPendientes(
            db,
            {
                idBecario:
                    casoActualizado
                        .contador
                        .idBecario,

                servicio:
                    casoActualizado
                        .contador
                        .servicio,

                mes:
                    casoActualizado
                        .contador
                        .mes,

                anio:
                    casoActualizado
                        .contador
                        .anio
            }
        );

    if (
        pendientes.existen
    ) {
        throw new FaltasServiceError({
            codigo:
                'JUSTIFICACIONES_PENDIENTES',

            mensaje:
                'El caso no puede resolverse mientras existan justificaciones pendientes relacionadas.',

            status:
                409,

            detalles:
                pendientes
        });
    }

    return {
        ...casoActualizado,

        justificacionesPendientes:
            pendientes
    };
}

/* =========================================================
   VALIDACIÓN DE USUARIO RESPONSABLE
========================================================= */

async function validarUsuarioAsistentaSocial(
    ejecutor,
    idUsuario
) {
    const db =
        obtenerEjecutor(
            ejecutor
        );

    const usuarioId =
        obtenerEnteroPositivo(
            idUsuario,
            'idUsuario'
        );

    const resultado =
        await db.query(
            `
            SELECT
                u.id,

                BTRIM(
                    u.codigo_usuario::TEXT
                ) AS codigo_usuario,

                u.rol::TEXT
                    AS rol,

                u.estado::TEXT
                    AS estado

            FROM public.usuarios u

            WHERE
                u.id = $1

            LIMIT 1
            `,
            [
                usuarioId
            ]
        );

    const usuario =
        resultado.rows[0];

    if (!usuario) {
        throw new FaltasServiceError({
            codigo:
                'USUARIO_NO_ENCONTRADO',

            mensaje:
                'El usuario responsable no existe.',

            status:
                404
        });
    }

    if (
        usuario.rol !==
            'asistenta_social' ||
        usuario.estado !==
            'activo'
    ) {
        throw new FaltasServiceError({
            codigo:
                'USUARIO_NO_AUTORIZADO',

            mensaje:
                'Solo una asistenta social activa puede resolver casos de retiro.',

            status:
                403,

            detalles: {
                rol:
                    usuario.rol,

                estado:
                    usuario.estado
            }
        });
    }

    return {
        id:
            Number(
                usuario.id
            ),

        codigoUsuario:
            usuario
                .codigo_usuario,

        rol:
            usuario.rol,

        estado:
            usuario.estado
    };
}

/* =========================================================
   EXPORTACIONES
========================================================= */

module.exports = {
    FaltasServiceError,

    SERVICIOS_PERMITIDOS,
    CAUSALES_RETIRO,
    ESTADOS_REVISION,
    ORIGENES_CONTADOR,

    normalizarServicio,
    normalizarMes,
    normalizarAnio,
    normalizarFechaIso,
    obtenerPeriodoDesdeFecha,
    transformarContador,

    evaluarCausalesRetiro,
    recalcularContadorFaltas,
    sincronizarContadorFaltas,
    recalcularFaltasBecario,

    obtenerContadorPorId,
    obtenerContadorPorPeriodo,
    obtenerJustificacionesPendientes,
    obtenerHistorialAsistenciaPeriodo,
    obtenerEvidenciaFaltasPeriodo,
    obtenerResumenJustificacionesPeriodo,
    obtenerSancionesAnteriores,
    obtenerHistorialEvaluacion,

    sincronizarCasosPendientesConBeneficios,
    validarCasoParaDecision,
    validarUsuarioAsistentaSocial
};
