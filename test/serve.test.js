import test from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { server } from '../tools/serve.js';

test('the server gives out the app and nothing else', { timeout: 10000 }, async (t) => {
  t.after(() => server.close());
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address();
  const ask = (path, host = 'localhost') =>
    new Promise((ok) => {
      const c = connect(port, '127.0.0.1', () => c.write(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`));
      let got = '';
      c.on('data', (d) => (got += d));
      c.on('close', () => ok(Number(got.split(' ')[1])));
    });
  assert.equal(await ask('/'), 200);
  assert.equal(await ask('/engine/engine.js'), 200);
  for (const bad of ['/package.json', '/docs/pm/README.md', '/app/../package.json', '/app/%2e%2e/package.json', '/app/..%2f..%2f..%2fetc/passwd', '/%', '/.venv/pyvenv.cfg', '/library/', '/tools/serve.js']) {
    assert.notEqual(await ask(bad), 200, bad);
  }
  assert.equal(await ask('/', 'evil.example'), 403);
});
