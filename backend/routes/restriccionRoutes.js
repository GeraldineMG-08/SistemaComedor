const express = require('express');
const router = express.Router();
const { verificarToken } = require('../middlewares/authMiddleware');
const { uploadRestriccionFile } = require('../middlewares/upload');
const {
    listarRestricciones,
    buscarEstudiante,
    guardarRestriccion,
    eliminarRestriccion,
    getTipos
} = require('../controllers/restriccionController');

router.get('/listar', verificarToken, listarRestricciones);
router.get('/buscar-estudiante', verificarToken, buscarEstudiante);
router.post('/guardar', verificarToken, uploadRestriccionFile, guardarRestriccion);
router.post('/eliminar', verificarToken, eliminarRestriccion);
router.get('/tipos', verificarToken, getTipos);

module.exports = router;
