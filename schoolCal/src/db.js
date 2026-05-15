const Database = require('better-sqlite3');
const path = require('path');
const crypto = require('crypto');

const dbPath = path.join(__dirname, '..', 'data.sqlite');
const db = new Database(dbPath);

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(password, salt, 120000, 64, 'sha512').toString('hex');
  return { salt, hash };
}

function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  const exists = columns.some((entry) => entry.name === column);

  if (!exists) {
    db.prepare(`ALTER TABLE ${table} ADD COLUMN ${definition}`).run();
  }
}

function init() {
  db.exec(`CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    date TEXT NOT NULL,
    added_by TEXT,
    responsible TEXT,
    image_url TEXT,
    event_type_id INTEGER,
    visibility TEXT,
    target_username TEXT,
    audience_public INTEGER NOT NULL DEFAULT 1,
    audience_logged_in INTEGER NOT NULL DEFAULT 0,
    audience_teachers TEXT,
    created_at TEXT NOT NULL
  );`);

  db.exec(`CREATE TABLE IF NOT EXISTS event_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`);

  db.exec(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    role TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`);

  db.exec(`CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );`);

  ensureColumn('events', 'responsible', 'responsible TEXT');
  ensureColumn('events', 'image_url', 'image_url TEXT');
  ensureColumn('events', 'event_type_id', 'event_type_id INTEGER');
  ensureColumn('events', 'visibility', "visibility TEXT NOT NULL DEFAULT 'public'");
  ensureColumn('events', 'target_username', 'target_username TEXT');
  ensureColumn('events', 'audience_public', 'audience_public INTEGER NOT NULL DEFAULT 1');
  ensureColumn('events', 'audience_logged_in', 'audience_logged_in INTEGER NOT NULL DEFAULT 0');
  ensureColumn('events', 'audience_teacher', 'audience_teacher INTEGER NOT NULL DEFAULT 0');
  ensureColumn('events', 'audience_admin', 'audience_admin INTEGER NOT NULL DEFAULT 0');
  ensureColumn('events', 'audience_principal', 'audience_principal INTEGER NOT NULL DEFAULT 0');
  ensureColumn('events', 'audience_teachers', 'audience_teachers TEXT');

  db.prepare("UPDATE events SET visibility = 'public' WHERE visibility IS NULL OR visibility = ''").run();
  db.prepare("UPDATE events SET audience_public = 1 WHERE audience_public IS NULL").run();
  db.prepare("UPDATE events SET audience_logged_in = 0 WHERE audience_logged_in IS NULL").run();
  db.prepare("UPDATE events SET audience_teacher = 0 WHERE audience_teacher IS NULL").run();
  db.prepare("UPDATE events SET audience_admin = 0 WHERE audience_admin IS NULL").run();
  db.prepare("UPDATE events SET audience_principal = 0 WHERE audience_principal IS NULL").run();
  db.prepare("UPDATE events SET audience_teachers = '' WHERE audience_teachers IS NULL").run();

  // Migrate legacy visibility values into audience checkboxes.
  db.prepare("UPDATE events SET audience_public = 1, audience_logged_in = 0, audience_teacher = 0, audience_admin = 0, audience_principal = 0 WHERE visibility = 'public'").run();
  db.prepare("UPDATE events SET audience_public = 0, audience_logged_in = 0, audience_teacher = 1, audience_admin = 1, audience_principal = 1 WHERE visibility = 'private'").run();
  db.prepare("UPDATE events SET audience_public = 0, audience_logged_in = 0, audience_teacher = 1, audience_admin = 1, audience_principal = 1 WHERE visibility = 'targeted'").run();

  // Backfill teachers from old role-based visibility where possible.
  db.prepare("UPDATE events SET audience_teachers = responsible WHERE audience_teachers = '' AND audience_teacher = 1 AND responsible IS NOT NULL AND responsible != ''").run();

  const principalUsername = process.env.DEFAULT_PRINCIPAL_USERNAME || process.env.DEFAULT_ADMIN_USERNAME || 'admin';
  const principalPassword = process.env.DEFAULT_PRINCIPAL_PASSWORD || process.env.DEFAULT_ADMIN_PASSWORD || 'admin123';
  const existingPrincipal = db.prepare('SELECT id, role FROM users WHERE username = ?').get(principalUsername);

  if (!existingPrincipal) {
    const now = new Date().toISOString();
    const { salt, hash } = hashPassword(principalPassword);
    db.prepare(
      'INSERT INTO users (username, password_hash, password_salt, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(principalUsername, hash, salt, 'principal', now, now);
  } else if (existingPrincipal.role !== 'principal') {
    db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run('principal', new Date().toISOString(), existingPrincipal.id);
  }
}

init();

module.exports = db;
module.exports.hashPassword = hashPassword;
