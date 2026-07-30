const pool = require('../config/db');
const { insertarArchivoPdf } = require('../services/archivos.service');

class JustificacionesRepository {

  /**
   * Helper privado: Notificaciones unificadas
   */
  static async #crearNotificacion(executor, { id_usuario, titulo, mensaje, tipo = 'info' }) {
    const query = `
      INSERT INTO notificaciones (id_usuario, titulo, mensaje, tipo, leida)
      VALUES ($1, $2, $3, $4, false);
    `;
    await executor.query(query, [id_usuario, titulo, mensaje, tipo]);
  }

  /**
   * Helper privado: Recálculo exacto de faltas por servicio
   * Utilizado al aprobar una justificación para ajustar las rachas de faltas.
   */
  static async #recalcularContadorFaltas(executor, idBecario, servicio) {
    const query = `
      WITH ordenados AS (
        SELECT 
          estado,
          ROW_NUMBER() OVER (ORDER BY fecha DESC, hora_registro DESC) AS rn
        FROM registros_asistencia
        WHERE id_becario = $1 AND servicio = $2
      ),
      primera_no_falta AS (
        SELECT MIN(rn) AS corte
        FROM ordenados
        WHERE estado <> 'falta_injustificada'
      ),
      consecutivas_calc AS (
        SELECT 
          CASE 
            WHEN (SELECT corte FROM primera_no_falta) IS NULL THEN (SELECT COUNT(*)::INT FROM ordenados)
            ELSE (SELECT corte FROM primera_no_falta)::INT - 1
          END AS consecutivas
      ),
      alternadas_calc AS (
        SELECT COUNT(*)::INT AS alternadas
        FROM registros_asistencia
        WHERE id_becario = $1 
          AND servicio = $2 
          AND estado = 'falta_injustificada'
          AND EXTRACT(MONTH FROM fecha) = EXTRACT(MONTH FROM CURRENT_DATE)
          AND EXTRACT(YEAR FROM fecha) = EXTRACT(YEAR FROM CURRENT_DATE)
      )
      INSERT INTO contador_faltas (id_becario, servicio, mes, anio, faltas_consecutivas, faltas_alternadas_mes)
      VALUES (
        $1, 
        $2, 
        EXTRACT(MONTH FROM CURRENT_DATE)::INT, 
        EXTRACT(YEAR FROM CURRENT_DATE)::INT, 
        (SELECT consecutivas FROM consecutivas_calc), 
        (SELECT alternadas FROM alternadas_calc)
      )
      ON CONFLICT (id_becario, servicio, mes, anio) 
      DO UPDATE SET 
        faltas_consecutivas = EXCLUDED.faltas_consecutivas,
        faltas_alternadas_mes = EXCLUDED.faltas_alternadas_mes;
    `;
    await executor.query(query, [idBecario, servicio]);
  }

  /**
   * 1. Obtener datos básicos del becario
   */
  static async obtenerBecarioPorUsuario(idUsuario) {
    const query = `
      SELECT id, id_usuario, codigo_becario, estado, tiene_desayuno, tiene_almuerzo 
      FROM becarios 
      WHERE id_usuario = $1 
      LIMIT 1;
    `;
    const { rows } = await pool.query(query, [idUsuario]);
    return rows[0] || null;
  }

  /**
   * 2. Dashboard: Métrica de tarjetas, Contadores y Estado del Beneficio
   */
  static async obtenerDashboard(idBecario) {
    const queryTarjetasYEstado = `
      SELECT 
        b.estado AS estado_beneficio,
        COUNT(j.id)::INT AS total,
        COUNT(j.id) FILTER (WHERE j.estado = 'pendiente')::INT AS pendientes,
        COUNT(j.id) FILTER (WHERE j.estado = 'aprobada')::INT AS aprobadas,
        COUNT(j.id) FILTER (WHERE j.estado IN ('rechazada', 'vencida'))::INT AS observadas
      FROM becarios b
      LEFT JOIN registros_asistencia r ON r.id_becario = b.id
      LEFT JOIN justificaciones j ON j.id_registro_asistencia = r.id
      WHERE b.id = $1
      GROUP BY b.estado;
    `;

    const queryContadores = `
      SELECT servicio, faltas_consecutivas, faltas_alternadas_mes
      FROM contador_faltas
      WHERE id_becario = $1 
        AND mes = EXTRACT(MONTH FROM CURRENT_DATE)
        AND anio = EXTRACT(YEAR FROM CURRENT_DATE);
    `;

    const [resDashboard, resContadores] = await Promise.all([
      pool.query(queryTarjetasYEstado, [idBecario]),
      pool.query(queryContadores, [idBecario])
    ]);

    const row = resDashboard.rows[0] || { 
      total: 0, pendientes: 0, aprobadas: 0, observadas: 0, estado_beneficio: 'INACTIVO' 
    };

    const faltas = {
      desayuno: { consecutivas: 0, alternadas: 0 },
      almuerzo: { consecutivas: 0, alternadas: 0 }
    };

    resContadores.rows.forEach(c => {
      const s = c.servicio ? c.servicio.toLowerCase() : '';
      if (faltas[s]) {
        faltas[s].consecutivas = c.faltas_consecutivas || 0;
        faltas[s].alternadas = c.faltas_alternadas_mes || 0;
      }
    });

    return {
      estadoBeneficio: row.estado_beneficio,
      tarjetas: {
        total: row.total,
        pendientes: row.pendientes,
        aprobadas: row.aprobadas,
        observadas: row.observadas
      },
      faltas
    };
  }

  /**
   * 3. Historial de Justificaciones del Becario
   */
  static async listarHistorial(idBecario, estadoFiltro = null) {
    let query = `
      SELECT 
        j.id,
        j.id_registro_asistencia,
        r.fecha AS fecha_falta,
        r.servicio,
        j.tipo,
        j.motivo,
        j.estado,
        j.plazo_cumplido,
        j.fecha_subida,
        j.fecha_revision,
        j.id_archivo_fut,
        j.id_archivo_sustento,
        j.ruta_fut,
        j.ruta_sustento,
        af.nombre_original AS nombre_archivo_fut,
        ast.nombre_original AS nombre_archivo_sustento,
        af.mime_type AS mime_archivo_fut,
        ast.mime_type AS mime_archivo_sustento,
        j.observaciones_revision
      FROM justificaciones j
      INNER JOIN registros_asistencia r ON r.id = j.id_registro_asistencia
      LEFT JOIN public.archivos af ON af.id = j.id_archivo_fut
      LEFT JOIN public.archivos ast ON ast.id = j.id_archivo_sustento
      WHERE r.id_becario = $1
    `;

    const params = [idBecario];

    if (estadoFiltro && estadoFiltro !== 'todos') {
      params.push(estadoFiltro);
      query += ` AND j.estado = $${params.length}`;
    }

    query += ` ORDER BY j.fecha_subida DESC;`;

    const { rows } = await pool.query(query, params);
    return rows;
  }

  /**
   * 4. Faltas Habilitadas para Justificar (Ventana de 24 Horas)
   */
  static async listarFaltasPendientes(idBecario) {
    const query = `
      SELECT 
        r.id,
        r.fecha,
        r.servicio,
        r.hora_registro,
        r.fecha_registro,
        (r.fecha_registro + INTERVAL '24 hours') AS fecha_limite,
        ROUND(EXTRACT(EPOCH FROM ((r.fecha_registro + INTERVAL '24 hours') - CURRENT_TIMESTAMP)) / 3600, 1) AS horas_restantes
      FROM registros_asistencia r
      WHERE r.id_becario = $1
        AND r.estado = 'falta_injustificada'
        AND (r.fecha_registro + INTERVAL '24 hours') >= CURRENT_TIMESTAMP
        AND NOT EXISTS (
          SELECT 1
          FROM justificaciones j
          WHERE j.id_registro_asistencia = r.id
            AND j.estado <> 'rechazada'
        )
      ORDER BY r.fecha_registro DESC, r.id DESC;
    `;

    const { rows } = await pool.query(query, [idBecario]);
    return rows;
  }

  /**
   * 5. Detalle de una Justificación
   */
  static async obtenerDetalle(idJustificacion, idBecario) {
    const query = `
      SELECT 
        j.id,
        j.id_registro_asistencia,
        r.fecha AS fecha_falta,
        r.servicio,
        j.tipo,
        j.motivo,
        j.estado,
        j.plazo_cumplido,
        j.observaciones_revision,
        j.id_archivo_fut,
        j.id_archivo_sustento,
        j.ruta_fut,
        j.ruta_sustento,
        af.nombre_original AS nombre_archivo_fut,
        ast.nombre_original AS nombre_archivo_sustento,
        af.mime_type AS mime_archivo_fut,
        ast.mime_type AS mime_archivo_sustento,
        j.fecha_subida,
        j.fecha_revision
      FROM justificaciones j
      INNER JOIN registros_asistencia r ON r.id = j.id_registro_asistencia
      LEFT JOIN public.archivos af ON af.id = j.id_archivo_fut
      LEFT JOIN public.archivos ast ON ast.id = j.id_archivo_sustento
      WHERE j.id = $1 AND r.id_becario = $2;
    `;

    const { rows } = await pool.query(query, [idJustificacion, idBecario]);
    return rows[0] || null;
  }

  /**
   * 6. Registrar Justificación
   * Permite el registro ÚNICAMENTE si la falta está dentro de las 24h.
   */
  static async registrarJustificacion(data) {
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const checkQuery = `
        SELECT 
          r.estado,
          (SELECT COUNT(*)::INT FROM justificaciones WHERE id_registro_asistencia = r.id AND estado <> 'rechazada') AS ya_justificada,
          r.fecha_registro,
          (r.fecha_registro + INTERVAL '24 hours') AS fecha_limite,
          (r.fecha_registro + INTERVAL '24 hours') >= CURRENT_TIMESTAMP AS dentro_de_plazo
        FROM registros_asistencia r
        INNER JOIN becarios b ON b.id = r.id_becario
        WHERE r.id = $1 AND b.id_usuario = $2 FOR UPDATE;
      `;
      
      const checkRes = await client.query(checkQuery, [data.id_registro_asistencia, data.id_usuario]);
      const asistencia = checkRes.rows[0];

      if (!asistencia) {
        throw new Error('El registro de asistencia especificado no existe.');
      }
      if (asistencia.estado !== 'falta_injustificada') {
        throw new Error('Esta falta ya no se encuentra en estado injustificada.');
      }
      if (asistencia.ya_justificada > 0) {
        throw new Error('Ya existe una solicitud activa o en proceso para esta falta.');
      }
      if (!asistencia.dentro_de_plazo) {
        throw new Error('El plazo de 24 horas para registrar esta solicitud ha expirado.');
      }

      const archivoFut = await insertarArchivoPdf(client, {
        ...data.fut,
        tipo: 'justificaciones',
        subidoPor: data.id_usuario
      });
      const archivoSustento = data.sustento
        ? await insertarArchivoPdf(client, {
          ...data.sustento,
          tipo: 'justificaciones',
          subidoPor: data.id_usuario
        })
        : null;

      const insertQuery = `
        INSERT INTO justificaciones (
          id_registro_asistencia,
          tipo,
          motivo,
          id_archivo_fut,
          id_archivo_sustento,
          ruta_fut,
          ruta_sustento,
          fecha_subida,
          plazo_cumplido,
          estado
        ) VALUES ($1, $2, $3, $4, $5, NULL, NULL, NOW(), true, 'pendiente')
        RETURNING id, plazo_cumplido, id_archivo_fut, id_archivo_sustento;
      `;

      const resInsert = await client.query(insertQuery, [
        data.id_registro_asistencia,
        data.tipo,
        data.motivo,
        archivoFut.id,
        archivoSustento?.id || null
      ]);

      const justificacionCreada = resInsert.rows[0];

      await this.#crearNotificacion(client, {
        id_usuario: data.id_usuario,
        titulo: 'Justificación enviada',
        mensaje: 'Su solicitud ha sido registrada correctamente y pasará a revisión médica/social.',
        tipo: 'info'
      });

      await client.query('COMMIT');
      return { 
        id: justificacionCreada.id, 
        plazo_cumplido: justificacionCreada.plazo_cumplido,
        id_archivo_fut: justificacionCreada.id_archivo_fut,
        id_archivo_sustento: justificacionCreada.id_archivo_sustento,
        success: true 
      };

    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * 7. Aprobar Justificación (Uso Administrativo / Asistenta Social)
   */
  static async aprobarJustificacion(idJustificacion, idPersonalAdmin, observaciones = '') {
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const queryInfo = `
        SELECT 
          j.id,
          j.id_registro_asistencia,
          r.id_becario,
          r.servicio,
          b.id_usuario
        FROM justificaciones j
        INNER JOIN registros_asistencia r ON r.id = j.id_registro_asistencia
        INNER JOIN becarios b ON b.id = r.id_becario
        WHERE j.id = $1 AND j.estado = 'pendiente' FOR UPDATE;
      `;
      const resInfo = await client.query(queryInfo, [idJustificacion]);
      const data = resInfo.rows[0];

      if (!data) {
        throw new Error('La justificación no existe o ya fue evaluada.');
      }

      // Actualizar estado de la justificación
      await client.query(`
        UPDATE justificaciones 
        SET estado = 'aprobada', fecha_revision = NOW(), revisado_por = $1, observaciones_revision = $2
        WHERE id = $3;
      `, [idPersonalAdmin, observaciones, idJustificacion]);

      // Cambiar el estado de la asistencia a 'falta_justificada'
      await client.query(`
        UPDATE registros_asistencia 
        SET estado = 'falta_justificada'
        WHERE id = $1;
      `, [data.id_registro_asistencia]);

      // Recalcular el contador de faltas (rompe la racha de faltas injustificadas)
      await this.#recalcularContadorFaltas(client, data.id_becario, data.servicio);

      // Notificar al estudiante
      await this.#crearNotificacion(client, {
        id_usuario: data.id_usuario,
        titulo: 'Justificación Aprobada',
        mensaje: 'Tu solicitud de justificación ha sido aceptada por el personal universitario.',
        tipo: 'exito'
      });

      await client.query('COMMIT');
      return { success: true };

    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * 8. Rechazar Justificación (Uso Administrativo / Asistenta Social)
   * Solo actualiza el trámite a 'rechazada'. La evaluación de sanciones por acumulación 
   * de faltas pertenece al módulo de Registro de Asistencia.
   */
  static async rechazarJustificacion(idJustificacion, idPersonalAdmin, observaciones) {
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const queryInfo = `
        SELECT 
          j.id, 
          b.id_usuario 
        FROM justificaciones j
        INNER JOIN registros_asistencia r ON r.id = j.id_registro_asistencia
        INNER JOIN becarios b ON b.id = r.id_becario
        WHERE j.id = $1 AND j.estado = 'pendiente' FOR UPDATE;
      `;
      const resInfo = await client.query(queryInfo, [idJustificacion]);
      const data = resInfo.rows[0];

      if (!data) {
        throw new Error('La justificación no existe o ya fue evaluada.');
      }

      await client.query(`
        UPDATE justificaciones 
        SET estado = 'rechazada', fecha_revision = NOW(), revisado_por = $1, observaciones_revision = $2
        WHERE id = $3;
      `, [idPersonalAdmin, observaciones, idJustificacion]);

      await this.#crearNotificacion(client, {
        id_usuario: data.id_usuario,
        titulo: 'Justificación Rechazada',
        mensaje: `Tu solicitud fue rechazada. Motivo: ${observaciones}`,
        tipo: 'error'
      });

      await client.query('COMMIT');
      return { success: true };

    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

module.exports = JustificacionesRepository;
