import { expect, test } from 'vitest';
import { buildApp } from './app.js';
import { z } from 'zod';

test('erros de rota, JSON e validação são exibidos em português', async () => {
  const app = buildApp('http://localhost:5173');
  app.post('/validation-test', async (request) =>
    z.object({ count: z.number().min(1) }).parse(request.body),
  );
  try {
    const missing = await app.inject({ method: 'GET', url: '/missing' });
    expect(missing.json()).toEqual({ error: 'Endereço não encontrado.' });
    const malformed = await app.inject({
      method: 'POST',
      url: '/validation-test',
      headers: { 'content-type': 'application/json' },
      payload: '{',
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json()).toEqual({
      error: 'Requisição inválida. Confira os dados enviados.',
    });
    const invalid = await app.inject({
      method: 'POST',
      url: '/validation-test',
      payload: { count: 0 },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error).not.toMatch(/Too small|Invalid input/);
    expect(invalid.json().error).toContain('count:');
  } finally {
    await app.close();
  }
});
test('health e CORS para o frontend', async () => {
  const app = buildApp('http://localhost:5173');
  try {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { origin: 'http://localhost:5173' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    expect(response.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173',
    );
    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/sessions/1/sets/1',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'content-type',
      },
    });
    expect(preflight.headers['access-control-allow-methods']).toContain(
      'PATCH',
    );
    expect(
      (await app.inject({ method: 'GET', url: '/missing' })).statusCode,
    ).toBe(404);
  } finally {
    await app.close();
  }
});

test('CORS aceita os dois endereços do Vite apenas quando habilitados para uso local', async () => {
  const local = buildApp('http://localhost:5173', false, {
    allowLocalViteOrigins: true,
  });
  const restricted = buildApp('http://localhost:5173');
  const preflight = (app: typeof local, origin: string) =>
    app.inject({
      method: 'OPTIONS',
      url: '/api/v1/auth/me',
      headers: {
        origin,
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'authorization',
      },
    });
  try {
    for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5173']) {
      expect(
        (await preflight(local, origin)).headers['access-control-allow-origin'],
      ).toBe(origin);
    }
    expect(
      (await preflight(restricted, 'http://127.0.0.1:5173')).headers[
        'access-control-allow-origin'
      ],
    ).toBeUndefined();
    expect(
      (await preflight(local, 'https://example.invalid')).headers[
        'access-control-allow-origin'
      ],
    ).toBeUndefined();
    const patch = (origin: string) =>
      local.inject({
        method: 'PATCH',
        url: '/api/v1/auth/me',
        headers: { origin },
      });
    expect((await patch('http://127.0.0.1:5173')).statusCode).toBe(401);
    expect((await patch('https://example.invalid')).statusCode).toBe(403);
  } finally {
    await Promise.all([local.close(), restricted.close()]);
  }
});
