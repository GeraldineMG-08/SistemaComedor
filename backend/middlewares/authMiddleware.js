const jwt = require('jsonwebtoken');

const verificarToken = (req, res, next) => {

    try {

        const authHeader = req.headers.authorization;

        if (!authHeader) {

            return res.status(401).json({

                ok: false,

                mensaje: 'No se proporcionó el token.'

            });

        }

        if (!authHeader.startsWith('Bearer ')) {

            return res.status(401).json({

                ok: false,

                mensaje: 'Formato de token inválido.'

            });

        }

        const token = authHeader.split(' ')[1];

        const payload = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        // Información disponible para los controladores
        req.usuario = payload;

        next();

    } catch (error) {

        return res.status(401).json({

            ok: false,

            mensaje: 'Token inválido o expirado.'

        });

    }

};

/**
 * Middleware para verificar que el usuario tenga rol administrativo
 * (asistenta_social o admin_comedor)
 */
const esAdministrativo = (req, res, next) => {
    try {
        if (!req.usuario) {
            return res.status(401).json({
                ok: false,
                mensaje: 'Token no proporcionado o inválido.'
            });
        }

        const rolesPermitidos = ['asistenta_social', 'admin_comedor'];
        
        if (!rolesPermitidos.includes(req.usuario.rol)) {
            return res.status(403).json({
                ok: false,
                mensaje: 'No tienes permisos para realizar esta acción. Solo el personal administrativo puede ejecutarla.'
            });
        }

        next();
    } catch (error) {
        return res.status(500).json({
            ok: false,
            mensaje: 'Error al verificar permisos.'
        });
    }
};

module.exports = {
    verificarToken,
    esAdministrativo
};
