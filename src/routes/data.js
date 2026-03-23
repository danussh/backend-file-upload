import { getAllData, getUploadById } from '../services/uploadService.js';

export default async function dataRoutes(fastify) {
  // GET /api/data — return all uploads with their extracted rows
  fastify.get(
    '/api/data',
    {
      schema: {
        response: {
          200: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              count: { type: 'number' },
              data: { type: 'array' },
            },
          },
        },
      },
    },
    async (_request, reply) => {
      const records = getAllData();
      return reply.send({
        success: true,
        count: records.length,
        data: records,
      });
    }
  );

  // GET /api/data/:id — return a single upload with its rows
  fastify.get(
    '/api/data/:id',
    {
      schema: {
        params: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
          },
          required: ['id'],
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const record = getUploadById(id);

      if (!record) {
        return reply.code(404).send({
          success: false,
          message: `No upload found with id ${id}.`,
        });
      }

      return reply.send({ success: true, data: record });
    }
  );
}
