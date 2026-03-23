import pdfParse from 'pdf-parse/lib/pdf-parse.js';

/**
 * Extracts tabular data from a PDF buffer.
 *
 * Returns: { headers: string[], rows: Record<string, string>[] }
 * Returns: null — if no real table is detected (triggers 422 in the route)
 */
export async function extractTableFromPdf(buffer) {
  const data = await pdfParse(buffer);
  const rawText = data.text;

  const lines = rawText
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  const fixed = parseFixedWidth(lines);
  if (fixed && isConfidentTable(fixed)) return fixed;

  const delimited = parseDelimited(lines);
  if (delimited && isConfidentTable(delimited)) return delimited;

  // No confident table found — return null so the route sends a 422
  return null;
}

// ── Table confidence check ───────────────────────────────────────────────────

const MAX_HEADER_WORD_LENGTH = 30; // headers shouldn't be long sentences
const MIN_ROWS = 2;                // at least 2 data rows (not counting header)
const MIN_COLUMNS = 2;
const MIN_ROW_FILL_RATIO = 0.5;   // ≥50% of cells in a row must be non-empty
const MIN_CONSISTENT_ROW_RATIO = 0.6; // ≥60% of rows must pass the fill check

function isConfidentTable({ headers, rows }) {
  // 1. Must have at least 2 columns
  if (!headers || headers.length < MIN_COLUMNS) return false;

  // 2. Headers must not look like sentence fragments
  //    - No header should be a very long string
  //    - No header should contain sentence-ending punctuation
  const sentencePunctuation = /[.!?]$/;
  for (const h of headers) {
    if (!h || h.length > MAX_HEADER_WORD_LENGTH) return false;
    if (sentencePunctuation.test(h.trim())) return false;
  }

  // 3. Must have enough data rows
  if (!rows || rows.length < MIN_ROWS) return false;

  // 4. Most rows must have enough filled cells (not just one column populated)
  const colCount = headers.length;
  const wellFilledRows = rows.filter((row) => {
    const filledCells = headers.filter((h) => row[h] && row[h].trim() !== '').length;
    return filledCells / colCount >= MIN_ROW_FILL_RATIO;
  });

  if (wellFilledRows.length / rows.length < MIN_CONSISTENT_ROW_RATIO) return false;

  // 5. Rows should be consistent in structure — most rows shouldn't have
  //    wildly different fill counts (catches paragraph text parsed as rows)
  const fillCounts = rows.map(
    (row) => headers.filter((h) => row[h] && row[h].trim() !== '').length
  );
  const avgFill = fillCounts.reduce((a, b) => a + b, 0) / fillCounts.length;
  if (avgFill < MIN_COLUMNS) return false;

  return true;
}

// ── Fixed-width parser ───────────────────────────────────────────────────────

function parseFixedWidth(lines) {
  let headerIdx = -1;
  let maxTokens = 0;

  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const tokens = tokenize(lines[i]);
    if (tokens.length > maxTokens) {
      maxTokens = tokens.length;
      headerIdx = i;
    }
  }

  if (headerIdx === -1 || maxTokens < 2) return null;

  const headerLine = lines[headerIdx];
  const colPositions = getColumnPositions(headerLine);
  const headers = colPositions
    .map(({ start, end }) =>
      headerLine.slice(start, end === Infinity ? undefined : end).trim()
    )
    .filter(Boolean);

  if (headers.length < 2) return null;

  const rows = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;

    const rowData = {};
    let hasContent = false;

    colPositions.forEach(({ start, end }, ci) => {
      const cell = line
        .slice(start, end === Infinity ? undefined : end)
        ?.trim() ?? '';
      if (cell) hasContent = true;
      rowData[headers[ci]] = cell;
    });

    if (hasContent) rows.push(rowData);
  }

  return { headers, rows };
}

function getColumnPositions(headerLine) {
  const positions = [];
  // Match each word-cluster as a column header
  const re = /\S+(?:\s\S+)*/g;
  let match;
  while ((match = re.exec(headerLine)) !== null) {
    positions.push({ start: match.index, end: Infinity });
  }
  for (let i = 0; i < positions.length - 1; i++) {
    positions[i].end = positions[i + 1].start;
  }
  return positions;
}

// ── Delimiter-based parser ───────────────────────────────────────────────────

function parseDelimited(lines) {
  const splitters = [
    (l) => l.split('\t').map((c) => c.trim()),
    (l) => l.split(/  +/).map((c) => c.trim()),
  ];

  for (const split of splitters) {
    const candidateHeader = lines.find((l) => split(l).filter(Boolean).length >= 2);
    if (!candidateHeader) continue;

    const headers = split(candidateHeader).filter(Boolean);
    const headerIdx = lines.indexOf(candidateHeader);

    const rows = [];
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const cells = split(lines[i]);
      if (cells.filter(Boolean).length < 2) continue;
      const rowData = {};
      headers.forEach((h, idx) => {
        rowData[h] = cells[idx]?.trim() ?? '';
      });
      rows.push(rowData);
    }

    if (rows.length > 0) return { headers, rows };
  }

  return null;
}

function tokenize(line) {
  return line.trim().split(/\s{2,}/).filter(Boolean);
}
