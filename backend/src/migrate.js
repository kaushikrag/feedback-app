// Applies db/schema.sql. The schema is idempotent, so this runs on every deploy.
const fs = require('fs');
const path = require('path');
const pool = require('./db');

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  await pool.query(sql);
  console.log('Database migration complete');
}

migrate()
  .catch((err) => {
    console.error('Database migration failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
