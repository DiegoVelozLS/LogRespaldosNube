import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from './app.ts';

const key = (letter: string) => `${letter.repeat(42)}A=`;
const API_KEY = 'x'.repeat(40);

test('API de peers', async (t) => {
  // WireGuard simulado: guarda los peers en memoria.
  const peers = new Map([[key('a'), '10.38.1.1/32'], [key('z'), '192.168.0.2/32']]);
  const app = createApp(
    { apiKey: API_KEY, wgInterface: 'Listosoft-VPN', ipPrefix: '10.38' },
    async (args) => {
      if (args[0] === 'show') {
        const lines = [...peers].map(([k, ip]) => `${k}\t(none)\t(none)\t${ip}\t0\t0\t0\toff`);
        return ['CLAVE-PRIVADA\tpub\t51820\toff', ...lines, ''].join('\n');
      }
      if (args.at(-1) === 'remove') peers.delete(args[3]);
      else peers.set(args[3], args[5]);
      return '';
    }
  );
  await new Promise<void>((done) => app.listen(0, '127.0.0.1', done));
  t.after(() => app.close());
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;

  const call = async (method: string, path: string, body?: object, apiKey = API_KEY) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'X-Agent-Key': apiKey },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, text: await res.text() };
  };

  await t.test('rechaza una clave incorrecta', async () => {
    assert.equal((await call('GET', '/status', undefined, 'otra')).status, 401);
  });

  await t.test('no expone la clave privada del servidor', async () => {
    const res = await call('GET', '/peers');
    assert.equal(res.status, 200);
    assert.ok(!res.text.includes('CLAVE-PRIVADA'));
  });

  await t.test('agrega un peer y repetirlo no cambia nada', async () => {
    const body = { publicKey: key('b'), ip: '10.38.2.9' };
    assert.equal((await call('POST', '/peers', body)).text, '{"added":true}');
    assert.equal((await call('POST', '/peers', body)).text, '{"added":false}');
    assert.equal(peers.get(key('b')), '10.38.2.9/32');
  });

  await t.test('no quita la IP a otro equipo', async () => {
    const res = await call('POST', '/peers', { publicKey: key('c'), ip: '10.38.1.1' });
    assert.equal(res.status, 409);
    assert.ok(!peers.has(key('c')));
  });

  await t.test('dos altas a la vez con la misma IP: solo entra una', async () => {
    const results = await Promise.all(
      ['d', 'e'].map((l) => call('POST', '/peers', { publicKey: key(l), ip: '10.38.3.1' }))
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  });

  await t.test('rechaza datos inválidos', async () => {
    for (const body of [
      { publicKey: 'mala', ip: '10.38.2.8' },
      { publicKey: key('f'), ip: '10.0.0.1' },
      { publicKey: key('f'), ip: '10.38.2.999' },
      { publicKey: key('f'), ip: '10.38.2.8/0' },
    ]) {
      assert.equal((await call('POST', '/peers', body)).status, 400);
    }
  });

  await t.test('quita solo equipos de su red', async () => {
    assert.equal((await call('DELETE', '/peers', { publicKey: key('a') })).text, '{"removed":true}');
    assert.equal((await call('DELETE', '/peers', { publicKey: key('z') })).status, 403);
    assert.ok(peers.has(key('z')));
  });
});
