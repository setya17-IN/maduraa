import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

process.env.CLIENT_URL = 'https://allowed-a.example, https://allowed-b.example';
process.env.DATABASE_URL ??= 'postgresql://test:test@127.0.0.1:5432/test';
process.env.JWT_SECRET ??= 'cors-test-secret-at-least-32-characters-long';

const [{ default: app }, { default: pool }] = await Promise.all([
  import('../src/app.js'),
  import('../src/config/db.js'),
]);

let server;
let baseUrl;

beforeEach((t) => {
  t.mock.method(pool, 'query', async () => ({ rows: [{ '?column?': 1 }], rowCount: 1 }));
});

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1/dashboard/stats`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
  await pool.end();
});

const preflight = (origin) =>
  fetch(baseUrl, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });

describe('CORS origin whitelist', () => {
  it('allows each configured origin and required headers/methods', async () => {
    for (const origin of ['https://allowed-a.example', 'https://allowed-b.example']) {
      const response = await preflight(origin);
      assert.equal(response.status, 204);
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
      assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
      for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
        assert.match(response.headers.get('access-control-allow-methods'), new RegExp(method));
      }
      assert.match(response.headers.get('access-control-allow-headers'), /Authorization/i);
      assert.match(response.headers.get('access-control-allow-headers'), /Content-Type/i);
    }
  });

  it('does not return CORS headers for an origin outside the whitelist', async () => {
    const response = await preflight('https://not-allowed.example');
    assert.notEqual(response.status, 500);
    assert.equal(response.headers.has('access-control-allow-origin'), false);
  });

  it('continues to allow requests without an Origin header', async () => {
    const response = await fetch(baseUrl.replace('/dashboard/stats', '/health'));
    assert.equal(response.status, 200);
    assert.equal(response.headers.has('access-control-allow-origin'), false);
  });
});
