import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calcularHuella, catalogoSospechoso, esperarCalma, reintentar } from '../scripts/publicar-catalogo.mjs';

const catalogo = (n, extra = {}) => ({ categories: [{ name: 'Coronas', products: Array.from({ length: n }, (_, i) => ({ id: i, images: [{ url: `foto-${i}` }], ...extra })) }] });

test('espera a que pasen los avisos y los da por atendidos', async () => {
  const aviso = join(mkdtempSync(join(tmpdir(), 'aviso-')), 'pendiente');
  await esperarCalma(aviso, 60_000); // sin aviso no espera
  writeFileSync(aviso, '');
  const inicio = Date.now();
  setTimeout(() => utimesSync(aviso, new Date(), new Date()), 100); // llega otro cambio
  await esperarCalma(aviso, 200);
  assert.ok(Date.now() - inicio >= 280);
  assert.equal(existsSync(aviso), false);
});

test('reintenta los fallos pasajeros, pero no los definitivos', async () => {
  let veces = 0;
  assert.equal(await reintentar(3, 1, async () => { veces += 1; if (veces < 3) throw new Error('HTTP 500'); return 'ok'; }), 'ok');
  veces = 0;
  await assert.rejects(reintentar(3, 1, async () => { veces += 1; throw new Error('HTTP 500'); }));
  assert.equal(veces, 3);
  veces = 0;
  await assert.rejects(reintentar(3, 1, async () => { veces += 1; throw Object.assign(new Error('Cloudflare'), { definitivo: true }); }));
  assert.equal(veces, 1);
});

test('el receptor sólo deja pendiente un aviso con firma válida', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'receptor-'));
  writeFileSync(join(dir, 'claves'), 'clave-florella\nclave-ofrendas\n');
  const socket = join(dir, 'avisos.sock');
  // systemd entrega el socket abierto como descriptor 3: aquí lo hace Python.
  const lanzador = `import os,socket,sys
s=socket.socket(socket.AF_UNIX); s.bind(sys.argv[1]); s.listen(); os.dup2(s.fileno(),3); os.set_inheritable(3,True); print("listo",flush=True)
os.execv(sys.executable,[sys.executable,"-I",sys.argv[2]])`;
  const proceso = spawn('python3', ['-c', lanzador, socket, 'scripts/recibir-avisos.py'], { env: { ...process.env, CREDENTIALS_DIRECTORY: dir, STATE_DIRECTORY: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await once(proceso.stdout, 'data');
    const enviar = (cuerpo, clave) => new Promise((listo, fallo) => {
      const req = request({ socketPath: socket, method: 'POST', path: '/', headers: { 'Content-Length': Buffer.byteLength(cuerpo), 'X-Bx-Signature': `sha256=${createHmac('sha256', clave).update(cuerpo).digest('hex')}` } }, (res) => { res.resume(); listo(res.statusCode); });
      req.on('error', fallo).end(cuerpo);
    });
    assert.equal(await enviar('{"event":"product.updated"}', 'otra'), 401);
    assert.equal(existsSync(join(dir, 'pendiente')), false);
    assert.equal(await enviar('{"event":"product.updated"}', 'clave-ofrendas'), 204);
    assert.equal(existsSync(join(dir, 'pendiente')), true);
  } finally {
    proceso.kill();
  }
});

test('la huella cambia con precio, sección o foto reemplazada en la misma dirección', async () => {
  const foto = (texto) => async () => Buffer.from(texto);
  const base = await calcularHuella([catalogo(2)], foto('vieja'));
  assert.equal(await calcularHuella([catalogo(2)], foto('vieja')), base);
  assert.notEqual(await calcularHuella([catalogo(2)], foto('nueva')), base);
  assert.notEqual(await calcularHuella([catalogo(2, { price: '10' })], foto('vieja')), base);
  const movido = catalogo(2);
  movido.categories.push({ name: 'Ofrenda', products: [movido.categories[0].products.pop()] });
  assert.notEqual(await calcularHuella([movido], foto('vieja')), base);
});

test('una foto que no se puede leer detiene la revisión', async () => {
  await assert.rejects(calcularHuella([catalogo(1)], async () => { throw new Error('HTTP 500'); }));
});

test('no publica un catálogo vacío o reducido a menos de la mitad', () => {
  assert.equal(catalogoSospechoso(catalogo(10), catalogo(0)), true);
  assert.equal(catalogoSospechoso(catalogo(10), catalogo(4)), true);
  assert.equal(catalogoSospechoso(catalogo(10), catalogo(9)), false);
});
