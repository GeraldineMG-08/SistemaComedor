'use strict';

const multer = require('multer');
const path = require('path');

const MAX_PDF_SIZE = 3 * 1024 * 1024;

const crearErrorFormato = () => {
    const error = new Error('Formato no admitido. Solo se permiten documentos PDF.');
    error.codigo = 'FORMATO_PDF_INVALIDO';
    return error;
};

const fileFilter = (req, file, callback) => {
    const extension = path.extname(file.originalname || '').toLowerCase();
    if (extension !== '.pdf' || file.mimetype !== 'application/pdf') {
        return callback(crearErrorFormato());
    }
    return callback(null, true);
};

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PDF_SIZE },
    fileFilter
});

const validarFirmaPdf = (buffer) => (
    Buffer.isBuffer(buffer) &&
    buffer.length >= 5 &&
    buffer.subarray(0, 5).equals(Buffer.from('%PDF-', 'ascii'))
);

const manejarErrorCargaPdf = (middleware) => (req, res, next) => {
    middleware(req, res, (error) => {
        if (!error) return next();

        if (error instanceof multer.MulterError) {
            if (error.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({ success: false, message: 'El PDF excede el límite permitido de 3 MB.' });
            }
            if (error.code === 'LIMIT_UNEXPECTED_FILE') {
                return res.status(400).json({ success: false, message: 'Se recibió un campo de archivo no esperado.' });
            }
            return res.status(400).json({ success: false, message: 'No fue posible procesar el archivo enviado.' });
        }

        if (error.codigo === 'FORMATO_PDF_INVALIDO') {
            return res.status(415).json({ success: false, message: error.message });
        }

        return res.status(400).json({ success: false, message: 'No fue posible procesar el archivo enviado.' });
    });
};

const uploadJustificacionFiles = manejarErrorCargaPdf(upload.fields([
    { name: 'fut', maxCount: 1 },
    { name: 'sustento', maxCount: 1 }
]));

const uploadRestriccionFile = manejarErrorCargaPdf(upload.single('archivo'));

module.exports = {
    MAX_PDF_SIZE,
    uploadJustificacionFiles,
    uploadRestriccionFile,
    validarFirmaPdf,
    manejarErrorCargaPdf
};
