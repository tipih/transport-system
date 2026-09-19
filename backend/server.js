const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Opret uploads mappe hvis den ikke findes
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)){
    fs.existsSync(uploadDir) || fs.mkdirSync(uploadDir, { recursive: true });
}
app.use('/uploads', express.static(uploadDir));

const upload = multer({ dest: 'uploads/' });

const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgresql://transport_user:secret_password@database:5432/transport_test_db'
});

// Test database connection
pool.query('SELECT NOW()', (err, res) => {
    if (err) {
        console.error('Database connection error:', err.stack);
    } else {
        console.log('Connected to PostgreSQL database at:', res.rows[0].now);
    }
});

// Hent ruter for en chauffør
app.get('/api/routes/:driverId', async (req, res) => {
    try {
        const { driverId } = req.params;
        const result = await pool.query('SELECT * FROM routes WHERE driver_id = $1', [driverId]);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server fejl ved hentning af ruter' });
    }
});

// Hent stop for en given rute
app.get('/api/deliveries/:routeId', async (req, res) => {
    try {
        const { routeId } = req.params;
        const result = await pool.query('SELECT * FROM deliveries WHERE route_id = $1 ORDER BY stop_order ASC', [routeId]);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server fejl ved hentning af stop' });
    }
});

// Opdater leveringsstatus eller gem foto
app.patch('/api/deliveries/:deliveryId', async (req, res) => {
    try {
        const { deliveryId } = req.params;
        const { status } = req.body;
        await pool.query('UPDATE deliveries SET status = $1 WHERE delivery_id = $2', [status, deliveryId]);
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Fejl ved opdatering af levering' });
    }
});

// Upload foto og marker som leveret
app.post('/api/deliveries/:deliveryId/photo', upload.single('photo'), async (req, res) => {
    try {
        const { deliveryId } = req.params;
        const photoUrl = `/uploads/${req.file.filename}`;
        await pool.query('UPDATE deliveries SET status = $1, photo_url = $2 WHERE delivery_id = $3', ['LEVERET', photoUrl, deliveryId]);
        res.json({ success: true, photoUrl });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Fejl ved upload af billede' });
    }
});

app.listen(port, () => {
    console.log(`Backend kører på port ${port}`);
});
