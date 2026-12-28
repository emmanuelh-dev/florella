# AGENTS.md — Florella

Tienda de florería **estática** (Astro, sin backend). Los pedidos se envían por WhatsApp.

## Comandos
| Comando | Qué hace |
| --- | --- |
| `bun run dev` | Servidor en http://localhost:4321 (en dev el catálogo no se cachea) |
| `bun run build` | Sincroniza respaldos y compila a `dist/` |
| `bun run sync` | Refresca `src/data/*.snapshot.json` desde la API de Mimir |
| `bun run test` | Pruebas (`node --test`) |
| `bun run preview` | Sirve `dist/` |

El dev server corre en segundo plano: se administra con `astro dev stop`, `astro dev status` y `astro dev logs`.

## Rutas
- `/` — florería general (catálogo Florella).
- `/solo-ofrendas` — catálogo funerario.
- `/solo-ofrendas/<categoria>` — categoría (generada en build).

## Datos: dos catálogos independientes
Definidos en `src/data/catalogo.js`, contra la API pública de Mimir:
- **Florella** → `cat_s0D5tDDUOIs7gwy4M8hJrqvYhoWs-syU` (inicio).
- **Solo Ofrendas** → `cat_hI3DcBZRTZld1yTUC27djSPfZp3hr2Ev` (orden: coronas → arreglos → canastillas).

**Actualizar precios/fotos:** se hace en el panel de Mimir y se publica solo (ver abajo). En dev se ve al refrescar. Los `*.snapshot.json` son solo respaldo si la API falla.

### Publicación automática
`deploy/florella-publicador.timer` ejecuta cada 5 min `scripts/publicar-catalogo.mjs` en una copia propia (`/var/lib/florella-publicador/sitio`). Compara datos y contenido de las fotos de ambos catálogos con `public/catalogo-version.json`; si dos revisiones seguidas ven el mismo cambio, compila, prueba, hace push a `main` y comprueba el sitio público. Si falla, o si desaparece más de la mitad de los productos, no publica y avisa por correo a `git config user.email`.

- Ver qué hizo: `journalctl -u florella-publicador.service`
- Publicar sin esperar: `systemctl start florella-publicador.service` (dos veces: la primera sólo detecta)
- Pausar: `systemctl stop florella-publicador.timer`
- Instalar: copiar `deploy/florella-publicador.*` a `/etc/systemd/system/`.

## Convenciones
- **Todo en componentes**: las páginas sólo arman piezas; si algo se repite, se extrae.
- Iconos: `<Icono nombre="heart" />` (sprite en `src/components/base/Iconos.astro`).

### Qué archivo tocar
| Cambio | Archivo |
| --- | --- |
| WhatsApp, teléfono, avisos y textos de entrega por negocio | `src/data/negocios.js` (el del carrito también en `public/scripts/config.js`) |
| Orden y nombres de las secciones del inicio | `src/pages/index.astro` |
| Tarjeta de producto | `src/components/ProductCard.astro` |
| Columnas y separación de tarjetas | `src/components/GridProductos.astro` |
| Título de sección | `src/components/SeccionProductos.astro` |
| Portada / botón principal | `src/components/Portada.astro` / `Boton.astro` |
| Barra de secciones | `src/components/BarraCategorias.astro` |
| Fotos y servicios de Eventos | `src/pages/eventos.astro` |
| Encabezado, franja, menú, carrito, ficha, contacto, pie | `src/components/base/` |
| SEO y orden general de la página | `src/layouts/Layout.astro` |
- Estilo con **Tailwind puro y esquinas rectas** (`rounded-none`); sin CSS propio ni `<style>`.
- Los iconos nuevos se toman de https://lucide.dev/icons
- Carrito/favoritos/pedido: `public/scripts/tienda.js` (localStorage + WhatsApp).

## SEO
- `title`/`description` por página; canonical, Open Graph, Twitter y JSON-LD en `Layout.astro`.
- `sitemap.xml` y `robots.txt` se generan en build (`src/pages/*.ts`).
- Dominio: variable **`SITE_URL`** (por defecto `https://florellaeventosydetalles.com.mx` en `astro.config.mjs`).

Documentación de Astro: https://docs.astro.build
