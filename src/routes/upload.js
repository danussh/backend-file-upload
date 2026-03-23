import { extractTableFromPdf } from '../services/pdfParser.js';
import { saveUpload } from '../services/uploadService.js';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

export default async function uploadRoutes(fastify) {
  fastify.post(
    '/api/upload',
    {
      schema: {
        response: {
          200: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              message: { type: 'string' },
              data: {
                type: 'object',
                properties: {
                  uploadId: { type: 'number' },
                  originalName: { type: 'string' },
                  rowCount: { type: 'number' },
                  headers: { type: 'array', items: { type: 'string' } },
                  rows: { type: 'array' },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      // ── 1. Parse multipart ──────────────────────────────────────────────────
      const data = await request.file();

      if (!data) {
        return reply.code(400).send({
          success: false,
          message: 'No file uploaded. Send a PDF as multipart/form-data field "file".',
        });
      }

      // ── 2. Validate mime type ───────────────────────────────────────────────
      const allowedMimes = ['application/pdf', 'application/x-pdf'];
      if (!allowedMimes.includes(data.mimetype)) {
        return reply.code(415).send({
          success: false,
          message: `Unsupported file type "${data.mimetype}". Only PDF files are accepted.`,
        });
      }

      // ── 3. Read buffer & validate size ─────────────────────────────────────
      const chunks = [];
      for await (const chunk of data.file) {
        chunks.push(chunk);
      }
      const buffer = Buffer.concat(chunks);

      if (buffer.length === 0) {
        return reply.code(400).send({
          success: false,
          message: 'Uploaded file is empty.',
        });
      }

      if (buffer.length > MAX_FILE_SIZE) {
        return reply.code(413).send({
          success: false,
          message: `File too large. Maximum allowed size is ${MAX_FILE_SIZE / 1024 / 1024} MB.`,
        });
      }

      // ── 4. Extract table ────────────────────────────────────────────────────
      let extracted;
      try {
        extracted = await extractTableFromPdf(buffer);
      } catch (err) {
        request.log.error(err, 'PDF parsing failed');
        return reply.code(422).send({
          success: false,
          message: 'Could not parse PDF. Ensure the file contains readable, text-based content.',
        });
      }

      // null means the parser found no confident table structure
      if (extracted === null) {
        return reply.code(422).send({
          success: false,
          message:
            'No table detected in this PDF. The file must contain a structured table ' +
            'with clearly defined columns and at least 2 data rows.',
        });
      }

      const { headers, rows } = extracted;

      // ── 5. Persist to DB ────────────────────────────────────────────────────
      let record;
      try {
        record = saveUpload({
          filename: data.filename,
          originalName: data.filename,
          fileSize: buffer.length,
          headers,
          rows,
        });
      } catch (err) {
        request.log.error(err, 'DB write failed');
        return reply.code(500).send({
          success: false,
          message: 'Failed to store extracted data.',
        });
      }

      return reply.code(200).send({
        success: true,
        message: `Successfully extracted ${rows.length} rows from "${data.filename}".`,
        data: {
          uploadId: record.id,
          originalName: record.original_name,
          rowCount: record.row_count,
          headers,
          rows: record.rows,
        },
      });
    }
  );
}
