# Meeting Intelligence Platform

This repository now includes the first admin-only employee management slice:

- `backend/`: Express + TypeScript API with Postgres-backed employee storage
- `frontend/`: React + Vite admin UI for adding employees and editing the reporting hierarchy
- admin-only meeting upload and past-meetings views with automatic Deepgram diarized transcription

## Quick start

1. Start Postgres:

```bash
docker compose up -d
```

2. Configure environment files:

- copy `backend/.env.example` to `backend/.env`
- copy `frontend/.env.example` to `frontend/.env`
- set `DEEPGRAM_API_KEY` in `backend/.env` to enable automatic meeting transcription
- set `GEMINI_API_KEY` in `backend/.env` to let the speaker resolution agent match diarized speakers against the current employee roster and flag unknown speakers automatically

3. Install dependencies:

```bash
cd backend && npm install
cd ../frontend && npm install
```

4. Start the apps:

```bash
cd backend && npm run dev
cd ../frontend && npm run dev
```

## Admin access

The frontend now uses admin email login. The seeded admin account defaults to:

```text
admin@company.local
```

Change the admin identity in `backend/.env` with:

```text
ADMIN_EMPLOYEE_EMAIL=...
ADMIN_EMPLOYEE_NAME=...
```

`ADMIN_TOKEN` is still used internally as a fallback signing secret unless you set `ADMIN_SESSION_SECRET` or `EMPLOYEE_SESSION_SECRET`.

## Database port

The project Postgres container is mapped to `localhost:5433` so it does not conflict with any local PostgreSQL service already using `5432`.

## Project documentation

Detailed architecture and impact-model documentation lives at:

- [docs/architecture-impact-model.md](docs/architecture-impact-model.md)
