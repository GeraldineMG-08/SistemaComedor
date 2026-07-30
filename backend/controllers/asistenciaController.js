const AsistenciaModel = require('../models/asistenciaModel');

class AsistenciaController {
  
  // GET /api/asistencia/historial
  static async obtenerHistorial(req, res) {
    try {
      const idUsuario = req.usuario.id;
      const { fecha_inicio, fecha_fin, servicio, estado } = req.query;

      const resultado = await AsistenciaModel.obtenerHistorialBecario(idUsuario, {
        fecha_inicio,
        fecha_fin,
        servicio,
        estado
      });

      return res.status(200).json(resultado);
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
}

module.exports = AsistenciaController;