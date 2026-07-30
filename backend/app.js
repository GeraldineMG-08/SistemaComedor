const express = require('express');
const cors = require('cors');
require('dotenv').config();


const app = express();


// Middlewares
app.use(cors());
app.use(express.json());

const path = require('path');
const authRoutes = require('./routes/authRoutes');

const menuRoutes = require('./routes/menuRoutes');
const restriccionRoutes = require('./routes/restriccionRoutes');
const reporteRoutes = require('./routes/reporteRoutes');

const becarioRoutes = require('./routes/becarioRoutes');
const justificacionesRoutes = require('./routes/justificarFaltaRoutes');
const asistenciaRoutes = require('./routes/asistenciaRoutes');
const documentosRoutes = require('./routes/documentos.routes');
const padronAsistentaRoutes = require('./routes/padron-asistenta.routes');
const asistenciaAsistentaRoutes = require('./routes/asistencia-asistenta.routes');
const justificacionesAsistentaRoutes = require('./routes/justificaciones-asistenta.routes');
const retirosSancionesAsistentaRoutes = require('./routes/retiros-sanciones-asistenta.routes');
// Registrar la ruta con su prefijo

app.use(cors({
  origin: '*', // O 'http://localhost:4200'
  credentials: true
}));

app.use('/api/auth', authRoutes);
app.use('/api/menu', menuRoutes);
app.use('/api/restricciones', restriccionRoutes);
app.use('/api/reportes', reporteRoutes);


app.use('/api/becario', becarioRoutes);
app.use('/api/justificaciones', justificacionesRoutes);
app.use('/api/documentos', documentosRoutes);
app.use('/api/asistenta/becarios', padronAsistentaRoutes);
app.use('/api/asistenta/asistencia', asistenciaAsistentaRoutes);
app.use('/api/asistenta/justificaciones', justificacionesAsistentaRoutes);
app.use('/api/asistenta/retiros-sanciones', retirosSancionesAsistentaRoutes);

// Static uploads serving
app.use('/uploads/restricciones', express.static(path.join(__dirname, 'uploads/restricciones')));

app.use('/api/asistencia', asistenciaRoutes);
app.use('/uploads/justificaciones', express.static(path.join(__dirname, 'uploads/justificaciones')));


app.get('/', (req, res) => {
    res.send('Servidor funcionando');
});

app.get('/health', (req, res) => {
    res.status(200).json({
        ok: true,
        service: 'comedor-universitario-backend'
    });
});


const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(
        `Servidor ejecutándose en http://localhost:${PORT}`
    );
});
