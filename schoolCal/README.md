# School Calendar Backend

Minimal backend for the school calendar app. Provides endpoints to add and view events.

Quick start

1. Install dependencies:

```bash
npm install
```

2. Run the server:

```bash
npm start
```

API

- `GET /health` - health check
- `GET /events` - list all events
- `GET /events/:id` - get a single event
- `POST /events` - create an event. JSON body: `{ name, description, date, added_by, audience }`

Notes

- Uses SQLite database stored in `data.sqlite` in the project root.
- No authentication yet — plan to add RBAC later.
