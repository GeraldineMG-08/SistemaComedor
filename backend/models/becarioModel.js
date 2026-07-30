// models/becarioModel.js
const pool = require('../config/db');

class BecarioModel {
    // Caché en memoria para la estructura base de servicios
    static cacheEstructura = null;
    static cacheEstructuraTTL = null;

    /**
     * Helper privado para agrupar ítems por ID de servicio y sumar calorías por comida
     */
    static #agruparServicios(filas) {
        const estructura = {
            desayuno: { id_servicio: 1, kcal: 0, items: [] },
            almuerzo: { id_servicio: 2, kcal: 0, items: [] },
            cena:     { id_servicio: 3, kcal: 0, items: [] }
        };

        filas.forEach(row => {
            const plato = {
                id_componente: row.id_tipo_componente,
                tipo: row.tipo_componente,
                plato: row.nombre_plato,
                kcal: Number(row.calorias_kcal || 0)
            };

            switch (row.id_tipo_servicio) {
                case 1:
                    estructura.desayuno.items.push(plato);
                    estructura.desayuno.kcal += plato.kcal;
                    break;
                case 2:
                    estructura.almuerzo.items.push(plato);
                    estructura.almuerzo.kcal += plato.kcal;
                    break;
                case 3:
                    estructura.cena.items.push(plato);
                    estructura.cena.kcal += plato.kcal;
                    break;
            }
        });

        return estructura;
    }

    /**
     * Obtiene el menú detallado de una fecha específica
     */
    static async obtenerMenuPorFecha(fecha) {
        const menuQuery = `
            SELECT id, fecha, estado, total_kcal 
            FROM menus 
            WHERE fecha = $1 AND estado = 'publicado'
            LIMIT 1;
        `;
        const menuResult = await pool.query(menuQuery, [fecha]);

        if (menuResult.rows.length === 0) return null;

        const menu = menuResult.rows[0];

        const detallesQuery = `
            SELECT 
                dm.id_tipo_servicio,
                dm.id_tipo_componente,
                tc.nombre AS tipo_componente,
                dm.nombre_plato,
                dm.calorias_kcal
            FROM detalles_menu dm
            INNER JOIN tipos_componentes tc ON dm.id_tipo_componente = tc.id
            WHERE dm.id_menu = $1
            ORDER BY dm.id_tipo_servicio ASC, tc.id ASC;
        `;
        const detallesResult = await pool.query(detallesQuery, [menu.id]);

        const serviciosAgrupados = this.#agruparServicios(detallesResult.rows);
        
        // Indicador booleano por servicio para simplificar renderizado en Angular
        const serviciosActivos = {
            desayuno: serviciosAgrupados.desayuno.items.length > 0,
            almuerzo: serviciosAgrupados.almuerzo.items.length > 0,
            cena:     serviciosAgrupados.cena.items.length > 0
        };

        const totalKcal = menu.total_kcal || (
            serviciosAgrupados.desayuno.kcal + 
            serviciosAgrupados.almuerzo.kcal + 
            serviciosAgrupados.cena.kcal
        );

        const serviciosDisponibles = Object.values(serviciosActivos).filter(Boolean).length;

        return {
            id: menu.id,
            fecha: menu.fecha,
            estado: menu.estado,
            serviciosActivos,
            nutricion: {
                total_kcal: totalKcal,
                cantidadPlatos: detallesResult.rows.length,
                serviciosDisponibles
            },
            ...serviciosAgrupados
        };
    }

    /**
     * Obtiene el menú del día actual
     */
    static async obtenerMenuHoy() {
        const hoy = new Date().toISOString().split('T')[0];
        return await this.obtenerMenuPorFecha(hoy);
    }

    /**
     * Verifica la disponibilidad de menú en la fecha indicada
     */
    static async existeMenu(fecha) {
        const query = `SELECT EXISTS(SELECT 1 FROM menus WHERE fecha = $1 AND estado = 'publicado') AS existe;`;
        const result = await pool.query(query, [fecha]);
        return result.rows[0].existe;
    }

        /**
         * Obtiene los menús semanales formateados para la vista del becario
         */
    static async obtenerMenuSemanal(fechaInicio) {
        const query = `
            SELECT 
                m.id AS id_menu,
                m.fecha,
                m.estado,
                m.total_kcal,
                dm.id_tipo_servicio,
                dm.id_tipo_componente,
                tc.nombre AS tipo_componente,
                dm.nombre_plato,
                dm.calorias_kcal
            FROM menus m
            LEFT JOIN detalles_menu dm ON m.id = dm.id_menu
            LEFT JOIN tipos_componentes tc ON dm.id_tipo_componente = tc.id
            WHERE m.fecha BETWEEN $1::date AND ($1::date + INTERVAL '6 days')
            AND m.estado = 'publicado'
            ORDER BY m.fecha ASC, dm.id_tipo_servicio ASC;
        `;
        const result = await pool.query(query, [fechaInicio]);

        const mapFechas = new Map();

        result.rows.forEach(row => {
            const fechaKey = row.fecha.toISOString().split('T')[0];
            if (!mapFechas.has(fechaKey)) {
                mapFechas.set(fechaKey, {
                    id: row.id_menu,
                    fecha: fechaKey,
                    estado: row.estado,
                    total_kcal: row.total_kcal,
                    filasDetalle: []
                });
            }
            if (row.id_tipo_servicio) {
                mapFechas.get(fechaKey).filasDetalle.push(row);
            }
        });

        return Array.from(mapFechas.values()).map(m => {
            const agrupados = this.#agruparServicios(m.filasDetalle);
            const serviciosActivos = {
                desayuno: agrupados.desayuno.items.length > 0,
                almuerzo: agrupados.almuerzo.items.length > 0,
                cena:     agrupados.cena.items.length > 0
            };

            const totalKcal = m.total_kcal || (
                agrupados.desayuno.kcal + agrupados.almuerzo.kcal + agrupados.cena.kcal
            );

            const serviciosDisponibles = Object.values(serviciosActivos).filter(Boolean).length;

            return {
                id: m.id,
                fecha: m.fecha,
                estado: m.estado,
                serviciosActivos,
                nutricion: {
                    total_kcal: totalKcal,
                    cantidadPlatos: m.filasDetalle.length,
                    serviciosDisponibles
                },
                ...agrupados
            };
        });
    }

    /**
     * Obtiene resumen mensual ligero incluyendo la cantidad de servicios por día
     */
    static async obtenerMenusMes(year, mes) {
        const query = `
            SELECT 
                m.id,
                m.fecha,
                m.estado,
                m.total_kcal,
                COUNT(DISTINCT dm.id_tipo_servicio)::int AS servicios
            FROM menus m
            LEFT JOIN detalles_menu dm ON m.id = dm.id_menu
            WHERE EXTRACT(YEAR FROM m.fecha) = $1 
              AND EXTRACT(MONTH FROM m.fecha) = $2
            GROUP BY m.id, m.fecha, m.estado, m.total_kcal
            ORDER BY m.fecha ASC;
        `;
        const result = await pool.query(query, [year, mes]);

        return result.rows.map(row => ({
            id: row.id,
            fecha: row.fecha.toISOString().split('T')[0],
            estado: row.estado,
            total_kcal: row.total_kcal,
            servicios: row.servicios
        }));
    }

    /**
     * Mapeo en formato clave-valor optimizado para la vista de calendario
     */
    static async obtenerCalendarioMes(year, mes) {
        const menus = await this.obtenerMenusMes(year, mes);
        const calendario = {};
        menus.forEach(m => {
            calendario[m.fecha] = {
                estado: m.estado,
                servicios: m.servicios
            };
        });
        return calendario;
    }

    /**
     * Retorna únicamente la lista de cadenas de fechas con menú publicado
     */
    static async obtenerFechasConMenu() {
        const query = `SELECT fecha FROM menus WHERE estado = 'publicado' ORDER BY fecha ASC;`;
        const result = await pool.query(query);
        return result.rows.map(r => r.fecha.toISOString().split('T')[0]);
    }

    /**
     * Navegación: Obtiene la fecha posterior con menú publicado
     */
    static async obtenerSiguienteMenu(fechaActual) {
        const query = `
            SELECT fecha FROM menus 
            WHERE fecha > $1 AND estado = 'publicado' 
            ORDER BY fecha ASC LIMIT 1;
        `;
        const result = await pool.query(query, [fechaActual]);
        return result.rows.length > 0 ? result.rows[0].fecha.toISOString().split('T')[0] : null;
    }

    /**
     * Navegación: Obtiene la fecha anterior con menú publicado
     */
    static async obtenerAnteriorMenu(fechaActual) {
        const query = `
            SELECT fecha FROM menus 
            WHERE fecha < $1 AND estado = 'publicado' 
            ORDER BY fecha DESC LIMIT 1;
        `;
        const result = await pool.query(query, [fechaActual]);
        return result.rows.length > 0 ? result.rows[0].fecha.toISOString().split('T')[0] : null;
    }

    /**
     * Obtiene información completa del dashboard del becario
     * Incluye: datos personales, estadísticas del mes, riesgo, menú hoy y actividad reciente
     */
    static async obtenerDashboardBecario(idUsuario) {
        // 1. Obtener datos del becario con nombres del estudiante
        const queryBecario = `
            SELECT 
                b.id AS id_becario,
                b.codigo_becario,
                b.id_usuario,
                b.estado AS estado_becario,
                pe.nombres,
                pe.apellido_paterno,
                pe.apellido_materno
            FROM becarios b
            INNER JOIN padron_estudiantes pe ON b.id_estudiante = pe.id
            WHERE b.id_usuario = $1
            LIMIT 1;
        `;
        const resBecario = await pool.query(queryBecario, [idUsuario]);
        if (resBecario.rows.length === 0) return null;
        const becario = resBecario.rows[0];

        // 2. Estadísticas del mes actual
        const queryStatsMes = `
            SELECT 
                COUNT(*)::INT AS total_servicios,
                COUNT(*) FILTER (WHERE estado = 'presente')::INT AS presentes,
                COUNT(*) FILTER (WHERE estado = 'falta_injustificada')::INT AS faltas,
                COUNT(*) FILTER (WHERE estado = 'falta_justificada')::INT AS justificadas
            FROM registros_asistencia
            WHERE id_becario = $1
                AND EXTRACT(MONTH FROM fecha) = EXTRACT(MONTH FROM CURRENT_DATE)
                AND EXTRACT(YEAR FROM fecha) = EXTRACT(YEAR FROM CURRENT_DATE);
        `;
        const resStats = await pool.query(queryStatsMes, [becario.id_becario]);
        const stats = resStats.rows[0] || { total_servicios: 0, presentes: 0, faltas: 0, justificadas: 0 };
        const tasaAsistencia = stats.total_servicios > 0 
            ? Math.round((stats.presentes / stats.total_servicios) * 100) 
            : 100;

        // 3. Contador de faltas por servicio (riesgo académico)
        const queryContadores = `
            SELECT servicio, faltas_consecutivas, faltas_alternadas_mes
            FROM contador_faltas
            WHERE id_becario = $1
                AND mes = EXTRACT(MONTH FROM CURRENT_DATE)::INT
                AND anio = EXTRACT(YEAR FROM CURRENT_DATE)::INT;
        `;
        const resContadores = await pool.query(queryContadores, [becario.id_becario]);

        let riesgoCritico = false;
        let riesgoMensaje = '';
        let maxConsecutivas = 0;
        let maxAlternadas = 0;

        for (const c of resContadores.rows) {
            if (c.faltas_consecutivas > maxConsecutivas) maxConsecutivas = c.faltas_consecutivas;
            if (c.faltas_alternadas_mes > maxAlternadas) maxAlternadas = c.faltas_alternadas_mes;

            if (c.faltas_consecutivas >= 3 || c.faltas_alternadas_mes >= 5) {
                riesgoCritico = true;
                riesgoMensaje = `Has acumulado ${c.faltas_consecutivas} faltas consecutivas y ${c.faltas_alternadas_mes} alternadas en el servicio de ${c.servicio}. Puedes perder el beneficio.`;
                break;
            }
        }

        if (!riesgoCritico && maxConsecutivas === 2) {
            riesgoMensaje = 'Tienes 2 faltas consecutivas acumuladas en un servicio. Una más y entrarás en riesgo de sanción.';
        }
        if (!riesgoCritico && !riesgoMensaje) {
            riesgoMensaje = 'Estás al día en tu asistencia. ¡Sigue así!';
        }

        // 4. Próximo servicio (basado en la hora actual)
        const horaActual = new Date();
        const hora = horaActual.getHours();
        let proximoServicio = { nombre: 'Cena', hora: '18:00 - 19:30', icono: 'fa-moon' };
        if (hora < 8) proximoServicio = { nombre: 'Desayuno', hora: '07:00 - 08:30', icono: 'fa-mug-hot' };
        else if (hora < 13) proximoServicio = { nombre: 'Almuerzo', hora: '12:00 - 13:30', icono: 'fa-utensils' };
        else if (hora < 18) proximoServicio = { nombre: 'Cena', hora: '18:00 - 19:30', icono: 'fa-moon' };

        // 5. Menú de hoy (reutilizando método existente)
        const menuHoy = await this.obtenerMenuHoy();
        
        // 6. Actividad reciente (últimos 10 registros)
        const queryActividad = `
            SELECT 
                id,
                fecha::text,
                servicio,
                hora_registro::text,
                estado
            FROM registros_asistencia
            WHERE id_becario = $1
            ORDER BY fecha DESC, hora_registro DESC
            LIMIT 10;
        `;
        const resActividad = await pool.query(queryActividad, [becario.id_becario]);

        // Construir respuesta según la interfaz DashboardData del frontend
        return {
            becario: {
                nombres: becario.nombres || '',
                apellido_paterno: becario.apellido_paterno || '',
                codigo_becario: becario.codigo_becario || ''
            },
            statsMes: {
                presentes: stats.presentes,
                faltas: stats.faltas,
                totalServicios: stats.total_servicios,
                tasaAsistencia
            },
            proximoServicio,
            riesgo: {
                critico: riesgoCritico,
                mensaje: riesgoMensaje,
                consecutivas: maxConsecutivas,
                alternadas: maxAlternadas
            },
            menuHoy: menuHoy ? {
                existe: true,
                fecha: menuHoy.fecha,
                desayuno: (menuHoy.desayuno?.items || []).map(i => ({ nombre: i.plato, es_fondo: i.tipo === 'Fondo' })),
                almuerzo: (menuHoy.almuerzo?.items || []).map(i => ({ nombre: i.plato, es_fondo: i.tipo === 'Fondo' })),
                cena: (menuHoy.cena?.items || []).map(i => ({ nombre: i.plato, es_fondo: i.tipo === 'Fondo' }))
            } : {
                existe: false,
                fecha: new Date().toISOString().split('T')[0],
                desayuno: [],
                almuerzo: [],
                cena: []
            },
            actividadReciente: resActividad.rows
        };
    }

    /**
     * Obtiene la plantilla base de componentes incluyendo sus IDs
     */
    static async obtenerEstructuraServicios() {
        const ahora = Date.now();
        if (this.cacheEstructura && this.cacheEstructuraTTL && ahora < this.cacheEstructuraTTL) {
            return this.cacheEstructura;
        }

        const query = `
            SELECT 
                es.id_tipo_servicio,
                tc.id AS id_tipo_componente,
                ts.nombre AS servicio,
                tc.nombre AS componente,
                es.es_obligatorio
            FROM estructura_servicios es
            INNER JOIN tipos_servicios ts ON es.id_tipo_servicio = ts.id
            INNER JOIN tipos_componentes tc ON es.id_tipo_componente = tc.id
            ORDER BY es.id_tipo_servicio ASC, tc.id ASC;
        `;
        const result = await pool.query(query);

        const estructura = { desayuno: [], almuerzo: [], cena: [] };
        result.rows.forEach(row => {
            const item = { 
                id: row.id_tipo_componente,
                componente: row.componente, 
                obligatorio: row.es_obligatorio 
            };
            if (row.id_tipo_servicio === 1) estructura.desayuno.push(item);
            else if (row.id_tipo_servicio === 2) estructura.almuerzo.push(item);
            else if (row.id_tipo_servicio === 3) estructura.cena.push(item);
        });

        this.cacheEstructura = estructura;
        this.cacheEstructuraTTL = ahora + (10 * 60 * 1000); // Cache por 10 min

        return estructura;
    }
}

module.exports = BecarioModel;