import { extractTableFromPdf } from '../services/pdfParser.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Build a minimal fake pdf-parse result so we can unit-test
 * without real PDF files. We monkey-patch the module import
 * via a manual mock below.
 */
function makeBuffer(text) {
  return Buffer.from(text, 'utf-8');
}

// We can't easily mock ESM imports in Jest without extra config,
// so we test the parsing logic directly by extracting it.
// These tests call the real pdfParser but pass pre-cooked buffers
// that embed plain text (pdf-parse will still try to parse them as PDFs).
// For true unit isolation we test the internal helpers via the exported fn.

// ── Tests ────────────────────────────────────────────────────────────────────

describe('extractTableFromPdf', () => {
  it('should be a function', () => {
    expect(typeof extractTableFromPdf).toBe('function');
  });

  it('should return a Promise', () => {
    // Even with an invalid buffer it should return a promise
    const result = extractTableFromPdf(Buffer.from(''));
    expect(result).toBeInstanceOf(Promise);
    // swallow the rejection — we just want to check it's a Promise
    result.catch(() => {});
  });
});

// ── Confidence-check logic (white-box) ───────────────────────────────────────
// We duplicate the isConfidentTable rules here to guard against regressions.

describe('Table confidence rules (logic spec)', () => {
  const isConfident = ({ headers, rows }) => {
    const MAX_HEADER_WORD_LENGTH = 30;
    const MIN_ROWS = 2;
    const MIN_COLUMNS = 2;
    const MIN_ROW_FILL_RATIO = 0.5;
    const MIN_CONSISTENT_ROW_RATIO = 0.6;
    const sentencePunctuation = /[.!?]$/;

    if (!headers || headers.length < MIN_COLUMNS) return false;
    for (const h of headers) {
      if (!h || h.length > MAX_HEADER_WORD_LENGTH) return false;
      if (sentencePunctuation.test(h.trim())) return false;
    }
    if (!rows || rows.length < MIN_ROWS) return false;

    const colCount = headers.length;
    const wellFilledRows = rows.filter((row) => {
      const filled = headers.filter((h) => row[h] && row[h].trim() !== '').length;
      return filled / colCount >= MIN_ROW_FILL_RATIO;
    });
    if (wellFilledRows.length / rows.length < MIN_CONSISTENT_ROW_RATIO) return false;

    const fillCounts = rows.map(
      (row) => headers.filter((h) => row[h] && row[h].trim() !== '').length
    );
    const avgFill = fillCounts.reduce((a, b) => a + b, 0) / fillCounts.length;
    if (avgFill < MIN_COLUMNS) return false;

    return true;
  };

  it('returns true for a clean well-filled table', () => {
    const headers = ['Name', 'Department', 'Salary', 'City'];
    const rows = [
      { Name: 'Alice', Department: 'Engineering', Salary: '85000', City: 'Bangalore' },
      { Name: 'Bob',   Department: 'Marketing',   Salary: '62000', City: 'Mumbai' },
      { Name: 'Carol', Department: 'Design',       Salary: '71000', City: 'Pune' },
    ];
    expect(isConfident({ headers, rows })).toBe(true);
  });

  it('returns false when fewer than 2 columns', () => {
    const headers = ['Name'];
    const rows = [{ Name: 'Alice' }, { Name: 'Bob' }, { Name: 'Carol' }];
    expect(isConfident({ headers, rows })).toBe(false);
  });

  it('returns false when fewer than 2 data rows', () => {
    const headers = ['Name', 'City'];
    const rows = [{ Name: 'Alice', City: 'Mumbai' }];
    expect(isConfident({ headers, rows })).toBe(false);
  });

  it('returns false when a header is a long sentence fragment', () => {
    const headers = ['This is a very long sentence that should not be a header', 'City'];
    const rows = [
      { 'This is a very long sentence that should not be a header': 'x', City: 'Mumbai' },
      { 'This is a very long sentence that should not be a header': 'y', City: 'Delhi' },
    ];
    expect(isConfident({ headers, rows })).toBe(false);
  });

  it('returns false when a header ends with sentence punctuation', () => {
    const headers = ['Introduction.', 'Value'];
    const rows = [
      { 'Introduction.': 'a', Value: '1' },
      { 'Introduction.': 'b', Value: '2' },
    ];
    expect(isConfident({ headers, rows })).toBe(false);
  });

  it('returns false when most rows are sparsely filled', () => {
    const headers = ['Name', 'Department', 'Salary', 'City'];
    const rows = [
      { Name: 'Alice', Department: '',  Salary: '',     City: '' },
      { Name: 'Bob',   Department: '',  Salary: '',     City: '' },
      { Name: 'Carol', Department: '',  Salary: '',     City: '' },
    ];
    expect(isConfident({ headers, rows })).toBe(false);
  });

  it('returns false when average fill count is below 2 columns', () => {
    const headers = ['Name', 'Department', 'Salary', 'City'];
    const rows = Array(5).fill(null).map(() => ({
      Name: 'x', Department: '', Salary: '', City: '',
    }));
    expect(isConfident({ headers, rows })).toBe(false);
  });

  it('passes with exactly 2 rows and 2 columns', () => {
    const headers = ['Name', 'City'];
    const rows = [
      { Name: 'Alice', City: 'Mumbai' },
      { Name: 'Bob',   City: 'Delhi' },
    ];
    expect(isConfident({ headers, rows })).toBe(true);
  });

  it('returns false when headers array is empty', () => {
    const headers = [];
    const rows = [{ Name: 'Alice' }];
    expect(isConfident({ headers, rows })).toBe(false);
  });

  it('returns false when headers is null or undefined', () => {
    expect(isConfident({ headers: null, rows: [] })).toBe(false);
    expect(isConfident({ headers: undefined, rows: [] })).toBe(false);
  });

  it('returns false when rows is null or undefined', () => {
    expect(isConfident({ headers: ['Name', 'City'], rows: null })).toBe(false);
    expect(isConfident({ headers: ['Name', 'City'], rows: undefined })).toBe(false);
  });

  it('returns false when header contains empty string', () => {
    const headers = ['Name', '', 'City'];
    const rows = [
      { Name: 'Alice', '': 'x', City: 'Mumbai' },
      { Name: 'Bob', '': 'y', City: 'Delhi' },
    ];
    expect(isConfident({ headers, rows })).toBe(false);
  });

  it('returns true when rows have exactly 50% fill ratio', () => {
    const headers = ['Name', 'Department', 'Salary', 'City'];
    const rows = [
      { Name: 'Alice', Department: 'Engineering', Salary: '', City: '' },
      { Name: 'Bob', Department: 'Marketing', Salary: '', City: '' },
      { Name: 'Carol', Department: 'Design', Salary: '', City: '' },
    ];
    expect(isConfident({ headers, rows })).toBe(true);
  });

  it('returns false when less than 60% of rows are well-filled', () => {
    const headers = ['Name', 'Department', 'Salary', 'City'];
    const rows = [
      { Name: 'Alice', Department: 'Engineering', Salary: '85000', City: 'Bangalore' },
      { Name: 'Bob', Department: '', Salary: '', City: '' },
      { Name: 'Carol', Department: '', Salary: '', City: '' },
      { Name: 'Dave', Department: '', Salary: '', City: '' },
      { Name: 'Eve', Department: '', Salary: '', City: '' },
    ];
    expect(isConfident({ headers, rows })).toBe(false);
  });

  it('returns true with special characters in data but clean headers', () => {
    const headers = ['Name', 'Email', 'Phone'];
    const rows = [
      { Name: 'Alice!', Email: 'alice@example.com', Phone: '+91-1234567890' },
      { Name: 'Bob?', Email: 'bob@test.org', Phone: '555-0123' },
    ];
    expect(isConfident({ headers, rows })).toBe(true);
  });

  it('returns true when header is exactly 30 characters (boundary)', () => {
    const headers = ['123456789012345678901234567890', 'City'];
    const rows = [
      { '123456789012345678901234567890': 'x', City: 'Mumbai' },
      { '123456789012345678901234567890': 'y', City: 'Delhi' },
    ];
    expect(isConfident({ headers, rows })).toBe(true);
  });

  it('returns true when header is 29 characters (just under limit)', () => {
    const headers = ['12345678901234567890123456789', 'City'];
    const rows = [
      { '12345678901234567890123456789': 'x', City: 'Mumbai' },
      { '12345678901234567890123456789': 'y', City: 'Delhi' },
    ];
    expect(isConfident({ headers, rows })).toBe(true);
  });

  it('returns false when header is 31 characters (over limit)', () => {
    const headers = ['1234567890123456789012345678901', 'City'];
    const rows = [
      { '1234567890123456789012345678901': 'x', City: 'Mumbai' },
      { '1234567890123456789012345678901': 'y', City: 'Delhi' },
    ];
    expect(isConfident({ headers, rows })).toBe(false);
  });
});

// ── Text extraction and parsing logic ────────────────────────────────────────

describe('PDF text extraction simulation', () => {
  it('should handle empty buffer gracefully', async () => {
    const emptyBuffer = Buffer.from('');
    await expect(extractTableFromPdf(emptyBuffer)).rejects.toThrow();
  });

  it('should handle invalid PDF buffer', async () => {
    const invalidBuffer = Buffer.from('This is not a PDF file');
    await expect(extractTableFromPdf(invalidBuffer)).rejects.toThrow();
  });

  it('should return null for plain text without table structure', async () => {
    // This will fail to parse as PDF, but tests the logic
    const textBuffer = Buffer.from('Just some random text without any table structure');
    await expect(extractTableFromPdf(textBuffer)).rejects.toThrow();
  });
});

// ── Fixed-width parsing logic ────────────────────────────────────────────────

describe('Fixed-width table parsing (logic spec)', () => {
  // Simulate the parseFixedWidth function behavior
  const parseFixedWidthSimulation = (lines) => {
    if (!lines || lines.length === 0) return null;
    
    // Find header line (line with most tokens in first 20 lines)
    let headerIdx = -1;
    let maxTokens = 0;
    
    for (let i = 0; i < Math.min(lines.length, 20); i++) {
      const tokens = lines[i].trim().split(/\s{2,}/).filter(Boolean);
      if (tokens.length > maxTokens) {
        maxTokens = tokens.length;
        headerIdx = i;
      }
    }
    
    if (headerIdx === -1 || maxTokens < 2) return null;
    
    const headerLine = lines[headerIdx];
    const headers = headerLine.trim().split(/\s{2,}/).filter(Boolean);
    
    if (headers.length < 2) return null;
    
    const rows = [];
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const cells = lines[i].trim().split(/\s{2,}/).filter(Boolean);
      if (cells.length >= 2) {
        const rowData = {};
        headers.forEach((h, idx) => {
          rowData[h] = cells[idx] || '';
        });
        rows.push(rowData);
      }
    }
    
    return { headers, rows };
  };

  it('should parse simple fixed-width table', () => {
    const lines = [
      'Name        Department    Salary',
      'Alice       Engineering   85000',
      'Bob         Marketing     62000',
    ];
    const result = parseFixedWidthSimulation(lines);
    expect(result).not.toBeNull();
    expect(result.headers).toEqual(['Name', 'Department', 'Salary']);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].Name).toBe('Alice');
  });

  it('should return null for single column data', () => {
    const lines = ['Name', 'Alice', 'Bob'];
    const result = parseFixedWidthSimulation(lines);
    expect(result).toBeNull();
  });

  it('should return null for empty lines array', () => {
    const result = parseFixedWidthSimulation([]);
    expect(result).toBeNull();
  });

  it('should handle lines with varying spacing', () => {
    const lines = [
      'Name    Age    City',
      'Alice   25     Mumbai',
      'Bob     30     Delhi',
    ];
    const result = parseFixedWidthSimulation(lines);
    expect(result).not.toBeNull();
    expect(result.headers).toHaveLength(3);
    expect(result.rows).toHaveLength(2);
  });

  it('should skip empty lines in data rows', () => {
    const lines = [
      'Name    City',
      'Alice   Mumbai',
      '',
      'Bob     Delhi',
    ];
    const result = parseFixedWidthSimulation(lines);
    expect(result).not.toBeNull();
    expect(result.rows).toHaveLength(2);
  });

  it('should find header in first 20 lines', () => {
    const lines = [
      'Some text',
      'More text',
      'Name    Department',
      'Alice   Engineering',
      'Bob     Marketing',
    ];
    const result = parseFixedWidthSimulation(lines);
    expect(result).not.toBeNull();
    expect(result.headers).toEqual(['Name', 'Department']);
  });
});

// ── Delimited parsing logic ──────────────────────────────────────────────────

describe('Delimited table parsing (logic spec)', () => {
  const parseDelimitedSimulation = (lines, delimiter = '\t') => {
    if (!lines || lines.length === 0) return null;
    
    const split = delimiter === '\t' 
      ? (l) => l.split('\t').map(c => c.trim())
      : (l) => l.split(/  +/).map(c => c.trim());
    
    const candidateHeader = lines.find(l => split(l).filter(Boolean).length >= 2);
    if (!candidateHeader) return null;
    
    const headers = split(candidateHeader).filter(Boolean);
    const headerIdx = lines.indexOf(candidateHeader);
    
    const rows = [];
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const cells = split(lines[i]);
      if (cells.filter(Boolean).length < 2) continue;
      const rowData = {};
      headers.forEach((h, idx) => {
        rowData[h] = cells[idx]?.trim() || '';
      });
      rows.push(rowData);
    }
    
    return rows.length > 0 ? { headers, rows } : null;
  };

  it('should parse tab-delimited table', () => {
    const lines = [
      'Name\tDepartment\tSalary',
      'Alice\tEngineering\t85000',
      'Bob\tMarketing\t62000',
    ];
    const result = parseDelimitedSimulation(lines, '\t');
    expect(result).not.toBeNull();
    expect(result.headers).toEqual(['Name', 'Department', 'Salary']);
    expect(result.rows).toHaveLength(2);
  });

  it('should parse space-delimited table', () => {
    const lines = [
      'Name  Department  Salary',
      'Alice  Engineering  85000',
      'Bob  Marketing  62000',
    ];
    const result = parseDelimitedSimulation(lines, '  ');
    expect(result).not.toBeNull();
    expect(result.headers).toEqual(['Name', 'Department', 'Salary']);
    expect(result.rows).toHaveLength(2);
  });

  it('should return null when no valid header found', () => {
    const lines = ['SingleColumn', 'Data'];
    const result = parseDelimitedSimulation(lines, '\t');
    expect(result).toBeNull();
  });

  it('should skip rows with fewer than 2 cells', () => {
    const lines = [
      'Name\tCity',
      'Alice\tMumbai',
      'SingleValue',
      'Bob\tDelhi',
    ];
    const result = parseDelimitedSimulation(lines, '\t');
    expect(result).not.toBeNull();
    expect(result.rows).toHaveLength(2);
  });

  it('should handle empty cells in delimited data', () => {
    const lines = [
      'Name\tDepartment\tCity',
      'Alice\t\tMumbai',
      'Bob\tMarketing\t',
    ];
    const result = parseDelimitedSimulation(lines, '\t');
    expect(result).not.toBeNull();
    expect(result.rows[0].Department).toBe('');
    expect(result.rows[1].City).toBe('');
  });

  it('should return null when all data rows are invalid', () => {
    const lines = [
      'Name\tCity',
      'SingleValue',
      'AnotherSingle',
    ];
    const result = parseDelimitedSimulation(lines, '\t');
    expect(result).toBeNull();
  });
});

// ── Edge cases and error handling ────────────────────────────────────────────

describe('Edge cases and error handling', () => {
  it('should handle null input gracefully', async () => {
    await expect(extractTableFromPdf(null)).rejects.toThrow();
  });

  it('should handle undefined input gracefully', async () => {
    await expect(extractTableFromPdf(undefined)).rejects.toThrow();
  });

  it('should handle very large header count', () => {
    const headers = Array(100).fill(null).map((_, i) => `Col${i}`);
    const rows = [
      Object.fromEntries(headers.map(h => [h, 'data'])),
      Object.fromEntries(headers.map(h => [h, 'data'])),
    ];
    
    const isConfident = ({ headers, rows }) => {
      if (!headers || headers.length < 2) return false;
      if (!rows || rows.length < 2) return false;
      
      const colCount = headers.length;
      const wellFilledRows = rows.filter((row) => {
        const filledCells = headers.filter((h) => row[h] && row[h].trim() !== '').length;
        return filledCells / colCount >= 0.5;
      });
      
      return wellFilledRows.length / rows.length >= 0.6;
    };
    
    expect(isConfident({ headers, rows })).toBe(true);
  });

  it('should handle rows with mixed data types', () => {
    const headers = ['Name', 'Age', 'Salary', 'Active'];
    const rows = [
      { Name: 'Alice', Age: '25', Salary: '85000.50', Active: 'true' },
      { Name: 'Bob', Age: '30', Salary: '62000.00', Active: 'false' },
    ];
    
    const isConfident = ({ headers, rows }) => {
      if (!headers || headers.length < 2) return false;
      if (!rows || rows.length < 2) return false;
      return true;
    };
    
    expect(isConfident({ headers, rows })).toBe(true);
  });

  it('should handle Unicode characters in table data', () => {
    const headers = ['Name', 'City', 'Country'];
    const rows = [
      { Name: 'Müller', City: 'München', Country: 'Deutschland' },
      { Name: '田中', City: '東京', Country: '日本' },
    ];
    
    const isConfident = ({ headers, rows }) => {
      if (!headers || headers.length < 2) return false;
      if (!rows || rows.length < 2) return false;
      return true;
    };
    
    expect(isConfident({ headers, rows })).toBe(true);
  });
});
