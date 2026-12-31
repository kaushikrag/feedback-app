const express = require('express');
const { port } = require('./config');
const pool = require('./db');
const authRoutes = require('./routes/auth');
const feedbackRoutes = require('./routes/feedback');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));

// Used by the deploy script as a post-deploy smoke test.
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'database unavailable' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/feedback', feedbackRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Express 5 forwards errors from async handlers here.
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Internal server error' : 'Invalid request' });
});

// Bind to localhost only: Nginx is the public entry point.
app.listen(port, '127.0.0.1', () => {
  console.log(`Feedback API listening on http://127.0.0.1:${port}`);
});
