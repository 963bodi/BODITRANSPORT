const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const REGIONS = ['Europe', 'Asia', 'North America', 'South America', 'Africa', 'Middle East', 'Oceania'];

function openDb(file = process.env.BODI_DB || path.join(__dirname, '..', 'data', 'bodi.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS regions (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS countries (
      id INTEGER PRIMARY KEY, region_id INTEGER NOT NULL REFERENCES regions(id) ON DELETE CASCADE,
      name TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
      verified_route INTEGER NOT NULL DEFAULT 0, transport_types TEXT NOT NULL DEFAULT '',
      UNIQUE(region_id, name));
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL,
      password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS quote_requests (
      id INTEGER PRIMARY KEY, company TEXT NOT NULL, contact_name TEXT NOT NULL, email TEXT NOT NULL,
      phone TEXT, origin TEXT NOT NULL, destination TEXT NOT NULL, pallets INTEGER, weight_kg REAL,
      loading_meters REAL, goods TEXT, desired_date TEXT, message TEXT,
      status TEXT NOT NULL DEFAULT 'new', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT NOT NULL, detail TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  `);
  const ins = db.prepare('INSERT OR IGNORE INTO regions(name) VALUES (?)');
  REGIONS.forEach((r) => ins.run(r));
  db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES ('show_destinations','1')").run();
  return db;
}

module.exports = { openDb };
