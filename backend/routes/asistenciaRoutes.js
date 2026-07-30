const express = require('express');
const router = express.Router();
const AsistenciaController = require('../controllers/asistenciaController');
const { verificarToken } = require('../middlewares/authMiddleware');

router.use(verificarToken);

router.get('/historial', AsistenciaController.obtenerHistorial);

module.exports = router;
