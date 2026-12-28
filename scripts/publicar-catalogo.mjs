// Publica el sitio cuando cambia el catalogo en Mimir. Lo ejecuta cada cinco
// minutos deploy/florella-publicador.timer, en una copia propia del repositorio.
//
// Publica solo si dos revisiones seguidas ven el mismo cambio, compila y prueba
// antes del push, y comprueba que el sitio publico quede con esa version.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API = process.env.PUBLICADOR_API || 'https://mimir.bysmax.com/public/catalog';
const SITIO = process.env.PUBLICADOR_SITIO || 'https://florella.bysmax.com';
const ESPERA_MS = Number(process.env.PUBLICADOR_ESPERA_MS || 10 * 60_000);
const ESTADO = join(process.env.STATE_DIRECTORY || '.', 'estado.json');
const VERSION = 'public/catalogo-version.json';
const CATALOGOS = {
  'src/data/florella.snapshot.json': 'cat_s0D5tDDUOIs7gwy4M8hJrqvYhoWs-syU',
  'src/data/solo-ofrendas.snapshot.json': 'cat_hI3DcBZRTZld1yTUC27djSPfZp3hr2Ev',
};
const INTENTOS = 2;
const FALLOS_PARA_AVISAR = 6;

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const correr = (cmd, ...args) => execFileSync(cmd, args, { cwd: raiz, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
const leerJSON = (archivo, defecto) => { try { return JSON.parse(readFileSync(archivo, 'utf8')); } catch { return defecto; } };
const productos = (catalogo) => (catalogo.categories || []).flatMap((cat) => cat.products || []);

/** Un catalogo vacio o con menos de la mitad de productos parece un error. */
export function catalogoSospechoso(antes, ahora) {
  const total = productos(ahora).length;
  return total === 0 || total < productos(antes).length / 2;
}

/** Decide que hacer con la version vista: nada, esperar a que se estabilice o publicar. */
export function decidir(huella, publicada, estado) {
  if (huella === publicada) return 'nada';
  if (estado.vista !== huella) return 'esperar';
  return (estado.intentos || 0) >= INTENTOS ? 'nada' : 'publicar';
}

/** Mimir conserva la direccion de una foto reemplazada: la huella usa su contenido. */
export async function calcularHuella(catalogos, descargar) {
  const urls = [...new Set(catalogos.flatMap(productos).flatMap((p) => p.images || []).map((img) => img.url))].sort();
  const fotos = {};
  const cola = [...urls];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let url = cola.shift(); url; url = cola.shift()) {
      fotos[url] = createHash('sha256').update(await descargar(url)).digest('hex');
    }
  }));
  return createHash('sha256').update(JSON.stringify([catalogos, urls.map((url) => fotos[url])])).digest('hex').slice(0, 16);
}

async function pedir(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: 'no-store' });
  if (!res.ok) throw new Error(`${url} respondio HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

function avisar(asunto, detalle) {
  console.error(`AVISO: ${asunto}\n${detalle}`);
  try {
    const correo = process.env.PUBLICADOR_CORREO || correr('git', 'config', 'user.email').trim();
    const codificado = Buffer.from(`Florella: ${asunto}`).toString('base64');
    execFileSync(process.env.PUBLICADOR_SENDMAIL || '/usr/sbin/sendmail', ['-t'], {
      input: `To: ${correo}\nSubject: =?UTF-8?B?${codificado}?=\nContent-Type: text/plain; charset=utf-8\n\n${detalle}\n`,
    });
  } catch (err) {
    console.error(`No se pudo enviar el aviso: ${err.message}`);
  }
}

async function publicadoEnSitio(huella) {
  const limite = Date.now() + ESPERA_MS;
  do {
    try {
      const version = JSON.parse(await pedir(`${SITIO}/catalogo-version.json?t=${Date.now()}`));
      if (version.huella === huella) return true;
    } catch { /* La version anterior del sitio sigue publicada. */ }
    await new Promise((listo) => setTimeout(listo, Math.min(15_000, ESPERA_MS)));
  } while (Date.now() < limite);
  return false;
}

function instalarDependencias() {
  const huella = createHash('sha256').update(readFileSync(join(raiz, 'package-lock.json'))).digest('hex');
  const marca = join(raiz, 'node_modules/.publicador');
  if (existsSync(marca) && readFileSync(marca, 'utf8') === huella) return;
  correr('npm', 'ci', '--no-audit', '--no-fund');
  writeFileSync(marca, huella);
}

async function publicar(huella, catalogos) {
  Object.keys(CATALOGOS).forEach((archivo, i) => writeFileSync(join(raiz, archivo), JSON.stringify(catalogos[i])));
  writeFileSync(join(raiz, VERSION), `${JSON.stringify({ huella })}\n`);
  instalarDependencias();
  correr('npm', 'test');
  correr('npx', 'astro', 'build');
  correr('npm', 'run', 'test:build');
  correr('git', 'add', VERSION, ...Object.keys(CATALOGOS));
  correr('git', 'commit', '-m', 'chore: publicar cambios del catalogo', '-m', `Publicacion automatica desde Mimir, version ${huella}.`);
  correr('git', 'push', 'origin', 'HEAD:main');
  if (await publicadoEnSitio(huella)) return;
  // Cloudflare falla a veces con el mismo codigo: se repite una sola vez.
  console.log('El sitio no se actualizo; se repite la compilacion en Cloudflare.');
  correr('git', 'pull', '--ff-only', 'origin', 'main');
  correr('git', 'commit', '--allow-empty', '-m', 'chore: reintentar la publicacion del catalogo');
  correr('git', 'push', 'origin', 'HEAD:main');
  if (!await publicadoEnSitio(huella)) {
    // Ya consta como publicado en Git: no habra otro intento, asi que se avisa ahora.
    throw Object.assign(new Error('Los cambios ya están en GitHub, pero Cloudflare no los publicó. Revisa la compilación del proyecto «florella» en Cloudflare.'), { definitivo: true });
  }
}

async function revisar() {
  const estado = leerJSON(ESTADO, {});
  const guardar = () => writeFileSync(ESTADO, JSON.stringify(estado));
  let catalogos, huella;
  try {
    correr('git', 'fetch', '-q', 'origin', 'main');
    correr('git', 'reset', '-q', '--hard', 'origin/main');
    catalogos = await Promise.all(Object.values(CATALOGOS).map(async (id) => JSON.parse(await pedir(`${API}/${id}`))));
    huella = await calcularHuella(catalogos, pedir);
    estado.fallos = 0;
  } catch (err) {
    estado.fallos = (estado.fallos || 0) + 1;
    guardar();
    console.error(`No se pudo revisar el catalogo (${estado.fallos}): ${err.message}`);
    if (estado.fallos === FALLOS_PARA_AVISAR) avisar('no se pueden revisar los cambios del catálogo', `Lleva media hora fallando. El sitio sigue con su última versión.\n\n${err.message}`);
    return;
  }

  const accion = decidir(huella, leerJSON(join(raiz, VERSION), {}).huella, estado);
  if (estado.vista !== huella) Object.assign(estado, { vista: huella, intentos: 0 });
  if (accion === 'publicar') estado.intentos += 1;
  guardar();
  if (accion !== 'publicar') {
    if (accion === 'esperar') console.log(`Cambio ${huella} detectado; se publica si sigue igual en la proxima revision.`);
    return;
  }

  try {
    Object.keys(CATALOGOS).forEach((archivo, i) => {
      if (catalogoSospechoso(leerJSON(join(raiz, archivo), {}), catalogos[i])) {
        estado.intentos = INTENTOS;
        throw new Error(`Desapareció más de la mitad de los productos de ${archivo}. Si es a propósito, publícalo a mano.`);
      }
    });
    await publicar(huella, catalogos);
    console.log(`Publicado y comprobado: ${huella}`);
  } catch (err) {
    guardar();
    const detalle = [err.message, err.stdout, err.stderr].filter(Boolean).join('\n').slice(-3000);
    console.error(detalle);
    if (err.definitivo || estado.intentos >= INTENTOS) avisar('no se publicaron los cambios del catálogo', `El sitio sigue con su versión anterior.\n\n${detalle}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await revisar();
