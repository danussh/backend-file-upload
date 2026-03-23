# PDF Extractor — Backend

A **Fastify** REST API that accepts PDF uploads, extracts structured tabular data, stores it in SQLite, and exposes it via a clean JSON API.

---

## Tech Stack

| Layer      | Choice                                                          |
|------------|-----------------------------------------------------------------|
| Framework  | Fastify v4                                                      |
| Database   | SQLite via better-sqlite3                                       |
| PDF parsing| pdf-parse                                                       |
| Uploads    | @fastify/multipart                                              |
| Testing    | Jest                                                            |

---

## Project Structure

```
backend/
├── src/
│   ├── server.js               # Fastify app factory + entry point
│   ├── db/
│   │   └── database.js         # SQLite init, schema, helpers
│   ├── routes/
│   │   ├── health.js           # GET /health, GET /api/health
│   │   ├── upload.js           # POST /api/upload
│   │   └── data.js             # GET /api/data, GET /api/data/:id
│   ├── services/
│   │   ├── pdfParser.js        # PDF -> structured table extraction
│   │   └── uploadService.js    # DB read/write helpers
│   └── tests/
│       ├── api.test.js         # Integration tests (Fastify inject)
│       └── pdfParser.test.js   # Unit tests for confidence logic
├── data/                       # Auto-created; holds database.sqlite
├── .env.example
├── .gitignore
├── jest.config.js
└── package.json
```

---

## Setup & Running

### 1. Install dependencies

```bash
cd backend
npm install
```

### 2. Configure environment (optional)

```bash
cp .env.example .env
# Defaults work out of the box
```

### 3. Start the server

```bash
# Development (auto-restarts on file change)
npm run dev

# Production
npm start
```

Server starts at http://localhost:3001

---

## API Reference

### GET /health
Basic server health check.

Response: { "status": "ok", "timestamp": "...", "uptime": 42.3 }

---

### GET /api/health
API-level health check.

---

### POST /api/upload
Upload a PDF file. Extracts the first table and stores rows in SQLite.

- Content-Type: multipart/form-data
- Field name: file
- Accepted: application/pdf only
- Max size: 10 MB

Success 200:
```json
{
  "success": true,
  "message": "Successfully extracted 10 rows from employees.pdf",
  "data": {
    "uploadId": 1,
    "originalName": "employees.pdf",
    "rowCount": 10,
    "headers": ["Name", "Department", "Salary", "City"],
    "rows": [...]
  }
}
```

Error codes:
- 400 — no file attached
- 413 — file > 10 MB
- 415 — not a PDF
- 422 — no table found, or corrupt PDF
- 500 — DB write failure

---

### GET /api/data
Returns all uploads with their extracted rows.

---

### GET /api/data/:id
Returns a single upload by ID. Returns 404 if not found.

---

## What PDFs Work

Text-based PDFs (not scanned) with columns separated by:
- Multiple spaces / fixed-width alignment
- Tab characters

A PDF is rejected (422) if:
- No table structure is detected
- Headers look like sentence fragments
- Fewer than 2 columns or 2 data rows
- Most rows have fewer than 50% cells filled

---

## Running Tests

```bash
npm test
```

---

## AI Tools Used

- Claude (Anthropic) — used for code generation, architecture, and PDF parsing strategy.
  Approximately 80% of the code was generated with Claude assistance.

---

## Design Decisions

- better-sqlite3 over sqlite3: synchronous API fits Fastify cleanly; faster for small datasets.
- Table confidence gating: parser returns null for non-table PDFs rather than saving junk data. Route maps this to a clean 422.
- ESM throughout: "type": "module" with consistent import/export.
- buildApp() export: app factory is separate from listen() so tests work without binding to a port.
# backend-file-upload
