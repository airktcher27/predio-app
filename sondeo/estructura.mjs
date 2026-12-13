// Muestra la forma de los datos de Fincaraíz (sin descripciones ni contactos) y las reglas de robots sobre paginación.
import { writeFile } from 'node:fs/promises';
const UA = 'rastreador-fase0 (uso personal; contacto en el repo)';
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const salida = {};
const rob = await (await fetch('https://www.fincaraiz.com.co/robots.txt', { headers: { 'User-Agent': UA } })).text();
salida.robots_reglas_comodin = rob.split(/\r?\n/).filter((l) => /^\s*(dis)?allow/i.test(l) && !/^\s*disallow:\s*\/\s*$/i.test(l)).slice(0, 80);
salida.robots_sitemaps = rob.split(/\r?\n/).filter((l) => /sitemap/i.test(l)).slice(0, 40);
const QUITAR = /description|phone|tel|email|owner|contact|user|client|seller|agent|whats|logo|images|img|files|youtube|tour3d|socialMedia/i;
function limpiar(o, prof = 0) {
  if (Array.isArray(o)) return o.slice(0, 3).map((x) => limpiar(x, prof + 1));
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).filter(([k]) => !QUITAR.test(k)).map(([k, v]) => [k, prof > 4 ? '…' : limpiar(v, prof + 1)]));
  if (typeof o === 'string' && o.length > 120) return o.slice(0, 120) + '…';
  return o;
}
async function pagina(ruta) {
  await pausa(8000);
  const r = await fetch('https://www.fincaraiz.com.co' + ruta, { headers: { 'User-Agent': UA, Accept: 'text/html' } });
  const t = await r.text();
  const m = t.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  const d = m ? JSON.parse(m[1]) : null;
  const fr = d?.props?.pageProps?.fetchResult;
  const enlacesPag = [...new Set([...t.matchAll(/href="([^"]*(?:pagina|page)[^"]*)"/gi)].map((x) => x[1]))].slice(0, 10);
  return {
    ruta, estado: r.status, url_final: r.url,
    pageProps_claves: d ? Object.keys(d.props.pageProps) : null,
    fetchResult_claves: fr ? Object.keys(fr) : null,
    searchFast_sin_data: fr?.searchFast ? limpiar(Object.fromEntries(Object.entries(fr.searchFast).filter(([k]) => k !== 'data'))) : null,
    query: d?.query, page: d?.page,
    ejemplos: (fr?.searchFast?.data || []).slice(0, 2).map((x) => limpiar(x)),
    enlaces_paginacion: enlacesPag,
  };
}
salida.p1 = await pagina('/venta/apartamentos/teusaquillo/bogota');
const sig = salida.p1.enlaces_paginacion.find((h) => /pagina2|page=2/i.test(h));
salida.p2 = sig ? await pagina(sig.replace(/^https?:\/\/[^/]+/, '')) : 'sin enlace a página 2';
salida.arriendo = await pagina('/arriendo/apartamentos/castilla/bogota');
salida.arriendo.ejemplos = salida.arriendo.ejemplos.slice(0, 1);
await writeFile('estructura.json', JSON.stringify(salida, null, 2));
