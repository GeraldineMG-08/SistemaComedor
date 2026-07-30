const JustificacionesRepository = require('../models/justificarFaltaModel');
const { validarFirmaPdf } = require('../middlewares/upload');

class JustificacionController {

  /**
   * Obtiene métricas y resumen de faltas para el Dashboard
   */
  static async getDashboard(req, res) {
    try {
      const idUsuario = req.usuario.id;
      const becario = await JustificacionesRepository.obtenerBecarioPorUsuario(idUsuario);

      if (!becario) {
        return res.status(404).json({ success: false, message: 'No se encontró información de becario asignado.' });
      }

      const dashboard = await JustificacionesRepository.obtenerDashboard(becario.id);
      return res.status(200).json({ success: true, data: dashboard });
    } catch (error) {
      console.error('Error en getDashboard:', error);
      return res.status(500).json({ success: false, message: 'Error al obtener el dashboard.' });
    }
  }

  /**
   * Lista el historial de solicitudes enviadas por el alumno
   */
  static async getHistorial(req, res) {
    try {
      const idUsuario = req.usuario.id;
      const { estado } = req.query;
      const becario = await JustificacionesRepository.obtenerBecarioPorUsuario(idUsuario);

      if (!becario) {
        return res.status(404).json({ success: false, message: 'Estudiante no registrado como becario.' });
      }

      const historial = await JustificacionesRepository.listarHistorial(becario.id, estado);
      return res.status(200).json({ success: true, data: historial });
    } catch (error) {
      console.error('Error en getHistorial:', error);
      return res.status(500).json({ success: false, message: 'Error al listar el historial.' });
    }
  }

  /**
   * Obtiene faltas injustificadas habilitadas (< 24h)
   */
  static async getFaltasPendientes(req, res) {
    try {
      const idUsuario = req.usuario.id;
      const becario = await JustificacionesRepository.obtenerBecarioPorUsuario(idUsuario);

      if (!becario) {
        return res.status(404).json({ success: false, message: 'Estudiante no registrado como becario.' });
      }

      const faltas = await JustificacionesRepository.listarFaltasPendientes(becario.id);
      return res.status(200).json({ success: true, data: faltas });
    } catch (error) {
      console.error('Error en getFaltasPendientes:', error);
      return res.status(500).json({ success: false, message: 'Error al consultar faltas pendientes.' });
    }
  }

  /**
   * Detalle completo de una justificación
   */
  static async getDetalle(req, res) {
    try {
      const idUsuario = req.usuario.id;
      const { id } = req.params;
      const becario = await JustificacionesRepository.obtenerBecarioPorUsuario(idUsuario);

      if (!becario) {
        return res.status(404).json({ success: false, message: 'Becario no encontrado.' });
      }

      const detalle = await JustificacionesRepository.obtenerDetalle(id, becario.id);
      if (!detalle) {
        return res.status(404).json({ success: false, message: 'La justificación no existe o no te pertenece.' });
      }

      return res.status(200).json({ success: true, data: detalle });
    } catch (error) {
      console.error('Error en getDetalle:', error);
      return res.status(500).json({ success: false, message: 'Error al obtener el detalle.' });
    }
  }

  /**
   * Registrar nueva solicitud de justificación
   */
  static async registrar(req, res) {
    try {
      const idUsuario = req.usuario.id;
      const { id_registro_asistencia, tipo, motivo } = req.body;

      if (!id_registro_asistencia || !tipo || !motivo) {
        return res.status(400).json({ success: false, message: 'Faltan parámetros obligatorios.' });
      }

      if (!req.files || !req.files.fut || req.files.fut.length === 0) {
        return res.status(400).json({ success: false, message: 'El archivo FUT es obligatorio.' });
      }

      const fut = req.files.fut[0];
      const sustento = req.files.sustento?.[0] || null;

      if (!validarFirmaPdf(fut.buffer) || (sustento && !validarFirmaPdf(sustento.buffer))) {
        return res.status(415).json({ success: false, message: 'El contenido enviado no corresponde a un PDF válido.' });
      }

      const resultado = await JustificacionesRepository.registrarJustificacion({
        id_usuario: idUsuario,
        id_registro_asistencia,
        tipo,
        motivo,
        fut: {
          originalname: fut.originalname,
          mimetype: fut.mimetype,
          size: fut.size,
          buffer: fut.buffer
        },
        sustento: sustento ? {
          originalname: sustento.originalname,
          mimetype: sustento.mimetype,
          size: sustento.size,
          buffer: sustento.buffer
        } : null
      });

      return res.status(201).json({
        success: true,
        message: 'Solicitud registrada correctamente.',
        data: resultado
      });

    } catch (error) {
      console.error('Error en registrar:', error);
      const status = error.code && /^2[0-9A-Z]{4}$/.test(error.code) ? 500 : 400;
      return res.status(status).json({ success: false, message: status === 500 ? 'Error al procesar la solicitud.' : (error.message || 'Error al procesar la solicitud.') });
    }
  }

  /**
   * Aprobar justificación (Asistenta Social / Admin)
   */
  static async aprobar(req, res) {
    try {
      const idPersonalAdmin = req.usuario.id;
      const { id } = req.params;
      const { observaciones } = req.body;

      const resultado = await JustificacionesRepository.aprobarJustificacion(id, idPersonalAdmin, observaciones);
      return res.status(200).json({ success: true, message: 'Solicitud aprobada.', data: resultado });

    } catch (error) {
      console.error('Error en aprobar:', error);
      return res.status(400).json({ success: false, message: error.message || 'Error al aprobar solicitud.' });
    }
  }

  /**
   * Rechazar justificación (Asistenta Social / Admin)
   */
  static async rechazar(req, res) {
    try {
      const idPersonalAdmin = req.usuario.id;
      const { id } = req.params;
      const { observaciones } = req.body;

      if (!observaciones || observaciones.trim() === '') {
        return res.status(400).json({ success: false, message: 'Debe ingresar una observación obligatoria para el rechazo.' });
      }

      const resultado = await JustificacionesRepository.rechazarJustificacion(id, idPersonalAdmin, observaciones);
      return res.status(200).json({ success: true, message: 'Solicitud rechazada.', data: resultado });

    } catch (error) {
      console.error('Error en rechazar:', error);
      return res.status(400).json({ success: false, message: error.message || 'Error al rechazar solicitud.' });
    }
  }
}

module.exports = JustificacionController;
