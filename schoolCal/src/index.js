const express = require('express');
const cors = require('cors');
const db = require('./db');
const crypto = require('crypto');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const SESSION_COOKIE = 'schoolcal_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;
const DEFAULT_AUDIENCE = {
  all: true,
  loggedIn: false,
  teachers: [],
};

function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 120000, 64, 'sha512').toString('hex');
}

function createPasswordRecord(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    salt,
    hash: hashPassword(password, salt),
  };
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseCookies(cookieHeader = '') {
  return cookieHeader.split(';').reduce((cookies, part) => {
    const index = part.indexOf('=');
    if (index === -1) return cookies;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) cookies[key] = decodeURIComponent(value);
    return cookies;
  }, {});
}

function getTokenFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  return cookies[SESSION_COOKIE] || null;
}

function sessionUser() {
  return db.prepare(`
    SELECT users.id, users.username, users.role, users.created_at, users.updated_at
    FROM sessions
    INNER JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `);
}

function authenticate(req, res, next) {
  const token = getTokenFromRequest(req);
  if (!token) {
    req.user = null;
    return next();
  }

  const record = sessionUser().get(hashToken(token), new Date().toISOString());
  if (!record) {
    req.user = null;
    return next();
  }

  req.user = record;
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Brak autoryzacji' });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Brak autoryzacji' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Brak uprawnień' });
    }

    next();
  };
}

function sanitizeUser(user) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

function normalizeEventForResponse(event) {
  const teachers = (event.audience_teachers || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const eventTypeId = event.event_type_id == null ? null : Number(event.event_type_id);
  const eventType = eventTypeId
    ? {
        id: eventTypeId,
        name: event.event_type_name || '',
        color: event.event_type_color || '#7db7ff',
      }
    : null;

  const audience = {
    all: Boolean(event.audience_public),
    loggedIn: Boolean(event.audience_logged_in),
    teachers,
  };

  return {
    ...event,
    event_type_id: eventTypeId,
    event_type_name: event.event_type_name || '',
    event_type_color: event.event_type_color || '',
    event_type: eventType,
    audience,
  };
}

function normalizeEventTypeColor(color) {
  const value = String(color || '').trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) {
    return value;
  }

  return '#7db7ff';
}

function parseEventTypeId(value) {
  if (value === undefined) {
    return undefined;
  }

  if (value === null || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function fetchEventTypeById(id) {
  return db.prepare('SELECT id, name, color, created_at, updated_at FROM event_types WHERE id = ?').get(id);
}

function fetchEventRow(id) {
  return db.prepare(`
    SELECT
      events.*,
      event_types.name AS event_type_name,
      event_types.color AS event_type_color
    FROM events
    LEFT JOIN event_types ON event_types.id = events.event_type_id
    WHERE events.id = ?
  `).get(id);
}

function canViewEvent(event, user) {
  if (user && (user.role === 'principal' || user.role === 'admin')) {
    return true;
  }

  const teachers = (event.audience_teachers || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const audience = {
    all: Boolean(event.audience_public),
    loggedIn: Boolean(event.audience_logged_in),
    teachers,
  };

  if (audience.all) return true;
  if (!user) return false;

  if (audience.loggedIn) {
    return true;
  }

  if (user.role === 'teacher' && audience.teachers.includes(user.username)) {
    return true;
  }

  return false;
}

function normalizeAudienceFromBody(audience = {}) {
  const teacherList = Array.isArray(audience.teachers)
    ? audience.teachers
    : (audience.teachers || '')
        .split(',')
        .map((t) => String(t).trim())
        .filter(Boolean);

  const normalized = {
    all: Boolean(audience.all),
    loggedIn: Boolean(audience.loggedIn),
    teachers: teacherList,
  };

  const hasAny = normalized.all || normalized.loggedIn || normalized.teachers.length > 0;
  return hasAny ? normalized : { ...DEFAULT_AUDIENCE };
}

const app = express();
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3001').split(',').map((origin) => origin.trim()).filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin) {
      return callback(null, true);
    }

    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error('CORS not allowed'));
  },
  credentials: true,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(authenticate);

// ensure uploads dir and serve it
const uploadsDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
app.use('/uploads', express.static(uploadsDir));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const safe = file.originalname.replace(/[^a-z0-9.\-\_]/gi, '_');
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2,8)}-${safe}`);
  },
});
const upload = multer({ storage });

// JSON parse error handler (body-parser)
app.use((err, req, res, next) => {
  if (!err) return next();
  // body-parser uses type 'entity.parse.failed' for JSON parse errors
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400 && 'body' in err)) {
    return res.status(400).json({ error: 'Nieprawidłowy JSON' });
  }
  next(err);
});

const PORT = process.env.PORT || 3000;

app.get('/health', (req, res) => res.json({ ok: true }));

app.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.get('/event-types', (req, res) => {
  try {
    const rows = db.prepare('SELECT id, name, color, created_at, updated_at FROM event_types ORDER BY name ASC').all();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/event-types', requireRole('admin', 'principal'), (req, res) => {
  try {
    const { name, color } = req.body || {};
    const nextName = String(name || '').trim();

    if (!nextName) {
      return res.status(400).json({ error: 'Wymagana jest nazwa' });
    }

    const existing = db.prepare('SELECT id FROM event_types WHERE name = ?').get(nextName);
    if (existing) {
      return res.status(409).json({ error: 'Typ wydarzenia już istnieje' });
    }

    const now = new Date().toISOString();
    const nextColor = normalizeEventTypeColor(color);
    const info = db.prepare('INSERT INTO event_types (name, color, created_at, updated_at) VALUES (?, ?, ?, ?)').run(nextName, nextColor, now, now);
    res.status(201).json(fetchEventTypeById(info.lastInsertRowid));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/event-types/:id', requireRole('admin', 'principal'), (req, res) => {
  try {
    const existing = fetchEventTypeById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Nie znaleziono' });
    }

    const { name, color } = req.body || {};
    const nextName = name == null ? existing.name : String(name).trim();
    const nextColor = color == null ? existing.color : normalizeEventTypeColor(color);

    if (!nextName) {
      return res.status(400).json({ error: 'Wymagana jest nazwa' });
    }

    const duplicate = db.prepare('SELECT id FROM event_types WHERE name = ? AND id != ?').get(nextName, req.params.id);
    if (duplicate) {
      return res.status(409).json({ error: 'Typ wydarzenia już istnieje' });
    }

    const updatedAt = new Date().toISOString();
    db.prepare('UPDATE event_types SET name = ?, color = ?, updated_at = ? WHERE id = ?').run(nextName, nextColor, updatedAt, req.params.id);
    res.json(fetchEventTypeById(req.params.id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/event-types/:id', requireRole('admin', 'principal'), (req, res) => {
  try {
    const existing = fetchEventTypeById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Nie znaleziono' });
    }

    db.prepare('UPDATE events SET event_type_id = NULL WHERE event_type_id = ?').run(req.params.id);
    db.prepare('DELETE FROM event_types WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/auth/login', (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Wymagana jest nazwa użytkownika i hasło' });
    }

    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user) {
      return res.status(401).json({ error: 'Nieprawidłowe dane logowania' });
    }

    const candidate = hashPassword(password, user.password_salt);
    if (candidate !== user.password_hash) {
      return res.status(401).json({ error: 'Nieprawidłowe dane logowania' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(token);
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    db.prepare('INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)').run(user.id, tokenHash, expiresAt, createdAt);

    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`);
    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// file upload for event previews
app.post('/upload', requireRole('admin', 'principal'), upload.single('file'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Wymagany jest plik' });
    const url = `/uploads/${req.file.filename}`;
    res.status(201).json({ url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/auth/logout', (req, res) => {
  try {
    const token = getTokenFromRequest(req);
    if (token) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
    }

    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/users', requireRole('principal'), (req, res) => {
  try {
    const users = db.prepare('SELECT id, username, role, created_at, updated_at FROM users ORDER BY created_at DESC').all();
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/users', requireRole('principal'), (req, res) => {
  try {
    const { username, password, role } = req.body || {};
      if (!username || !password || !role) {
      return res.status(400).json({ error: 'Wymagane są nazwa użytkownika, hasło i rola' });
    }

      if (!['principal', 'admin', 'teacher'].includes(role)) {
      return res.status(400).json({ error: 'Nieprawidłowa rola' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (existing) {
      return res.status(409).json({ error: 'Nazwa użytkownika już istnieje' });
    }

    const now = new Date().toISOString();
    const credentials = createPasswordRecord(password);
    const info = db.prepare('INSERT INTO users (username, password_hash, password_salt, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(username, credentials.hash, credentials.salt, role, now, now);
    const user = db.prepare('SELECT id, username, role, created_at, updated_at FROM users WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/users/:id', requireRole('principal'), (req, res) => {
  try {
    const { password, role } = req.body || {};
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
    if (!user) {
      return res.status(404).json({ error: 'Nie znaleziono' });
    }

      if (role && !['principal', 'admin', 'teacher'].includes(role)) {
      return res.status(400).json({ error: 'Nieprawidłowa rola' });
    }

    if (user.id === req.user.id && role && role !== 'principal') {
      return res.status(400).json({ error: 'Dyrektor nie może zdegradować własnego konta' });
    }

    const nextRole = role || user.role;
    let nextPasswordHash = user.password_hash;
    let nextPasswordSalt = user.password_salt;

    if (password) {
      const credentials = createPasswordRecord(password);
      nextPasswordHash = credentials.hash;
      nextPasswordSalt = credentials.salt;
    }

    const updatedAt = new Date().toISOString();
    db.prepare('UPDATE users SET password_hash = ?, password_salt = ?, role = ?, updated_at = ? WHERE id = ?').run(nextPasswordHash, nextPasswordSalt, nextRole, updatedAt, req.params.id);
    const updated = db.prepare('SELECT id, username, role, created_at, updated_at FROM users WHERE id = ?').get(req.params.id);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/users/:id', requireRole('principal'), (req, res) => {
  try {
    const targetId = Number(req.params.id);
    if (req.user.id === targetId) {
      return res.status(400).json({ error: 'Nie można usunąć bieżącego użytkownika' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
    if (!existing) {
      return res.status(404).json({ error: 'Nie znaleziono' });
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/events', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT
        events.*,
        event_types.name AS event_type_name,
        event_types.color AS event_type_color
      FROM events
      LEFT JOIN event_types ON event_types.id = events.event_type_id
      ORDER BY events.date
    `).all();
    const filtered = rows
      .filter((event) => canViewEvent(event, req.user))
      .map(normalizeEventForResponse);
    res.json(filtered);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/events/:id', (req, res) => {
  try {
    const row = fetchEventRow(req.params.id);
    if (!row) return res.status(404).json({ error: 'Nie znaleziono' });
    if (!canViewEvent(row, req.user)) return res.status(404).json({ error: 'Nie znaleziono' });
    res.json(normalizeEventForResponse(row));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/events', requireRole('admin', 'principal'), (req, res) => {
  try {
    const { name, description, date, responsible, image_url, audience, event_type_id } = req.body || {};
    if (!name || !date) return res.status(400).json({ error: 'Wymagana jest nazwa i data', received: req.body });

    const parsed = new Date(date);
    if (isNaN(parsed.getTime())) return res.status(400).json({ error: 'Nieprawidłowa data', date });

    const nextAudience = normalizeAudienceFromBody(audience);
    const nextEventTypeId = parseEventTypeId(event_type_id);
    if (nextEventTypeId !== null && nextEventTypeId !== undefined && !fetchEventTypeById(nextEventTypeId)) {
      return res.status(400).json({ error: 'Nieprawidłowy typ wydarzenia' });
    }

    const created_at = new Date().toISOString();
    const stmt = db.prepare('INSERT INTO events (name, description, date, added_by, responsible, image_url, event_type_id, audience_public, audience_logged_in, audience_teachers, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const info = stmt.run(
      name,
      description || '',
      parsed.toISOString(),
      req.user.username,
      responsible || '',
      image_url || '',
      nextEventTypeId,
      nextAudience.all ? 1 : 0,
      nextAudience.loggedIn ? 1 : 0,
      nextAudience.teachers.join(','),
      created_at
    );
    const event = fetchEventRow(info.lastInsertRowid);
    res.status(201).json(normalizeEventForResponse(event));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/events/:id', requireRole('principal'), (req, res) => {
  try {
    const existing = fetchEventRow(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Nie znaleziono' });
    }
    const { name, description, date, responsible, image_url, audience, event_type_id } = req.body || {};
    const nextName = name ?? existing.name;
    const nextDescription = description ?? existing.description;
    const nextResponsible = responsible ?? existing.responsible;
    const nextAddedBy = existing.added_by;
    const hasEventTypeId = Object.prototype.hasOwnProperty.call(req.body || {}, 'event_type_id');
    const nextEventTypeId = hasEventTypeId ? parseEventTypeId(event_type_id) : existing.event_type_id;
    if (nextEventTypeId !== null && nextEventTypeId !== undefined && !fetchEventTypeById(nextEventTypeId)) {
      return res.status(400).json({ error: 'Nieprawidłowy typ wydarzenia' });
    }
    const nextAudience = audience
      ? normalizeAudienceFromBody(audience)
      : {
          all: Boolean(existing.audience_public),
          loggedIn: Boolean(existing.audience_logged_in),
          teachers: (existing.audience_teachers || '')
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        };
    let nextDate = existing.date;

    if (date !== undefined) {
      const parsed = new Date(date);
      if (isNaN(parsed.getTime())) return res.status(400).json({ error: 'Nieprawidłowa data', date });
      nextDate = parsed.toISOString();
    }

    db.prepare('UPDATE events SET name = ?, description = ?, date = ?, added_by = ?, responsible = ?, image_url = ?, event_type_id = ?, audience_public = ?, audience_logged_in = ?, audience_teachers = ? WHERE id = ?').run(
      nextName,
      nextDescription || '',
      nextDate,
      nextAddedBy || '',
      nextResponsible || '',
      image_url ?? existing.image_url ?? '',
      nextEventTypeId,
      nextAudience.all ? 1 : 0,
      nextAudience.loggedIn ? 1 : 0,
      nextAudience.teachers.join(','),
      req.params.id
    );
    const updated = fetchEventRow(req.params.id);
    res.json(normalizeEventForResponse(updated));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/teachers', requireRole('admin', 'principal'), (req, res) => {
  try {
    const rows = db.prepare("SELECT id, username FROM users WHERE role = 'teacher' ORDER BY username ASC").all();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: purge all events
app.post('/events/purge', requireRole('principal'), (req, res) => {
  try {
    db.prepare('DELETE FROM events').run();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/events/:id', requireRole('principal'), (req, res) => {
  try {
    const existing = db.prepare('SELECT id FROM events WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Nie znaleziono' });
    }

    db.prepare('DELETE FROM events WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on ${PORT}`);
});
