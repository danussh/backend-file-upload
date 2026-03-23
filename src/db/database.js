import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.join(__dirname, '../../data/database.sqlite');

let db = null;

export function getDb() {
  if (!db) throw new Error('Database not initialized. Call initDb() first.');
  return db;
}

export function initDb(dbPath = DEFAULT_DB_PATH) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS uploads (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      filename      TEXT    NOT NULL,
      original_name TEXT    NOT NULL,
      file_size     INTEGER NOT NULL,
      uploaded_at   TEXT    NOT NULL DEFAULT (datetime('now')),
      row_count     INTEGER NOT NULL DEFAULT 0,
      status        TEXT    NOT NULL DEFAULT 'processed'
    );

    CREATE TABLE IF NOT EXISTS extracted_rows (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      upload_id  INTEGER NOT NULL REFERENCES uploads(id) ON DELETE CASCADE,
      row_index  INTEGER NOT NULL,
      data       TEXT    NOT NULL,
      created_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_extracted_rows_upload_id
      ON extracted_rows(upload_id);
  `);

  return db;
}

export function closeDb() {
  if (db) { db.close(); db = null; }
}
