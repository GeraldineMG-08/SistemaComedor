const pool = require('../config/db');
const { insertarArchivoPdf } = require('../services/archivos.service');

class RestriccionModel {
    static async listarRestricciones() {
        const query = `
            SELECT r.id, r.id_becario, r.id_tipo_restriccion, r.alimentos_restringidos,
                r.fecha_inicio::text AS fecha_inicio, r.fecha_termino::text AS fecha_termino,
                r.ruta_sustento, r.id_archivo_sustento, r.estado,
                a.nombre_original AS nombre_archivo_sustento,
                a.mime_type AS mime_archivo_sustento,
                a.tamano_bytes AS tamano_archivo_sustento,
                CASE
                    WHEN a.id IS NOT NULL
                     AND a.activo = TRUE
                     AND OCTET_LENGTH(a.contenido) > 0
                    THEN TRUE
                    ELSE FALSE
                END AS archivo_activo,
                CONCAT(pe.nombres, ' ', pe.apellido_paterno, ' ', pe.apellido_materno) AS nombre_completo,
                pe.codigo_universitario, ep.nombre_escuela, tr.nombre AS nombre_tipo
            FROM restricciones_alimentarias r
            INNER JOIN becarios b ON r.id_becario = b.id
            INNER JOIN usuarios u ON b.id_usuario = u.id
            INNER JOIN padron_estudiantes pe ON u.codigo_usuario = pe.codigo_universitario
            INNER JOIN escuelas_profesionales ep ON pe.id_escuela = ep.id
            LEFT JOIN tipos_restricciones tr ON r.id_tipo_restriccion = tr.id
            LEFT JOIN public.archivos a ON a.id = r.id_archivo_sustento
            WHERE r.estado = 'activo'
            ORDER BY r.fecha_registro DESC
        `;
        const { rows } = await pool.query(query);
        return rows;
    }

    static async buscarEstudiantes(q = '') {
        let query = `
            SELECT b.id AS id_becario, pe.codigo_universitario AS codigo,
                CONCAT(pe.nombres, ' ', pe.apellido_paterno, ' ', pe.apellido_materno) AS nombre,
                pe.dni, ep.nombre_escuela AS escuela
            FROM becarios b
            INNER JOIN usuarios u ON b.id_usuario = u.id
            INNER JOIN padron_estudiantes pe ON u.codigo_usuario = pe.codigo_universitario
            INNER JOIN escuelas_profesionales ep ON pe.id_escuela = ep.id
            WHERE b.estado = 'activo'
        `;
        const params = [];
        if (q && q.trim() !== '') {
            query += ` AND (pe.codigo_universitario ILIKE $1 OR CONCAT(pe.nombres, ' ', pe.apellido_paterno, ' ', pe.apellido_materno) ILIKE $1 OR ep.nombre_escuela ILIKE $1)`;
            params.push(`%${q.trim()}%`);
        }
        query += ' ORDER BY pe.apellido_paterno ASC LIMIT 100';
        const { rows } = await pool.query(query, params);
        return rows;
    }

    static async guardarRestriccion(data) {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            if (data.id) {
                const actual = await client.query(
                    `SELECT id, id_archivo_sustento, ruta_sustento
                     FROM restricciones_alimentarias WHERE id = $1 FOR UPDATE`,
                    [data.id]
                );
                const restriccion = actual.rows[0];
                if (!restriccion) throw new Error('La restricción no existe.');

                let nuevoArchivo = null;
                if (data.archivo) {
                    nuevoArchivo = await insertarArchivoPdf(client, {
                        ...data.archivo,
                        tipo: 'restricciones',
                        subidoPor: data.userId
                    });
                }

                if (nuevoArchivo) {
                    await client.query(
                        `UPDATE restricciones_alimentarias SET id_tipo_restriccion=$1,
                            alimentos_restringidos=$2, fecha_inicio=$3, fecha_termino=$4,
                            id_archivo_sustento=$5, ruta_sustento=NULL WHERE id=$6`,
                        [data.idTipoRestriccion, data.alimentos, data.inicio, data.termino, nuevoArchivo.id, data.id]
                    );
                } else if (data.eliminarArchivoSustento) {
                    await client.query(
                        `UPDATE restricciones_alimentarias SET id_tipo_restriccion=$1,
                            alimentos_restringidos=$2, fecha_inicio=$3, fecha_termino=$4,
                            id_archivo_sustento=NULL, ruta_sustento=NULL WHERE id=$5`,
                        [data.idTipoRestriccion, data.alimentos, data.inicio, data.termino, data.id]
                    );
                } else {
                    await client.query(
                        `UPDATE restricciones_alimentarias SET id_tipo_restriccion=$1,
                            alimentos_restringidos=$2, fecha_inicio=$3, fecha_termino=$4 WHERE id=$5`,
                        [data.idTipoRestriccion, data.alimentos, data.inicio, data.termino, data.id]
                    );
                }

                await client.query('COMMIT');
                return {
                    id: Number(data.id),
                    id_archivo_sustento: nuevoArchivo
                        ? nuevoArchivo.id
                        : (data.eliminarArchivoSustento ? null : restriccion.id_archivo_sustento)
                };
            }

            let archivo = null;
            if (data.archivo) {
                archivo = await insertarArchivoPdf(client, {
                    ...data.archivo,
                    tipo: 'restricciones',
                    subidoPor: data.userId
                });
            }

            const creado = await client.query(
                `INSERT INTO restricciones_alimentarias
                    (id_becario, id_tipo_restriccion, alimentos_restringidos, fecha_inicio,
                     fecha_termino, estado, ruta_sustento, id_archivo_sustento,
                     id_usuario_registra, fecha_registro)
                 VALUES ($1, $2, $3, $4, $5, 'activo', NULL, $6, $7, CURRENT_TIMESTAMP)
                 RETURNING id, id_archivo_sustento`,
                [data.idBecario, data.idTipoRestriccion, data.alimentos, data.inicio, data.termino, archivo?.id || null, data.userId]
            );

            await client.query('COMMIT');
            return creado.rows[0];
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    static async eliminarRestriccion(id) {
        await pool.query('UPDATE restricciones_alimentarias SET estado = $1 WHERE id = $2', ['inactivo', id]);
        return true;
    }

    static async getTiposRestricciones() {
        const { rows } = await pool.query('SELECT id, nombre FROM tipos_restricciones ORDER BY id ASC');
        return rows;
    }
}

module.exports = RestriccionModel;
