const pool = require('../config/db');

class AsistenciaRepository {
  /**
   * Obtiene el historial filtrado y los contadores por servicio
   */
  static async obtenerHistorialBecario(idUsuario, { fecha_inicio, fecha_fin, servicio, estado }) {
    // 1. Obtener ID del becario
    const queryBecario = `SELECT id FROM becarios WHERE id_usuario = $1 LIMIT 1;`;
    const resBecario = await pool.query(queryBecario, [idUsuario]);
    if (resBecario.rows.length === 0) throw new Error('Becario no encontrado');
    const idBecario = resBecario.rows[0].id;

    // 2. Consulta de registros filtrados para la tabla
    let queryTabla = `
      SELECT 
        id, 
        id_becario, 
        fecha::text, 
        hora_registro::text, 
        servicio, 
        estado 
      FROM registros_asistencia 
      WHERE id_becario = $1
    `;
    const params = [idBecario];

    if (fecha_inicio && fecha_fin) {
      params.push(fecha_inicio, fecha_fin);
      queryTabla += ` AND fecha BETWEEN $2 AND $3`;
    }
    if (servicio) {
      params.push(servicio);
      queryTabla += ` AND servicio = $${params.length}`;
    }
    if (estado) {
      params.push(estado);
      queryTabla += ` AND estado = $${params.length}`;
    }

    queryTabla += ` ORDER BY fecha DESC, hora_registro DESC;`;

    // 3. Consulta de Contadores por Servicio para evaluar Riesgo Académico (Mes Actual)
    const queryContadores = `
      SELECT 
        servicio, 
        faltas_consecutivas, 
        faltas_alternadas_mes
      FROM contador_faltas
      WHERE id_becario = $1 
        AND mes = EXTRACT(MONTH FROM CURRENT_DATE)::INT
        AND anio = EXTRACT(YEAR FROM CURRENT_DATE)::INT;
    `;

    const [resTabla, resContadores] = await Promise.all([
      pool.query(queryTabla, params),
      pool.query(queryContadores, [idBecario])
    ]);

    return {
      registros: resTabla.rows,
      contadoresServicio: resContadores.rows
    };
  }
}

module.exports = AsistenciaRepository;