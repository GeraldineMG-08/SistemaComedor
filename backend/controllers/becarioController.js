// controllers/becarioController.js
const BecarioModel = require('../models/becarioModel');

class BecarioController {
    /**
     * GET /api/becario/menu/hoy
     * Obtiene el menú del día actual
     */
    static async getMenuHoy(req, res) {
        try {
            const menu = await BecarioModel.obtenerMenuHoy();
            if (!menu) {
                return res.status(404).json({
                    success: false,
                    message: 'No hay menú publicado para el día de hoy'
                });
            }
            return res.json({ success: true, data: menu });
        } catch (error) {
            console.error('Error en getMenuHoy:', error);
            return res.status(500).json({ success: false, message: 'Error interno del servidor' });
        }
    }

    /**
     * GET /api/becario/menu/fecha/:fecha
     * Obtiene el menú de una fecha específica (YYYY-MM-DD)
     */
    static async getMenuPorFecha(req, res) {
        try {
            const { fecha } = req.params;
            const menu = await BecarioModel.obtenerMenuPorFecha(fecha);
            
            if (!menu) {
                return res.status(404).json({
                    success: false,
                    message: `No hay menú publicado para la fecha ${fecha}`
                });
            }
            return res.json({ success: true, data: menu });
        } catch (error) {
            console.error('Error en getMenuPorFecha:', error);
            return res.status(500).json({ success: false, message: 'Error interno del servidor' });
        }
    }

    /**
     * GET /api/becario/menu/existe/:fecha
     * Verifica si existe menú publicado en una fecha
     */
    static async checkExisteMenu(req, res) {
        try {
            const { fecha } = req.params;
            const existe = await BecarioModel.existeMenu(fecha);
            return res.json({ success: true, fecha, existe });
        } catch (error) {
            console.error('Error en checkExisteMenu:', error);
            return res.status(500).json({ success: false, message: 'Error interno del servidor' });
        }
    }

    /**
     * GET /api/becario/menu/semanal?fechaInicio=YYYY-MM-DD
     * Obtiene los menús de un rango de 7 días
     */
    static async getMenuSemanal(req, res) {
        try {
            const { fechaInicio } = req.query;
            if (!fechaInicio) {
                return res.status(400).json({
                    success: false,
                    message: 'El parámetro query "fechaInicio" (YYYY-MM-DD) es obligatorio'
                });
            }

            const menuSemanal = await BecarioModel.obtenerMenuSemanal(fechaInicio);
            return res.json({ success: true, data: menuSemanal });
        } catch (error) {
            console.error('Error en getMenuSemanal:', error);
            return res.status(500).json({ success: false, message: 'Error interno del servidor' });
        }
    }

    /**
     * GET /api/becario/menu/mes?year=2026&mes=7
     * Obtiene la lista ligera del mes con total de calorías y servicios activos
     */
    static async getMenusMes(req, res) {
        try {
            const { year, mes } = req.query;
            if (!year || !mes) {
                return res.status(400).json({
                    success: false,
                    message: 'Los parámetros "year" y "mes" son obligatorios'
                });
            }

            const menusMes = await BecarioModel.obtenerMenusMes(Number(year), Number(mes));
            return res.json({ success: true, data: menusMes });
        } catch (error) {
            console.error('Error en getMenusMes:', error);
            return res.status(500).json({ success: false, message: 'Error interno del servidor' });
        }
    }

    /**
     * GET /api/becario/menu/calendario?year=2026&mes=7
     * Mapeo clave-valor para renderizar componentes de calendario en el frontend
     */
    static async getCalendarioMes(req, res) {
        try {
            const { year, mes } = req.query;
            if (!year || !mes) {
                return res.status(400).json({
                    success: false,
                    message: 'Los parámetros "year" y "mes" son obligatorios'
                });
            }

            const calendario = await BecarioModel.obtenerCalendarioMes(Number(year), Number(mes));
            return res.json({ success: true, data: calendario });
        } catch (error) {
            console.error('Error en getCalendarioMes:', error);
            return res.status(500).json({ success: false, message: 'Error interno del servidor' });
        }
    }

    /**
     * GET /api/becario/menu/fechas-publicadas
     * Lista completa de fechas que tienen menú publicado
     */
    static async getFechasConMenu(req, res) {
        try {
            const fechas = await BecarioModel.obtenerFechasConMenu();
            return res.json({ success: true, data: fechas });
        } catch (error) {
            console.error('Error en getFechasConMenu:', error);
            return res.status(500).json({ success: false, message: 'Error interno del servidor' });
        }
    }

    /**
     * GET /api/becario/menu/navegacion/:fecha
     * Obtiene las fechas del menú anterior y siguiente con respecto a la fecha ingresada
     */
    static async getNavegacionMenu(req, res) {
        try {
            const { fecha } = req.params;
            const [siguiente, anterior] = await Promise.all([
                BecarioModel.obtenerSiguienteMenu(fecha),
                BecarioModel.obtenerAnteriorMenu(fecha)
            ]);

            return res.json({
                success: true,
                actual: fecha,
                anterior,
                siguiente
            });
        } catch (error) {
            console.error('Error en getNavegacionMenu:', error);
            return res.status(500).json({ success: false, message: 'Error interno del servidor' });
        }
    }

    /**
     * GET /api/becario/estructura-servicios
     * Plantilla base de componentes por servicio
     */
    static async getEstructuraServicios(req, res) {
        try {
            const estructura = await BecarioModel.obtenerEstructuraServicios();
            return res.json({ success: true, data: estructura });
        } catch (error) {
            console.error('Error en getEstructuraServicios:', error);
            return res.status(500).json({ success: false, message: 'Error interno del servidor' });
        }
    }

    /**
     * GET /api/becario/dashboard
     * Obtiene los datos resumidos del panel de control del becario
     */
    static async getDashboard(req, res) {
        try {
            const idUsuario = req.usuario.id;
            const dashboard = await BecarioModel.obtenerDashboardBecario(idUsuario);
            
            if (!dashboard) {
                return res.status(404).json({
                    success: false,
                    message: 'No se encontró información del becario.'
                });
            }
            return res.json(dashboard);
        } catch (error) {
            console.error('Error en getDashboard:', error);
            return res.status(500).json({ success: false, message: 'Error interno del servidor' });
        }
    }
}

module.exports = BecarioController;