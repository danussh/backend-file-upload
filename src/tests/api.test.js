import { buildApp } from '../server.js';
import { initDb, closeDb } from '../db/database.js';
import path from 'path';
import os from 'os';
import fs from 'fs';

let app;
let tmpDb;

beforeAll(async () => {
  // Use a temp SQLite file so tests are isolated
  tmpDb = path.join(os.tmpdir(), `test-${Date.now()}.sqlite`);
  initDb(tmpDb);

  app = await buildApp({ logger: false });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  closeDb();
  fs.rmSync(tmpDb, { force: true });
});

// ── GET /health ───────────────────────────────────────────────────────────────

describe('GET /health', () => {
  it('returns 200 with status ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('ok');
    expect(typeof body.uptime).toBe('number');
  });
});

describe('GET /api/health', () => {
  it('returns 200 with status ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).status).toBe('ok');
  });
});

// ── GET /api/data ─────────────────────────────────────────────────────────────

describe('GET /api/data', () => {
  it('returns 200 with empty array initially', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/data' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
  });
});

describe('GET /api/data/:id', () => {
  it('returns 404 for non-existent id', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/data/99999' });
    expect(res.statusCode).toBe(404);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(false);
  });
});

// ── POST /api/upload ──────────────────────────────────────────────────────────

describe('POST /api/upload', () => {
  it('returns 400 when no file is sent', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/upload',
      headers: { 'content-type': 'multipart/form-data; boundary=----boundary' },
      payload: '------boundary--\r\n',
    });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(false);
  });

  it('returns 415 when a non-PDF file is uploaded', async () => {
    const boundary = '----TestBoundary';
    const payload =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="test.txt"\r\n` +
      `Content-Type: text/plain\r\n\r\n` +
      `Hello world\r\n` +
      `--${boundary}--\r\n`;

    const res = await app.inject({
      method: 'POST',
      url: '/api/upload',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    });
    expect(res.statusCode).toBe(415);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(false);
    expect(body.message).toMatch(/PDF/i);
  });

  it('returns 422 when a PDF with no table is uploaded', async () => {
    // Minimal valid PDF with plain text but no table structure
    const minimalPdf =
      '%PDF-1.4\n' +
      '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
      '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
      '3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n' +
      '4 0 obj<</Length 44>>\nstream\nBT /F1 12 Tf 100 700 Td (Hello World) Tj ET\nendstream\nendobj\n' +
      '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n' +
      'xref\n0 6\n0000000000 65535 f\n' +
      'trailer<</Size 6/Root 1 0 R>>\nstartxref\n0\n%%EOF';

    const boundary = '----TestBoundary2';
    const payload =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="no-table.pdf"\r\n` +
      `Content-Type: application/pdf\r\n\r\n` +
      minimalPdf + `\r\n` +
      `--${boundary}--\r\n`;

    const res = await app.inject({
      method: 'POST',
      url: '/api/upload',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    });

    // Either 422 (no table) or 422 (parse error) — both are correct rejections
    expect(res.statusCode).toBe(422);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(false);
  });
});

// ── 404 for unknown routes ────────────────────────────────────────────────────

describe('Unknown routes', () => {
  it('returns 404 for GET /api/unknown', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/unknown' });
    expect(res.statusCode).toBe(404);
  });
});
