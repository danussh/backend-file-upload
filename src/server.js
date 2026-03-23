import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';

import { initDb, closeDb } from './db/database.js';
import healthRoutes from './routes/health.js';
import uploadRoutes from './routes/upload.js';
import dataRoutes from './routes/data.js';

const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || '0.0.0.0';

export async function buildApp(opts = {}) {
  const fastify = Fastify({
    logger: opts.logger ?? {
      transport: {
        target: 'pino-pretty',
        options: { colorize: true },
      },
    },
    ...opts,
  });

  // ── Plugins ────────────────────────────────────────────────────────────────
  await fastify.register(cors, {
    origin: process.env.CORS_ORIGIN || '*',
    methods: ['GET', 'POST', 'OPTIONS'],
  });

  await fastify.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024, // 10 MB hard cap at multipart level too
      files: 1,
    },
  });

  // ── Routes ─────────────────────────────────────────────────────────────────
  await fastify.register(healthRoutes);
  await fastify.register(uploadRoutes);
  await fastify.register(dataRoutes);

  // ── Global error handler ───────────────────────────────────────────────────
  fastify.setErrorHandler((error, request, reply) => {
    fastify.log.error(error);

    // Fastify validation errors
    if (error.validation) {
      return reply.code(400).send({
        success: false,
        message: 'Validation error',
        details: error.validation,
      });
    }

    // Multipart / file size errors
    if (error.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.code(413).send({
        success: false,
        message: 'File too large. Maximum allowed size is 10 MB.',
      });
    }

    return reply.code(error.statusCode || 500).send({
      success: false,
      message: error.message || 'Internal server error',
    });
  });

  // ── 404 handler ────────────────────────────────────────────────────────────
  fastify.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      success: false,
      message: `Route ${request.method} ${request.url} not found`,
    });
  });

  return fastify;
}

// ── Start server (only when run directly) ────────────────────────────────────
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const app = await buildApp();

  try {
    initDb();
    app.log.info('Database initialized');

    await app.listen({ port: Number(PORT), host: HOST });
    app.log.info(`Server running at http://localhost:${PORT}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }

  const shutdown = async (signal) => {
    app.log.info(`${signal} received — shutting down`);
    await app.close();
    closeDb();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
