const express = require('express');
const pool = require('../db');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
router.use(requireAuth);

// Latest 100 feedback entries from all users.
router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT f.id, f.rating, f.message, f.created_at, u.name AS author,
            (f.user_id = $1) AS mine
       FROM feedback f
       JOIN users u ON u.id = f.user_id
      ORDER BY f.created_at DESC
      LIMIT 100`,
    [req.user.id],
  );
  res.json(rows);
});

router.post('/', async (req, res) => {
  const body = req.body ?? {};
  const rating = Number(body.rating);
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be a whole number from 1 to 5' });
  }
  if (!message || message.length > 2000) {
    return res.status(400).json({ error: 'Message is required (max 2000 characters)' });
  }

  const { rows } = await pool.query(
    'INSERT INTO feedback (user_id, rating, message) VALUES ($1, $2, $3) RETURNING id, rating, message, created_at',
    [req.user.id, rating, message],
  );
  return res.status(201).json({ ...rows[0], author: req.user.name, mine: true });
});

module.exports = router;
