// Predio · revisor. Lo corre GitHub Actions cada lunes a las 5:23 a. m. de Bogotá (y con «Buscar ahora»).
//
// 1. Baja tus datos cifrados de predio-datos y los descifra con la contraseña (secreto PREDIO_CLAVE).
// 2. Lee despacio las búsquedas de apartamentos en venta y arriendo de Fincaraíz para cada zona, si su
//    robots.txt lo permite. Una página cada 6 s, y cada zona como mucho una vez cada 3 días aunque
//    toques «Buscar ahora». Si Fincaraíz bloquea (captcha, «acceso denegado»), para y te avisa: no insiste.
// 3. Guarda de cada aviso solo lo del inmueble y su historial de precio. Nunca la descripción, la
//    dirección ni datos de quien publica.
// 4. Compara cada apartamento con sus parecidos (js/puntaje.js), consulta en Catastro el valor de
//    referencia del suelo de la manzana de las mejores ofertas y te avisa por ntfy de las nuevas.
//
// Este repositorio puede ser público: el registro de cada ejecución lo puede ver cualquiera, así que
// aquí nunca se imprimen zonas, precios ni enlaces; solo cuántas páginas y avisos se leyeron.
import { pathToFileURL } from "node:url";
import { createGithub } from "../js/comun/github.js";
import { runSync, CAP_GZ } from "../js/comun/sync.js";
import { estable } from "../js/comun/documento.js";
import { sin } from "../js/registros.js";
import { parsearRobots, permitido } from "../js/robots.js";
import { SITIO, AGENTE, slug, urlBusqueda, urlPagina, pareceBloqueo, leerPagina, zonaReconocida } from "../js/fincaraiz.js";
import { indexar, sinCopias, valorar, esBuena, enRango, resumenZona, UMBRAL_POR_DEFECTO } from "../js/puntaje.js";
import { VERSION, ZONAS_POR_DEFECTO, PAUSA_MS, DIAS_ENTRE_LECTURAS, MAX_PAGINAS, DIAS_GUARDAR_RETIRADOS, MAX_CATASTRO, CATASTRO } from "../js/config.js";

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_BYTES = 8 * 1024 * 1024;
export const hoyBogota = (t) => new Date(t - 5 * 3600e3).toISOString().slice(0, 10);
const millones = (n) => (n >= 1e6 ? `$${(n / 1e6).toLocaleString("es-CO", { maximumFractionDigits: n >= 1e8 ? 0 : 1 })} M` : `$${Math.round(n).toLocaleString("es-CO")}`);
const pct = (x) => `${Math.round(x * 100)} %`;

export function memoria() {
  const registros = new Map();
  const meta = new Map();
  return {
    async getAllRecords() { return [...registros.values()].map((r) => ({ ...r })); },
    async putRecords(lista) { for (const r of lista) registros.set(`${r.col}/${r.id}`, { ...r }); },
    async getMeta(k) { return meta.get(k); },
    async setMeta(k, v) { meta.set(k, v); },
    async delMeta(k) { meta.delete(k); },
  };
}

export async function traer(url, { fetchFn = fetch, timeout = 30000, aceptar = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8" } = {}) {
  const ctrl = new AbortController();
  const reloj = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetchFn(url, { redirect: "follow", signal: ctrl.signal, headers: { "User-Agent": AGENTE, Accept: aceptar, "Accept-Language": "es-CO,es;q=0.9" } });
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) return { error: "demasiado grande", status: r.status };
    return { ok: r.ok, status: r.status, url: r.url || url, texto: new TextDecoder("utf-8").decode(buf) };
  } catch (e) {
    return { error: e?.name === "AbortError" ? "no respondió a tiempo" : "no se pudo conectar" };
  } finally {
    clearTimeout(reloj);
  }
}

export async function avisar(ajustes, aviso, { fetchFn = fetch } = {}) {
  const servidor = (ajustes.ntfyServidor || "https://ntfy.sh").replace(/\/+$/, "");
  const tema = (ajustes.ntfyTema || "").trim();
  if (!tema) return false;
  const cuerpo = { topic: tema, title: aviso.titulo, message: aviso.mensaje, priority: aviso.prioridad || 3, tags: aviso.etiquetas || ["house"] };
  if (aviso.url) { cuerpo.click = aviso.url; cuerpo.actions = [{ action: "view", label: "Abrir", url: aviso.url }]; }
  const headers = { "Content-Type": "application/json" };
  if (ajustes.ntfyToken) headers.Authorization = `Bearer ${ajustes.ntfyToken}`;
  try {
    const r = await fetchFn(servidor + "/", { method: "POST", headers, body: JSON.stringify(cuerpo) });
    return r.ok;
  } catch {
    return false;
  }
}

// Lee todas las páginas de una búsqueda. Devuelve { avisos, completa, total, reconocida, bloqueo, error }.
export async function leerBusqueda({ operacion, zona, fetchFn, robots, pausa, log, contador }) {
  const zs = slug(zona.nombre);
  const salida = { avisos: [], completa: false, total: null, paginas: 0 };
  let base = urlBusqueda(operacion, zs);
  let ultima = 1;
  for (let n = 1; n <= Math.min(ultima, MAX_PAGINAS); n++) {
    const url = urlPagina(base, n);
    const ruta = new URL(url).pathname;
    if (!permitido(robots, AGENTE, ruta)) { salida.error = "Su robots.txt no permite leer esta búsqueda."; return salida; }
    if (contador.paginas) await espera(pausa);
    const p = await traer(url, { fetchFn });
    contador.paginas++;
    salida.paginas++;
    if (p.error) { salida.error = `Fincaraíz ${p.error}.`; return salida; }
    if (pareceBloqueo(p.status, p.texto)) { salida.bloqueo = true; return salida; }
    if (!p.ok) { salida.error = `Fincaraíz respondió ${p.status}.`; return salida; }
    const leida = leerPagina(p.texto, { zona: zs });
    if (!leida) {
      // Sin datos legibles: o cambió la página o es un bloqueo disfrazado. En la duda, se para.
      if (n === 1) { salida.error = "No pude leer los resultados (¿cambió la página?)."; return salida; }
      salida.bloqueo = true;
      return salida;
    }
    if (n === 1) {
      salida.reconocida = zonaReconocida(leida.lugar, zona.nombre);
      salida.lugar = leida.lugar.map((l) => l.nombre).join(", ").slice(0, 80);
      if (!salida.reconocida) return salida;
      salida.total = leida.total;
      ultima = leida.paginas;
      // Fincaraíz puede llevar a la dirección canónica (p. ej. …/castilla/zona-occidental/bogota): la paginación sigue esa.
      try { const u = new URL(p.url); if (u.origin === SITIO && u.pathname.startsWith(`/${operacion}/apartamentos/`)) base = SITIO + u.pathname.replace(/\/pagina\d+$/, ""); } catch {}
    }
    salida.avisos.push(...leida.avisos);
    if (!leida.leidos) break;
  }
  salida.completa = ultima <= MAX_PAGINAS;
  log(`  ${operacion}: ${salida.paginas} páginas, ${salida.avisos.length} avisos útiles${salida.completa ? "" : " (lectura parcial)"}`);
  return salida;
}

// Valor de referencia del suelo (Catastro Bogotá) de la manzana que contiene el punto, año por año.
export async function catastroEn(lat, lon, { fetchFn = fetch } = {}) {
  const q = new URLSearchParams({
    geometry: `${lon},${lat}`, geometryType: "esriGeometryPoint", inSR: "4326", spatialRel: "esriSpatialRelIntersects",
    outFields: "MANCODIGO,V_REF,ANO", returnGeometry: "false", f: "json",
  });
  const r = await traer(`${CATASTRO}?${q}`, { fetchFn, timeout: 30000, aceptar: "application/json" });
  if (r.error || !r.ok) return null;
  let j;
  try { j = JSON.parse(r.texto); } catch { return null; }
  const filas = (j.features || []).map((f) => f.attributes).filter((a) => a && a.V_REF > 0 && a.ANO);
  if (!filas.length) return null;
  const porAnio = new Map();
  for (const f of filas) porAnio.set(new Date(f.ANO).getUTCFullYear(), f.V_REF);
  const anios = [...porAnio.keys()].sort((a, b) => a - b);
  const ult = anios.at(-1);
  const v = porAnio.get(ult);
  const res = { man: String(filas[0].MANCODIGO || "").slice(0, 20), v: Math.round(v), anio: ult };
  if (porAnio.has(ult - 1)) res.var1 = Math.round((v / porAnio.get(ult - 1) - 1) * 1000) / 1000;
  if (porAnio.has(ult - 5)) res.var5 = Math.round((v / porAnio.get(ult - 5) - 1) * 1000) / 1000;
  return res;
}

function lineaAviso(a, v) {
  const partes = [`${a.barrio || a.zonaNombre || "Bogotá"}`, `${a.m2} m²`];
  if (a.hab != null) partes.push(`${a.hab} hab`);
  partes.push(millones(a.precio));
  let t = partes.join(" · ");
  if (v?.descuento != null) t += ` · ${pct(v.descuento)} bajo sus parecidos`;
  if (a.op === "venta" && v?.rentabilidad) t += ` · renta ${(v.rentabilidad * 100).toFixed(1).replace(".", ",")} %`;
  return t;
}

export async function revisarTodo({ store, ahora = () => Date.now(), fetchFn = fetch, pedido = "", urlApp = "", pausa = PAUSA_MS, log = () => {} }) {
  const vivos = (await store.getAllRecords()).filter((r) => !r.deleted);
  const de = (col) => new Map(vivos.filter((r) => r.col === col).map((r) => [r.id, sin(r)]));
  const uno = (col, id) => sin(vivos.find((r) => r.col === col && r.id === id) || { col, id });
  const ajustes = uno("ajustes", "general");
  const zonas = (Array.isArray(ajustes.zonas) && ajustes.zonas.length ? ajustes.zonas : ZONAS_POR_DEFECTO())
    .filter((z) => z && z.nombre && z.activa !== false && slug(z.nombre));
  const inmuebles = de("inmuebles");
  const zonasEstado = de("zonas");
  const mercado = de("mercado");
  const marcas = de("marcas");
  const fuente = uno("fuente", "fincaraiz");
  const enviadasPrev = uno("alertas", "enviadas");
  const revPrevio = uno("revisor", "ultimo");
  const hoy = hoyBogota(ahora());
  const cambios = [];
  const marca = (r) => ({ deleted: false, ...r, updatedAt: ahora(), dev: "revisor" });
  const contador = { paginas: 0 };
  let nuevos = 0, bajaron = 0, retirados = 0, alertas = 0, bloqueo = false;

  // 1) ¿Se puede leer Fincaraíz hoy?
  let fuenteNueva = { ...fuente };
  const bloqueada = fuente.bloqueadoEn && !(ajustes.reintentarFincaraiz > fuente.bloqueadoEn);
  const pendientes = zonas.filter((z) => {
    const e = zonasEstado.get(slug(z.nombre));
    return !e?.leidaEn || ahora() - e.leidaEn >= DIAS_ENTRE_LECTURAS * 864e5 || (e.reconocida === false && (ajustes.reintentarZonas || 0) > e.leidaEn);
  });
  let robots = null;
  if (!bloqueada && pendientes.length) {
    const r = await traer(`${SITIO}/robots.txt`, { fetchFn, aceptar: "text/plain,*/*" });
    if (r.error || r.status >= 500) fuenteNueva.error = "No pude leer su robots.txt; lo intento la próxima vez.";
    else if (r.status === 401 || r.status === 403 || pareceBloqueo(r.status, r.texto)) bloqueo = true;
    else robots = r.ok ? parsearRobots(r.texto) : [];
  }

  // 2) Leer cada zona pendiente: venta y arriendo.
  const vistosHoy = new Map(); // id → aviso
  const completas = []; // [slug, op] leídas enteras: lo que no apareció se marca como retirado
  if (robots && !bloqueo) {
    fuenteNueva.error = null;
    for (const z of pendientes) {
      const zs = slug(z.nombre);
      log(`Zona ${pendientes.indexOf(z) + 1} de ${pendientes.length}`);
      const previo = zonasEstado.get(zs) || null;
      const estado = { ...(previo || {}), nombre: z.nombre, leidaEn: ahora() };
      for (const op of ["venta", "arriendo"]) {
        const r = await leerBusqueda({ operacion: op, zona: z, fetchFn, robots, pausa, log, contador });
        if (r.bloqueo) { bloqueo = true; break; }
        if (r.reconocida === false) { estado.reconocida = false; estado.lugar = r.lugar || ""; estado.error = null; break; }
        if (r.error) { estado.error = r.error; continue; }
        estado.reconocida = true;
        estado.lugar = r.lugar;
        estado.error = null;
        estado[op] = { total: r.total, leidos: r.avisos.length, completa: r.completa };
        for (const a of r.avisos) if (!vistosHoy.has(a.id)) vistosHoy.set(a.id, a);
        if (r.completa) completas.push([zs, op]);
      }
      if (bloqueo) break;
      if (!previo || estable(estado) !== estable(previo)) cambios.push(marca({ col: "zonas", id: zs, ...estado }));
    }
  }
  if (bloqueo) {
    if (!fuente.bloqueadoEn || ajustes.reintentarFincaraiz > fuente.bloqueadoEn) {
      fuenteNueva = { ...fuenteNueva, bloqueadoEn: ahora(), error: "Fincaraíz bloqueó la lectura (captcha o acceso denegado). Predio dejó de leerlo." };
      if (await avisar(ajustes, { titulo: "Predio dejó de leer Fincaraíz", mensaje: "El sitio bloqueó la lectura automática. No voy a insistir; en la app puedes pedir un reintento más adelante.", url: urlApp, etiquetas: ["no_entry"] }, { fetchFn })) alertas++;
    }
  } else if (contador.paginas && fuente.bloqueadoEn) {
    fuenteNueva = { ...fuenteNueva, bloqueadoEn: null, error: null };
  }
  if (estable(fuenteNueva) !== estable(fuente)) cambios.push(marca({ col: "fuente", id: "fincaraiz", ...fuenteNueva }));

  // 3) Mezclar lo leído con lo que ya había: historial de precio, visto por última vez, retirados.
  for (const [id, a] of vistosHoy) {
    const prev = inmuebles.get(id);
    const zonaNombre = zonas.find((z) => slug(z.nombre) === a.zona)?.nombre;
    const nuevo = { ...a, zonaNombre, visto: hoy, desde: prev?.desde || hoy, hist: Array.isArray(prev?.hist) ? [...prev.hist] : [] };
    if (!prev) { nuevo.hist = [[hoy, a.precio]]; nuevos++; }
    else if (prev.precio !== a.precio) {
      nuevo.hist.push([hoy, a.precio]);
      nuevo.hist = nuevo.hist.slice(-12);
      if (a.precio < prev.precio) bajaron++;
    }
    if (prev?.cat) nuevo.cat = prev.cat;
    delete nuevo.fin;
    inmuebles.set(id, nuevo);
    if (!prev || estable(nuevo) !== estable(prev)) cambios.push(marca({ col: "inmuebles", id, ...nuevo }));
  }
  const completasSet = new Set(completas.map(([z, op]) => `${z}|${op}`));
  for (const [id, a] of inmuebles) {
    if (vistosHoy.has(id)) continue;
    const guardado = ["guardado"].includes(marcas.get(id)?.estado);
    if (!a.fin && completasSet.has(`${a.zona}|${a.op}`)) {
      const r = { ...a, fin: hoy };
      inmuebles.set(id, r);
      cambios.push(marca({ col: "inmuebles", id, ...r }));
      retirados++;
    } else if (a.fin && !guardado && ahora() - Date.parse(a.fin + "T12:00:00Z") > DIAS_GUARDAR_RETIRADOS * 864e5) {
      inmuebles.delete(id);
      cambios.push(marca({ col: "inmuebles", id, deleted: true }));
    } else if (!zonas.some((z) => slug(z.nombre) === a.zona) && !guardado && !a.fin) {
      // Zona que quitaste: sus avisos se dejan de seguir.
      const r = { ...a, fin: hoy };
      inmuebles.set(id, r);
      cambios.push(marca({ col: "inmuebles", id, ...r }));
    }
  }

  // 4) Serie semanal del mercado de cada zona leída hoy.
  for (const z of pendientes) {
    const zs = slug(z.nombre);
    if (!completas.some(([s, op]) => s === zs && op === "venta")) continue;
    const prev = mercado.get(zs) || { serie: [] };
    const punto = { f: hoy, ...resumenZona([...inmuebles.values()], zs) };
    const serie = (prev.serie || []).filter((p) => p.f !== hoy);
    serie.push(punto);
    const m = { nombre: z.nombre, serie: serie.slice(-156) };
    cambios.push(marca({ col: "mercado", id: zs, ...m }));
  }

  // 5) Valorar: ¿qué es buena oferta en tus zonas y rangos?
  for (const [id, a] of inmuebles) a.id = id;
  const { lista: unicos } = sinCopias([...inmuebles.values()].filter((a) => !a.fin));
  const idx = indexar(unicos);
  const umbral = Number.isFinite(ajustes.umbral) ? ajustes.umbral : UMBRAL_POR_DEFECTO;
  const rangos = { venta: ajustes.compra, arriendo: ajustes.arriendo };
  const quiere = { venta: ajustes.avisarCompra !== false, arriendo: !!ajustes.avisarArriendo };
  const buenas = [];
  for (const a of unicos) {
    if (!rangos[a.op] || !(rangos[a.op].max > 0)) continue; // sin rango no se opina
    if (!enRango(a, rangos[a.op])) continue;
    if (marcas.get(a.id)?.estado === "descartado") continue;
    const v = valorar(a, idx);
    if (esBuena(a, v, { umbral })) buenas.push({ a, v });
  }
  buenas.sort((x, y) => y.v.descuento - x.v.descuento);

  // 6) Catastro: valor del suelo de la manzana de las mejores ofertas de compra.
  let consultas = 0;
  for (const { a } of buenas.filter((b) => b.a.op === "venta")) {
    if (consultas >= MAX_CATASTRO) break;
    if (a.lat == null || a.lon == null) continue;
    if (a.cat && ahora() - (a.cat.t || 0) < 300 * 864e5) continue;
    if (consultas) await espera(1000);
    consultas++;
    const c = await catastroEn(a.lat, a.lon, { fetchFn });
    const r = { ...inmuebles.get(a.id), cat: c ? { ...c, t: ahora() } : { t: ahora(), sin: true } };
    inmuebles.set(a.id, r);
    a.cat = r.cat;
    const i = cambios.findIndex((c2) => c2.col === "inmuebles" && c2.id === a.id);
    const reg = marca({ col: "inmuebles", ...r, id: a.id });
    if (i >= 0) cambios[i] = reg; else cambios.push(reg);
  }

  // 7) Avisos al celular: buenas ofertas nuevas y rebajas de lo que guardaste.
  const enviadas = { ...(enviadasPrev.ids || {}) };
  const primeraVez = !revPrevio.t || !Object.keys(enviadas).length && !revPrevio.huboLectura;
  const nuevasBuenas = buenas.filter(({ a }) => quiere[a.op] && !(a.id in enviadas) && marcas.get(a.id)?.estado !== "guardado");
  const rebajasGuardados = [...inmuebles.entries()]
    .filter(([id, a]) => marcas.get(id)?.estado === "guardado" && !a.fin && Array.isArray(a.hist) && a.hist.length > 1 && a.hist.at(-1)[0] === hoy && a.hist.at(-1)[1] < a.hist.at(-2)[1])
    .map(([id, a]) => ({ ...a, id }));
  if (ajustes.ntfyTema && (nuevasBuenas.length || rebajasGuardados.length)) {
    let aviso;
    if (primeraVez && nuevasBuenas.length > 3) {
      aviso = { titulo: `Predio ya está mirando: ${nuevasBuenas.length} buenas ofertas`, mensaje: `Encontré ${nuevasBuenas.length} apartamentos en tu rango al menos ${pct(umbral)} más baratos que sus parecidos. Ábrelos en la app.`, url: urlApp };
    } else if (nuevasBuenas.length + rebajasGuardados.length === 1) {
      const x = nuevasBuenas[0] || { a: rebajasGuardados[0], v: null };
      const guard = !nuevasBuenas.length;
      aviso = {
        titulo: guard ? "Bajó de precio uno que guardaste" : x.a.op === "venta" ? "Buena oferta de compra" : "Buen arriendo",
        mensaje: lineaAviso(x.a, x.v),
        url: urlApp ? `${urlApp}#i=${encodeURIComponent(x.a.id)}` : "",
      };
    } else {
      const lineas = [
        ...rebajasGuardados.slice(0, 3).map((a) => `↓ Guardado: ${lineaAviso(a, null)}`),
        ...nuevasBuenas.slice(0, 6).map(({ a, v }) => `• ${lineaAviso(a, v)}`),
      ];
      const extra = nuevasBuenas.length - 6;
      aviso = {
        titulo: nuevasBuenas.length ? `${nuevasBuenas.length} buenas ofertas nuevas` : `${rebajasGuardados.length} guardados bajaron de precio`,
        mensaje: lineas.join("\n") + (extra > 0 ? `\n…y ${extra} más en la app` : ""),
        url: urlApp,
      };
    }
    aviso.prioridad = nuevasBuenas.some(({ v }) => v.descuento >= 0.2) ? 4 : 3;
    if (await avisar(ajustes, aviso, { fetchFn })) {
      alertas++;
      for (const { a, v } of nuevasBuenas) enviadas[a.id] = Math.round(v.descuento * 1000) / 1000;
    }
  }
  // Se olvidan los avisos de lo que ya no está.
  for (const k of Object.keys(enviadas)) if (!inmuebles.has(k) || inmuebles.get(k).fin) delete enviadas[k];
  if (estable(enviadas) !== estable(enviadasPrev.ids || {})) cambios.push(marca({ col: "alertas", id: "enviadas", ids: enviadas }));

  // 8) Resumen para la tarjeta de Inicio.
  const top = buenas.filter(({ a }) => a.op === "venta").slice(0, 5).map(({ a, v }) => ({
    id: a.id, barrio: a.barrio || a.zonaNombre || "", m2: a.m2, hab: a.hab ?? null, precio: a.precio, d: Math.round(v.descuento * 1000) / 1000,
  }));
  const resumen = {
    t: ahora(), compra: buenas.filter(({ a }) => a.op === "venta").length, arriendo: buenas.filter(({ a }) => a.op === "arriendo").length,
    activos: [...inmuebles.values()].filter((a) => !a.fin).length, top, sinRango: !(ajustes.compra?.max > 0),
    bloqueado: !!fuenteNueva.bloqueadoEn,
  };
  const resPrev = uno("resumen", "ultimo");
  const { t: _t1, ...r1 } = resumen;
  const { t: _t2, ...r2 } = resPrev;
  if (estable(r1) !== estable(r2) || contador.paginas) cambios.push(marca({ col: "resumen", id: "ultimo", ...resumen }));

  const rev = { t: ahora(), paginas: contador.paginas, nuevos, bajaron, retirados, buenas: buenas.length, alertas, catastro: consultas, version: VERSION, huboLectura: revPrevio.huboLectura || contador.paginas > 0 };
  if (contador.paginas) rev.leidoEn = ahora(); else if (revPrevio.leidoEn) rev.leidoEn = revPrevio.leidoEn;
  if (pedido) rev.pedido = pedido;
  cambios.push(marca({ col: "revisor", id: "ultimo", ...rev }));

  const yo = vivos.find((r) => r.col === "dispositivos" && r.id === "revisor");
  if (!yo || yo.version !== VERSION || ahora() - (yo.seenAt || 0) > 7 * 864e5) {
    cambios.push(marca({ col: "dispositivos", id: "revisor", caps: [CAP_GZ], version: VERSION, name: "GitHub Actions", seenAt: ahora() }));
  }
  for (const c of cambios) if (c.deleted) for (const k of Object.keys(c)) if (!["col", "id", "updatedAt", "dev", "deleted"].includes(k)) delete c[k];

  log(`Páginas leídas: ${contador.paginas} · avisos nuevos: ${nuevos} · bajaron de precio: ${bajaron} · retirados: ${retirados} · buenas ofertas: ${buenas.length} · consultas a Catastro: ${consultas} · avisos al celular: ${alertas}${bloqueo ? " · Fincaraíz bloqueó la lectura" : ""}${bloqueada ? " · Fincaraíz en pausa por bloqueo" : ""}`);
  return { cambios, paginas: contador.paginas, nuevos, buenas: buenas.length, alertas, bloqueo };
}

export async function ejecutar({ gh, clave, pedido = "", log = () => {}, ...opciones }) {
  if (!(await gh.get())) {
    log("Todavía no hay datos: abre Predio y conéctalo con GitHub.");
    return { cambios: [] };
  }
  const store = memoria();
  const getPassphrase = async () => clave;
  await runSync({ store, gh, getPassphrase });
  const res = await revisarTodo({ store, pedido, log, ...opciones });
  if (res.cambios.length) {
    await store.putRecords(res.cambios);
    await runSync({ store, gh, getPassphrase });
  }
  return res;
}

export async function principal(env = process.env) {
  const token = env.PREDIO_TOKEN;
  const clave = env.PREDIO_CLAVE;
  if (!token || !clave) {
    console.log("::notice::Faltan los secretos PREDIO_TOKEN y PREDIO_CLAVE (ver README). No se revisó nada.");
    return 0;
  }
  const [owner, repo] = (env.PREDIO_DATOS || "").split("/");
  const gh = createGithub({ owner, repo: repo || "predio-datos", branch: "main", path: "datos.enc.json", token, fetchFn: fetch });
  const urlApp = owner ? `https://${owner.toLowerCase()}.github.io/predio-app/` : "";
  await ejecutar({ gh, clave, pedido: env.PREDIO_PEDIDO || "", urlApp, log: (m) => console.log(m) });
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().then(
    (c) => process.exit(c),
    (e) => {
      const pistas = {
        WRONG_KEY: "La contraseña (PREDIO_CLAVE) no abre los datos.",
        BAD_TOKEN: "El token (PREDIO_TOKEN) no es válido o venció.",
        FORBIDDEN: "El token no tiene permiso sobre predio-datos.",
        REPO_NOT_FOUND: "No encuentro predio-datos con ese token.",
      };
      console.log(`::error::${pistas[e?.code] || `Falló la revisión (${e?.code || e?.name || "error"}).`}`);
      process.exit(1);
    }
  );
}
