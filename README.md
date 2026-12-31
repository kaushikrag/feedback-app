# Feedback App

A simple feedback system. Users register, log in, rate the app from 1 to 5 stars and leave a message, and can see everyone's recent feedback.

- **Backend**: Node.js, Express 5, PostgreSQL (`pg`), bcrypt password hashing, JWT auth
- **Frontend**: React 19 + Vite
- **CI/CD**: Jenkins pipeline. Every push to `main` builds and deploys to an EC2 instance running Nginx + PM2 + PostgreSQL.

See **[DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)** for the step-by-step AWS + Jenkins setup.

## Project structure

```
backend/
  db/schema.sql            # tables (idempotent, applied on every deploy)
  src/index.js             # Express app
  src/config.js            # env loading/validation
  src/db.js                # PostgreSQL pool
  src/migrate.js           # applies schema.sql
  src/middleware/requireAuth.js
  src/routes/auth.js       # POST /api/auth/register, /api/auth/login
  src/routes/feedback.js   # GET/POST /api/feedback (auth required)
  ecosystem.config.js      # PM2 config
frontend/
  src/App.jsx              # switches between auth form and feedback page
  src/components/AuthForm.jsx
  src/components/FeedbackPage.jsx
  src/api.js               # fetch wrapper + session storage
deploy/
  deploy.sh                # runs on the app server (called by Jenkins)
  nginx/feedback.conf      # Nginx site config
Jenkinsfile                # CI/CD pipeline
```

## API

| Method | Path                 | Auth   | Body                              |
|--------|----------------------|--------|-----------------------------------|
| GET    | `/api/health`        | –      | –                                 |
| POST   | `/api/auth/register` | –      | `{ name, email, password }`       |
| POST   | `/api/auth/login`    | –      | `{ email, password }`             |
| GET    | `/api/feedback`      | Bearer | –                                 |
| POST   | `/api/feedback`      | Bearer | `{ rating: 1-5, message }`        |

Register and login return `{ token, user }`. Send the token as `Authorization: Bearer <token>`.

## Run locally

Requires Node.js 20+ and a local PostgreSQL.

```bash
# 1. Database
psql -U postgres -c "CREATE USER feedback_user WITH PASSWORD 'change_me';"
psql -U postgres -c "CREATE DATABASE feedback_db OWNER feedback_user;"

# 2. Backend (terminal 1)
cd backend
cp .env.example .env        # edit values if needed
npm install
npm run migrate
npm run dev                 # http://localhost:5000

# 3. Frontend (terminal 2)
cd frontend
npm install
npm run dev                 # http://localhost:5173 (proxies /api to :5000)
```
