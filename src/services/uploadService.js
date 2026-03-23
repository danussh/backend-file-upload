import { getDb } from '../db/database.js';

/**
 * Saves an upload record + all extracted rows in a single transaction.
 * Returns the newly created upload record with its rows.
 */
export function saveUpload({ filename, originalName, fileSize, headers, rows }) {
  const db = getDb();

  const insertUpload = db.prepare(`
    INSERT INTO uploads (filename, original_name, file_size, row_count)
    VALUES (@filename, @originalName, @fileSize, @rowCount)
  `);

  const insertRow = db.prepare(`
    INSERT INTO extracted_rows (upload_id, row_index, data)
    VALUES (@uploadId, @rowIndex, @data)
  `);

  const runTransaction = db.transaction(() => {
    const { lastInsertRowid: uploadId } = insertUpload.run({
      filename,
      originalName,
      fileSize,
      rowCount: rows.length,
    });

    for (let i = 0; i < rows.length; i++) {
      insertRow.run({
        uploadId,
        rowIndex: i,
        data: JSON.stringify(rows[i]),
      });
    }

    return uploadId;
  });

  const uploadId = runTransaction();
  return getUploadById(uploadId);
}

/**
 * Fetch a single upload with its rows.
 */
export function getUploadById(id) {
  const db = getDb();

  const upload = db
    .prepare('SELECT * FROM uploads WHERE id = ?')
    .get(id);

  if (!upload) return null;

  const rows = db
    .prepare(
      'SELECT row_index, data FROM extracted_rows WHERE upload_id = ? ORDER BY row_index'
    )
    .all(id)
    .map((r) => JSON.parse(r.data));

  return { ...upload, rows };
}

/**
 * Fetch all uploads with their rows.
 * For large datasets you'd paginate; for this challenge we return all.
 */
export function getAllData() {
  const db = getDb();

  const uploads = db
    .prepare('SELECT * FROM uploads ORDER BY uploaded_at DESC')
    .all();

  return uploads.map((upload) => {
    const rows = db
      .prepare(
        'SELECT row_index, data FROM extracted_rows WHERE upload_id = ? ORDER BY row_index'
      )
      .all(upload.id)
      .map((r) => JSON.parse(r.data));

    return { ...upload, rows };
  });
}
