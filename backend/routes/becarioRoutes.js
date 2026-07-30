const express = require('express');

const router = express.Router();

const BecarioController = require('../controllers/becarioController');
const { verificarToken } = require('../middlewares/authMiddleware');

// --- DASHBOARD ---
router.get('/dashboard', verificarToken, BecarioController.getDashboard);

// --- MENÚS DÍA A DÍA Y NAVEGACIÓN ---
router.get('/menu/hoy', BecarioController.getMenuHoy);
router.get('/menu/fecha/:fecha', BecarioController.getMenuPorFecha);
router.get('/menu/existe/:fecha', BecarioController.checkExisteMenu);
router.get('/menu/navegacion/:fecha', BecarioController.getNavegacionMenu);

// --- VISTAS AGRUPADAS (SEMANA, MES, CALENDARIO) ---
router.get('/menu/semanal', BecarioController.getMenuSemanal);
router.get('/menu/mes', BecarioController.getMenusMes);
router.get('/menu/calendario', BecarioController.getCalendarioMes);
router.get('/menu/fechas-publicadas', BecarioController.getFechasConMenu);

// --- CONFIGURACIÓN Y ESTRUCTURA ---
router.get('/estructura-servicios', BecarioController.getEstructuraServicios);

module.exports = router;
