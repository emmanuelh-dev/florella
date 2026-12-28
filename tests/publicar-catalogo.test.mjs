import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularHuella, catalogoSospechoso, decidir } from '../scripts/publicar-catalogo.mjs';

const catalogo = (n, extra = {}) => ({ categories: [{ name: 'Coronas', products: Array.from({ length: n }, (_, i) => ({ id: i, images: [{ url: `foto-${i}` }], ...extra })) }] });

test('publica hasta que dos revisiones seguidas ven el mismo cambio', () => {
  assert.equal(decidir('a', 'a', {}), 'nada');
  assert.equal(decidir('b', 'a', { vista: 'a' }), 'esperar');
  assert.equal(decidir('c', 'a', { vista: 'b' }), 'esperar');
  assert.equal(decidir('c', 'a', { vista: 'c', intentos: 0 }), 'publicar');
  assert.equal(decidir('c', 'a', { vista: 'c', intentos: 2 }), 'nada');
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
