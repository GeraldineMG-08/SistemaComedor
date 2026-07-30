const RestriccionModel = require('../models/restriccionModel');
const { validarFirmaPdf } = require('../middlewares/upload');

const listarRestricciones = async (req, res) => {
    try {
        const data = await RestriccionModel.listarRestricciones();
        return res.status(200).json(data);
    } catch (error) {
        console.error('Error in listarRestricciones:', error);
        return res.status(500).json({ error: 'Error del servidor al listar restricciones.' });
    }
};

const buscarEstudiante = async (req, res) => {
    try {
        const data = await RestriccionModel.buscarEstudiantes(req.query.q || '');
        return res.status(200).json(data);
    } catch (error) {
        console.error('Error in buscarEstudiante:', error);
        return res.status(500).json({ error: 'Error del servidor al buscar estudiantes.' });
    }
};

const esVerdadero = (valor) => valor === true || valor === 'true' || valor === 1 || valor === '1';

const guardarRestriccion = async (req, res) => {
    try {
        const id = req.body.id ? Number(req.body.id) : null;
        const idBecario = Number(req.body.id_becario);
        const idTipoRestriccion = Number(req.body.id_tipo_restriccion);
        const userId = Number(req.usuario?.id);

        if (!id && !Number.isSafeInteger(idBecario)) {
            return res.status(400).json({ error: 'Falta especificar el becario.' });
        }
        if (!req.body.alimentos_restringidos || !req.body.fecha_inicio || !req.body.fecha_termino) {
            return res.status(400).json({ error: 'Faltan campos obligatorios.' });
        }
        if (!Number.isSafeInteger(userId) || userId <= 0) {
            return res.status(403).json({ error: 'El token no contiene un usuario válido.' });
        }
        if (req.file && !validarFirmaPdf(req.file.buffer)) {
            return res.status(415).json({ error: 'El contenido enviado no corresponde a un PDF válido.' });
        }

        const resultado = await RestriccionModel.guardarRestriccion({
            id,
            idBecario,
            idTipoRestriccion,
            alimentos: req.body.alimentos_restringidos,
            inicio: req.body.fecha_inicio,
            termino: req.body.fecha_termino,
            archivo: req.file ? {
                originalname: req.file.originalname,
                mimetype: req.file.mimetype,
                size: req.file.size,
                buffer: req.file.buffer
            } : null,
            eliminarArchivoSustento: esVerdadero(req.body.eliminar_archivo_sustento),
            userId
        });

        return res.status(200).json({ success: true, ...resultado });
    } catch (error) {
        console.error('Error in guardarRestriccion:', error);
        const status = error.code && /^2[0-9A-Z]{4}$/.test(error.code) ? 500 : 400;
        return res.status(status).json({ error: status === 500 ? 'Error del servidor al guardar la restricción.' : error.message });
    }
};

const eliminarRestriccion = async (req, res) => {
    try {
        if (!req.body.id) return res.status(400).json({ error: 'Falta especificar el ID.' });
        await RestriccionModel.eliminarRestriccion(req.body.id);
        return res.status(200).json({ success: true });
    } catch (error) {
        console.error('Error in eliminarRestriccion:', error);
        return res.status(500).json({ error: 'Error del servidor al desactivar la restricción.' });
    }
};

const getTipos = async (req, res) => {
    try {
        return res.status(200).json(await RestriccionModel.getTiposRestricciones());
    } catch (error) {
        console.error('Error in getTipos:', error);
        return res.status(500).json({ error: 'Error del servidor al obtener tipos.' });
    }
};

module.exports = { listarRestricciones, buscarEstudiante, guardarRestriccion, eliminarRestriccion, getTipos };
