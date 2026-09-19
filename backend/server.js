const express = require('express');
const { Pool } = require('pg');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(express.json());

const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'photo-' + uniqueSuffix + path.extname(file.originalname));
  }
});
const upload = multer({ storage: storage });

app.use('/uploads', express.static(uploadDir));

const pool = new Pool({
  host: process.env.DB_HOST || 'database',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'transport_test_db',
  user: process.env.DB_USER || 'transport_user',
  password: process.env.DB_PASSWORD || 'SkiftDettePassword123!',
});

app.post('/api/login', async (req, res) => {
  const { username, pin } = req.body;
  try {
    const result = await pool.query(
      'SELECT driver_id, name, username FROM drivers WHERE LOWER(username) = LOWER($1) AND pin_code = $2', 
      [username, pin]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Forkert brugernavn eller PIN' });
    }
    res.json({ driver: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Databasefejl ved login' });
  }
});

app.get('/api/drivers/:id/routes', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM routes WHERE driver_id = $1 ORDER BY route_date DESC',
      [req.params.id]
    );
    res.json({ routes: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Fejl ved hentning af ruter' });
  }
});

app.get('/api/routes/:id', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM deliveries WHERE route_id = $1 ORDER BY stop_order ASC',
      [req.params.id]
    );
    res.json({ deliveries: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Fejl ved hentning af stop' });
  }
});

app.post('/api/deliveries/:id/photo', upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Intet billede modtaget' });
    }
    const photoUrl = `/uploads/${req.file.filename}`;
    
    await pool.query(
      'UPDATE deliveries SET photo_url = $1, status = $2 WHERE delivery_id = $3',
      [photoUrl, 'LEVERET', req.params.id]
    );

    res.json({ success: true, photo_url: photoUrl });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Fejl ved upload af billede' });
  }
});

app.patch('/api/deliveries/:id', async (req, res) => {
  const { status } = req.body;
  try {
    await pool.query(
      'UPDATE deliveries SET status = $1 WHERE delivery_id = $2',
      [status, req.params.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Fejl ved opdatering' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Backend API kører på port ${PORT}`);
});
