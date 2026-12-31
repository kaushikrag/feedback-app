const path = require('path');

// Load backend/.env (on the server this is a symlink to /opt/feedback/shared/.env).
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

for (const key of ['DATABASE_URL', 'JWT_SECRET']) {
  if (!process.env[key]) {
    console.error(`Missing required environment variable: ${key}`);
    process.exit(1);
  }
}

module.exports = {
  port: Number(process.env.PORT) || 5000,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
};
