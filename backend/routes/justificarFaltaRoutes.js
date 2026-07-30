const express = require('express');
const router = express.Router();
const JustificacionController = require('../controllers/justificarFaltaController');
const { uploadJustificacionFiles } = require('../middlewares/upload');

// Importa tus middlewares de autenticación y roles de tu proyecto
const { verificarToken, esAdministrativo } = require('../middlewares/authMiddleware'); 

// --- RUTAS DEL ESTUDIANTE BECARIO ---
router.get('/dashboard', verificarToken, JustificacionController.getDashboard);
router.get('/historial', verificarToken, JustificacionController.getHistorial);
router.get('/faltas-pendientes', verificarToken, JustificacionController.getFaltasPendientes);
router.get('/detalle/:id', verificarToken, JustificacionController.getDetalle);
router.post('/registrar', verificarToken, uploadJustificacionFiles, JustificacionController.registrar);

// --- RUTAS ADMINISTRATIVAS (Asistenta Social / Admin Comedor) ---
router.put('/aprobar/:id', verificarToken, esAdministrativo, JustificacionController.aprobar);
router.put('/rechazar/:id', verificarToken, esAdministrativo, JustificacionController.rechazar);

module.exports = router;
