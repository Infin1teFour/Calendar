# School Calendar Deployment Guide

This repository contains two parts:

- `schoolCal`: Express API with SQLite storage and file uploads
- `schoolcal-client`: Next.js frontend that talks to the API

## Estimated server requirements

For about 1000 users per month, the app should run comfortably on a small physical server.

Recommended starting point:

- CPU: 2 vCPU
- RAM: 4 GB
- Disk: 20 to 40 GB
- Network: 10 to 30 GB/month bandwidth allowance

Minimum workable setup:

- CPU: 1 vCPU
- RAM: 1.5 GB
- Disk: 10 GB
- Network: 3 to 8 GB/month bandwidth allowance

The main variables are image uploads and exported timeline files. If uploads are common, keep extra disk space for the `uploads` folder and regular backups of `data.sqlite`.

## What the app needs

- Node.js 18 or 20 LTS
- npm
- A reverse proxy such as Nginx or Caddy
- Persistent storage for:
  - `schoolCal/data.sqlite`
  - `schoolCal/uploads/`

## Native server setup

### 1. Clone the repo

```bash
git clone <repo-url>
cd "Calendar root"
```

### 2. Configure the backend

The backend listens on port 3000 by default.

Environment variables:

- `PORT`: backend port, default `3000`
- `CORS_ORIGINS`: comma-separated allowed frontend origins, for example `https://app.example.com`
- `DEFAULT_PRINCIPAL_USERNAME`: initial principal username, default `admin`
- `DEFAULT_PRINCIPAL_PASSWORD`: initial principal password, default `admin123`

Install and start the backend:

```bash
cd schoolCal
npm install
npm start
```

### 3. Configure the frontend

The frontend listens on port 3001 by default.

Environment variable:

- `NEXT_PUBLIC_API_BASE`: public API base URL, for example `https://api.example.com`

Install, build, and start the frontend:

```bash
cd ..\schoolcal-client
npm install
npm run build
npm start
```

### 4. Put a reverse proxy in front

Use Nginx or Caddy to expose the app over HTTPS.

Suggested mapping:

- `app.example.com` -> frontend on port 3001
- `api.example.com` -> backend on port 3000

Make sure the proxy forwards the following:

- normal HTTP traffic
- Web-friendly headers such as `Host` and `X-Forwarded-Proto`
- requests to `/uploads` on the backend, because uploaded files are served from there

### 5. Run both processes persistently

Use either:

- systemd services
- PM2
- a container runtime if you prefer Docker

### 6. Back up data

Back up these paths regularly:

- `schoolCal/data.sqlite`
- `schoolCal/uploads/`

## Docker setup

Docker is a good fit if you want repeatable deployment on a physical server.

### Option A: Two containers

Recommended layout:

- one container for `schoolCal`
- one container for `schoolcal-client`
- one reverse proxy container or host-level reverse proxy

Persist these volumes:

- SQLite database file
- uploads directory

Suggested environment values:

- backend: `PORT=3000`
- backend: `CORS_ORIGINS=https://app.example.com`
- frontend: `NEXT_PUBLIC_API_BASE=https://api.example.com`

### Backend container

Build the backend image from `schoolCal` and expose port 3000.

The container should mount persistent storage so `data.sqlite` and `uploads/` survive restarts.

Example runtime intent:

- container port: `3000`
- host mapping: `3000:3000`
- volume mount for the project directory or at least the database and uploads directory

### Frontend container

Build the frontend image from `schoolcal-client` and expose port 3001.

The frontend must be built with the correct public API base URL.

Example runtime intent:

- container port: `3001`
- host mapping: `3001:3001`
- environment variable: `NEXT_PUBLIC_API_BASE=https://api.example.com`

### Example docker-compose structure

A practical deployment usually looks like this:

```yaml
services:
  api:
    build: ./schoolCal
    ports:
      - "3000:3000"
    environment:
      PORT: 3000
      CORS_ORIGINS: https://app.example.com
      DEFAULT_PRINCIPAL_USERNAME: admin
      DEFAULT_PRINCIPAL_PASSWORD: change-me
    volumes:
      - ./schoolCal/data.sqlite:/app/data.sqlite
      - ./schoolCal/uploads:/app/uploads

  web:
    build: ./schoolcal-client
    ports:
      - "3001:3001"
    environment:
      NEXT_PUBLIC_API_BASE: https://api.example.com
    depends_on:
      - api
```

Adjust the image build paths and mount paths to match your Dockerfiles.

### Reverse proxy with Docker

If you use Docker, still place Nginx or Caddy in front for HTTPS.

Typical routing:

- `app.example.com` -> frontend container on port 3001
- `api.example.com` -> backend container on port 3000

### Docker notes

- Keep SQLite on a persistent volume.
- Keep uploads on a persistent volume.
- Do not rely on container filesystem state for production data.
- Rebuild the frontend when `NEXT_PUBLIC_API_BASE` changes.

## Operational notes

- The backend uses SQLite, so no separate database server is required.
- The app supports authentication, event types, users, and file uploads.
- Images are served from `/uploads` on the backend.
- If you expect more traffic later, scale up RAM first and then CPU.

## Quick checklist

- [ ] Node.js installed
- [ ] Backend dependencies installed
- [ ] Frontend dependencies installed
- [ ] `NEXT_PUBLIC_API_BASE` set correctly
- [ ] `CORS_ORIGINS` set correctly
- [ ] HTTPS reverse proxy configured
- [ ] `data.sqlite` backed up
- [ ] `uploads/` backed up
- [ ] Process manager or Docker restart policy enabled
