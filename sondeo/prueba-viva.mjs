// Prueba temporal: lee 1 página de venta y 1 de arriendo de una zona con el lector real y muestra solo conteos.
import { AGENTE, urlBusqueda, urlPagina, leerPagina, pareceBloqueo, slug, zonaReconocida } from "../js/fincaraiz.js";
for (const [op, zona] of [["venta", "Teusaquillo"], ["arriendo", "Castilla"]]) {
  const r = await fetch(urlPagina(urlBusqueda(op, slug(zona)), 1), { headers: { "User-Agent": AGENTE } });
  const html = await r.text();
  console.log(op, zona, "status", r.status, "bloqueo", pareceBloqueo(r.status, html));
  const p = leerPagina(html, { zona: slug(zona) });
  const campos = {};
  for (const a of p.avisos) for (const k of Object.keys(a)) campos[k] = (campos[k] || 0) + 1;
  console.log("  leidos", p.leidos, "utiles", p.avisos.length, "total", p.total, "paginas", p.paginas, "reconocida", zonaReconocida(p.lugar, zona));
  console.log("  campos", JSON.stringify(campos));
  const precios = p.avisos.map((a) => a.precio).sort((x, y) => x - y);
  console.log("  precio min/max (M)", Math.round(precios[0] / 1e6), Math.round(precios.at(-1) / 1e6), "op ok", p.avisos.every((a) => a.op === op));
  await new Promise((s) => setTimeout(s, 6000));
}
