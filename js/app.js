// Predio · la app: Ofertas (los apartamentos que lee el revisor, comparados con sus parecidos) y Mercado
// (precio por m² semana a semana en cada zona). Sincroniza cifrado con predio-datos.
import { crearDocumento, ESTADOS } from "./comun/documento.js";
import { aRegistros, desdeRegistros, DEL_REVISOR, ES_UNICO } from "./registros.js";
import { ZONAS_POR_DEFECTO, DIAS_ENTRE_LECTURAS } from "./config.js";
import { SITIO, slug, ANTIGUEDAD } from "./fincaraiz.js";
import { indexar, sinCopias, valorar, esBuena, enRango, parecidos, ppm, rebaja, UMBRAL_POR_DEFECTO, TEXTO_NIVEL, MIN_PARECIDOS } from "./puntaje.js";
import { VERSION, $, $$, nuevoId, clonar, escapar, preferencia, guardarPreferencia, temaAleatorio, hace, fechaCorta, diasDesde, plata, porM2, pct, entero } from "./nucleo.js";

// Estilos del sistema de diseño "Apps de Mateo" (los colores están en css/temas.css).
const ESTILOS = [
  { id: "sereno", nombre: "Sereno", muestra: ["#f2ede3", "#33452f", "#dce3d0", "#fbf8f2"],
    letra: "Fraunces, Georgia, serif", peso: 400,
    fuentes: "family=Fraunces:opsz,wght@9..144,400;9..144,500&family=Manrope:wght@400;500;600;700" },
  { id: "daylight", nombre: "Daylight", muestra: ["#f7f5f0", "#7c84d6", "#f7de7e", "#1d2252"],
    letra: "Outfit, system-ui, sans-serif", peso: 500,
    fuentes: "family=Outfit:wght@300;400;500;600" },
  { id: "panel", nombre: "Panel", muestra: ["#161714", "#ee6b2f", "#d6d9c2", "#2e2f29"],
    letra: "'Space Grotesk', system-ui, sans-serif", peso: 600,
    fuentes: "family=Space+Grotesk:wght@400;500;600;700&family=DotGothic16" },
  { id: "gatitos", nombre: "Gatitos", muestra: ["#fbf7f0", "#1e1b33", "#f9c393", "#ffffff"],
    letra: "Fredoka, Nunito, sans-serif", peso: 600,
    fuentes: "family=Fredoka:wght@400;500;600;700&family=Nunito:wght@400;600;700;800" },
  { id: "tinta", nombre: "Tinta", muestra: ["#ffffff", "#111111", "#e4e3de", "#111111"],
    letra: "Montserrat, Nunito, sans-serif", peso: 800,
    fuentes: "family=Montserrat:wght@500;600;700;800&family=Nunito:wght@400;600;700;800" },
  // Sobrio viene de la base común (js/apariencia.js): su letra va dentro de la app, sin Google Fonts.
  window.Apariencia?.ESTILO_SOBRIO || { id: "sobrio", nombre: "Sobrio", muestra: ["#edf4fd", "#12161b", "#d4e6ff", "#ffffff"],
    letra: "'Plus Jakarta Sans', system-ui, sans-serif", peso: 700, fuentes: null },
];
const MV = () => window.Movimiento || null;
function estiloCompartido() {
  try { const e = localStorage.getItem("apps:estilo"); if (ESTILOS.some((x) => x.id === e)) return e; } catch {}
  return "sereno";
}

const AJUSTES = () => ({
  ntfyServidor: "https://ntfy.sh", ntfyTema: "", ntfyToken: "", repoApp: "predio-app",
  zonas: ZONAS_POR_DEFECTO(), compra: null, arriendo: null, umbral: UMBRAL_POR_DEFECTO, avisarCompra: true, avisarArriendo: false,
});
const datosIniciales = () => ({
  ajustes: AJUSTES(), marcas: {}, inmuebles: {}, zonas: {}, mercado: {},
  fuente: null, alertas: null, resumen: null, revisor: null,
});
const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
const rangoValido = (r) => (r && typeof r === "object" && (r.min > 0 || r.max > 0) ? { min: Number(r.min) || 0, max: Number(r.max) || 0 } : null);

function normalizarDatos(d) {
  if (!d || typeof d !== "object") return datosIniciales();
  d.ajustes = { ...AJUSTES(), ...obj(d.ajustes) };
  const a = d.ajustes;
  if (!Array.isArray(a.zonas)) a.zonas = ZONAS_POR_DEFECTO();
  a.zonas = a.zonas.filter((z) => z && z.nombre && slug(z.nombre));
  a.compra = rangoValido(a.compra);
  a.arriendo = rangoValido(a.arriendo);
  if (!Number.isFinite(a.umbral) || a.umbral < 0.03 || a.umbral > 0.5) a.umbral = UMBRAL_POR_DEFECTO;
  for (const k of ["marcas", "inmuebles", "zonas", "mercado"]) d[k] = obj(d[k]);
  for (const k of ["fuente", "alertas", "resumen", "revisor"]) d[k] ??= null;
  return d;
}

let listo = false;
let datos = datosIniciales();
const sync = await crearDocumento({
  app: "predio",
  version: VERSION,
  inicial: datosIniciales,
  aRegistros,
  desdeRegistros,
  pedirContrasena,
  alCambiar: ({ estado: e, mensaje, datosCambiaron }) => {
    if (!listo) return;
    if (datosCambiaron) {
      datos = normalizarDatos(clonar(sync.datos));
      cache = null;
      aplicarApariencia();
      pintar();
      revisarPedido();
      if (location.hash.startsWith("#i=") && !$("#dialogo-inmueble").open) abrirDelHash();
    }
    pintarEstadoSync(e, mensaje);
  },
});
datos = normalizarDatos(clonar(sync.datos));

// Lo que escribe el revisor (inmuebles, zonas, mercado, avisos, última ronda) siempre se toma de lo
// último sincronizado: así la app nunca pisa ni borra lo que encontró el revisor.
function guardar() {
  const ultimo = sync.datos || {};
  for (const col of DEL_REVISOR) {
    const v = ultimo[col];
    datos[col] = v == null ? (ES_UNICO(col) ? null : {}) : clonar(v);
  }
  sync.guardar(clonar(datos));
}

// ---------- apariencia ----------
const K_TEMA = "predio:tema";
const TEMAS = ["auto", "claro", "oscuro", "negro"];
function temaDispositivo() {
  try { const t = localStorage.getItem(K_TEMA); if (TEMAS.includes(t)) return t; } catch {}
  return "auto";
}
function aplicarApariencia() {
  if (!ESTILOS.some((x) => x.id === datos.ajustes.estilo)) datos.ajustes.estilo = estiloCompartido();
  const estilo = ESTILOS.find((x) => x.id === datos.ajustes.estilo);
  const tema = temaDispositivo();
  const modo = tema !== "auto" ? tema : matchMedia("(prefers-color-scheme: light)").matches ? "claro" : "oscuro";
  const raiz = document.documentElement;
  raiz.dataset.estilo = estilo.id;
  raiz.dataset.modo = modo;
  raiz.dataset.tema = modo === "claro" ? "claro" : "oscuro";
  const enlace = $("#fuentes-estilo");
  if (enlace && estilo.fuentes) {
    const href = `https://fonts.googleapis.com/css2?${estilo.fuentes}&display=swap`;
    if (enlace.href !== href) enlace.href = href;
  } else if (enlace) enlace.removeAttribute("href");
  const fondo = getComputedStyle(raiz).getPropertyValue("--bg").trim() || "#1a1d18";
  $('meta[name="theme-color"]').setAttribute("content", fondo);
  try {
    localStorage.setItem("predio:apariencia", JSON.stringify({ tema, estilo: estilo.id, fondo }));
    localStorage.setItem("apps:estilo", estilo.id);
  } catch {}
}
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => aplicarApariencia());

// ---------- GitHub: el revisor ----------
function configGithub() {
  try {
    const c = JSON.parse(localStorage.getItem("predio:sync"));
    return c && c.owner && c.token ? c : null;
  } catch {
    return null;
  }
}
const repoApp = () => (datos.ajustes.repoApp || "predio-app").trim();
const cabeceras = (token) => ({
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
});
const FLUJO = "revisor.yml";

let rondas = { cargado: false };
async function consultarRondas() {
  const c = configGithub();
  if (!c) { rondas = { cargado: true, sinConexion: true }; pintarRevisor(); return; }
  const url = `https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(repoApp())}/actions/workflows/${FLUJO}/runs?per_page=5`;
  try {
    let r = await fetch(url, { headers: cabeceras(c.token), cache: "no-store" });
    if (r.status === 401 || r.status === 403) r = await fetch(url, { headers: cabeceras(null), cache: "no-store" });
    if (r.status === 404) rondas = { cargado: true, noEncontrado: true };
    else if (!r.ok) rondas = { cargado: true, fallo: true };
    else {
      const lista = (await r.json()).workflow_runs || [];
      const fecha = (x) => Date.parse(x.updated_at || x.run_started_at || x.created_at);
      const u = lista[0] || null;
      rondas = { cargado: true, ultima: u && { estado: u.status, resultado: u.conclusion, t: fecha(u), url: u.html_url } };
    }
  } catch {
    rondas = { cargado: true, fallo: true };
  }
  pintarRevisor();
}

let pedido = null; // { id, desde }
async function buscarAhora() {
  const c = configGithub();
  if (!c) { abrirConectar(); return; }
  if (pedido) return;
  pedido = { id: "", desde: Date.now() };
  pintarRevisor();
  try {
    await sync.sincronizar({ interactivo: true }); // primero suben tus zonas y rangos
    const id = nuevoId();
    const r = await fetch(`https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(repoApp())}/actions/workflows/${FLUJO}/dispatches`, {
      method: "POST",
      headers: { ...cabeceras(c.token), "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "main", inputs: { pedido: id } }),
    });
    if (r.status !== 204) {
      pedido = null;
      pintarRevisor();
      mostrarToast(r.status === 403 || r.status === 404
        ? "No pude pedir la búsqueda: al token le falta «Actions: Read and write» sobre predio-app, o el revisor aún no está en GitHub."
        : `GitHub no aceptó el pedido (${r.status}).`, { largo: true });
      return;
    }
    pedido = { id, desde: Date.now() };
    pintarRevisor();
    const porLeer = zonasPorLeer();
    mostrarToast(porLeer ? `Leyendo ${porLeer === 1 ? "1 zona" : `${porLeer} zonas`} despacio… puede tardar varios minutos` : "Revisando… las zonas ya se leyeron hace poco, así que solo recalculo y aviso");
    setTimeout(seguirPedido, 30000);
  } catch {
    pedido = null;
    pintarRevisor();
    mostrarToast("No pude conectar con GitHub.");
  }
}
async function seguirPedido() {
  if (!pedido?.id) return;
  await sync.sincronizar();
  if (!pedido?.id || revisarPedido()) return;
  consultarRondas();
  if (Date.now() - pedido.desde > 45 * 60 * 1000) {
    pedido = null;
    pintarRevisor();
    mostrarToast("La búsqueda está tardando; los resultados llegarán solos.");
    return;
  }
  setTimeout(seguirPedido, 20000);
}
function revisarPedido() {
  if (!pedido?.id || datos.revisor?.pedido !== pedido.id) return false;
  pedido = null;
  const r = datos.revisor || {};
  mostrarToast(r.paginas ? `Listo: ${r.nuevos || 0} avisos nuevos, ${r.buenas || 0} buenas ofertas` : `Listo: ${r.buenas || 0} buenas ofertas`);
  consultarRondas();
  pintar();
  return true;
}
function zonasPorLeer() {
  return datos.ajustes.zonas.filter((z) => z.activa !== false).filter((z) => {
    const e = datos.zonas[slug(z.nombre)];
    return !e?.leidaEn || Date.now() - e.leidaEn >= DIAS_ENTRE_LECTURAS * 864e5;
  }).length;
}

function textoRevisor() {
  if (!configGithub()) return { tono: "apagado", texto: "Conecta la app con GitHub para que el revisor lea Fincaraíz cada semana por ti." };
  if (pedido) return { tono: "trabajando", texto: pedido.id ? "Leyendo Fincaraíz despacio…" : "Pidiendo la búsqueda…" };
  if (datos.fuente?.bloqueadoEn) return { tono: "alerta", texto: "Fincaraíz bloqueó la lectura y Predio dejó de leerlo." };
  if (!rondas.cargado) return { tono: "apagado", texto: "Consultando el revisor…" };
  if (rondas.noEncontrado) return { tono: "alerta", texto: `No encuentro el revisor en ${configGithub().owner}/${repoApp()}. ¿Ya está público el repo de la app?` };
  if (rondas.fallo) return { tono: "apagado", texto: "No pude consultar el revisor ahora." };
  const u = rondas.ultima;
  if (!u) return { tono: "alerta", texto: "El revisor aún no ha corrido. Crea los secretos en Ajustes → Revisor automático." };
  if (u.estado !== "completed") return { tono: "trabajando", texto: "Leyendo Fincaraíz despacio…" };
  if (u.resultado !== "success") return { tono: "alerta", texto: `La última búsqueda falló (${hace(u.t)}). Revisa los secretos PREDIO_TOKEN y PREDIO_CLAVE.` };
  const leido = datos.revisor?.leidoEn;
  return { tono: "bien", texto: `Lee Fincaraíz cada lunes temprano${leido ? ` · última lectura ${hace(leido)}` : ""}` };
}

function pintarRevisor() {
  const t = textoRevisor();
  const sinAvisos = !datos.ajustes.ntfyTema;
  $("#revisor").innerHTML = `
    <div class="revisor-fila">
      <span class="revisor-punto" data-tono="${t.tono}"></span>
      <div class="revisor-texto"><b>Revisor automático</b><span>${escapar(t.texto)}</span></div>
      <button type="button" class="boton mv-presiona" id="boton-buscar" ${pedido ? "disabled" : ""}>${pedido ? "Buscando…" : "Buscar ahora"}</button>
    </div>
    ${sinAvisos ? `<p class="revisor-aviso">Aún no configuras los avisos al celular. <button type="button" class="enlace" data-accion-app="ajustes-ntfy">Configurarlos</button></p>` : ""}`;
}

// ---------- cálculo de ofertas ----------
let cache = null;
function calculo() {
  if (cache) return cache;
  const todos = Object.entries(datos.inmuebles).map(([id, a]) => ({ ...a, id })).filter((a) => a.precio > 0 && a.m2 > 0);
  const activos = todos.filter((a) => !a.fin);
  const { lista: unicos, copias } = sinCopias(activos);
  const idx = indexar(unicos);
  cache = { todos, porId: new Map(todos.map((a) => [a.id, a])), unicos, copias, idx, val: new Map() };
  return cache;
}
function valoracion(a) {
  const c = calculo();
  if (!c.val.has(a.id)) c.val.set(a.id, valorar(a, c.idx));
  return c.val.get(a.id);
}
const marcaDe = (id) => datos.marcas[id] || {};
const rangoDe = (op) => (op === "venta" ? datos.ajustes.compra : datos.ajustes.arriendo);
const nombreZona = (zs) => datos.ajustes.zonas.find((z) => slug(z.nombre) === zs)?.nombre || datos.zonas[zs]?.nombre || zs;
const buena = (a) => esBuena(a, valoracion(a), { umbral: datos.ajustes.umbral });

// ---------- pintar ----------
function pintar() {
  pintarRevisor();
  pintarVista();
  pintarOfertas();
  pintarMercado();
  if ($("#dialogo-inmueble").open && abierto) pintarInmueble(abierto);
}

const VISTAS = ["ofertas", "mercado"];
let vista = location.hash === "#mercado" ? "mercado" : preferencia("vista", "ofertas");
if (!VISTAS.includes(vista)) vista = "ofertas";
function pintarVista() {
  for (const b of $$("#pestanas [data-vista]")) b.setAttribute("aria-pressed", String(b.dataset.vista === vista));
  for (const v of VISTAS) $(`#vista-${v}`).classList.toggle("oculto", vista !== v);
  const n = contarBuenasNuevas();
  const ins = $("#insignia-ofertas");
  ins.textContent = n;
  ins.classList.toggle("oculto", !n);
}
function contarBuenasNuevas() {
  const c = calculo();
  let n = 0;
  for (const a of c.unicos) {
    if (a.op !== "venta" || !rangoDe("venta") || !enRango(a, rangoDe("venta"))) continue;
    const m = marcaDe(a.id);
    if (m.estado || m.vista) continue;
    if (buena(a)) n++;
  }
  return n;
}
$("#pestanas").addEventListener("click", (e) => {
  const b = e.target.closest("[data-vista]");
  if (!b) return;
  if (b.dataset.vista === vista) return;
  const atras = VISTAS.indexOf(b.dataset.vista) < VISTAS.indexOf(vista);
  vista = b.dataset.vista;
  guardarPreferencia("vista", vista);
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  const mv = MV();
  if (mv) mv.transicion(pintarVista, { direccion: atras ? "atras" : "adelante" }).then(() => mv.entrada($(`#vista-${vista}`)));
  else pintarVista();
});

// ---------- Ofertas ----------
let op = preferencia("op", "venta");
let filtro = preferencia("filtro", "buenas");
let zonaFiltro = preferencia("zona", "todas");
// Filtro por barrio: lo que escribes busca entre los barrios de los avisos; los que tocas quedan elegidos.
let barriosSel = new Set((preferencia("barrios", []) || []).filter((x) => typeof x === "string"));
let textoBarrio = "";
// Más filtros: parqueadero, habitaciones, baños, antigüedad y área. Se recuerdan en este dispositivo.
const EXTRA_VACIO = () => ({ gar: "todos", hab: [], ban: [], ant: [], m2min: 0, m2max: 0 });
let extra = { ...EXTRA_VACIO(), ...(preferencia("filtros", {}) || {}) };
for (const k of ["hab", "ban", "ant"]) extra[k] = Array.isArray(extra[k]) ? extra[k].map(Number).filter((n) => n > 0) : [];
const cuantosExtra = () => (extra.gar !== "todos") + (extra.hab.length > 0) + (extra.ban.length > 0) + (extra.ant.length > 0) + (extra.m2min > 0 || extra.m2max > 0);
function pasaExtra(a) {
  if (extra.gar === "con" && !(a.gar > 0)) return false;
  if (extra.gar === "sin" && a.gar !== 0) return false;
  if (extra.hab.length && !extra.hab.includes(Math.min(4, Number(a.hab)))) return false;
  if (extra.ban.length && !extra.ban.includes(Math.min(3, Number(a.ban)))) return false;
  if (extra.ant.length && !extra.ant.includes(Number(a.ant))) return false;
  if (extra.m2min > 0 && !(a.m2 >= extra.m2min)) return false;
  if (extra.m2max > 0 && !(a.m2 <= extra.m2max)) return false;
  return true;
}
function pintarExtra() {
  for (const g of $$("#mas-filtros [data-grupo]")) {
    const k = g.dataset.grupo;
    for (const b of $$("[data-valor]", g)) b.setAttribute("aria-pressed", String(k === "gar" ? extra.gar === b.dataset.valor : extra[k].includes(Number(b.dataset.valor))));
  }
  const n = cuantosExtra();
  $("#cuenta-filtros").textContent = n;
  $("#cuenta-filtros").classList.toggle("oculto", !n);
  $("#limpiar-filtros").classList.toggle("oculto", !n);
}
function cambiarExtra() {
  guardarPreferencia("filtros", extra);
  mostrar = 40;
  repintarOfertas();
}
$("#mas-filtros").addEventListener("click", (e) => {
  const b = e.target.closest("[data-valor]");
  if (b) {
    const k = b.closest("[data-grupo]").dataset.grupo;
    if (k === "gar") extra.gar = b.dataset.valor;
    else { const v = Number(b.dataset.valor); extra[k] = extra[k].includes(v) ? extra[k].filter((x) => x !== v) : [...extra[k], v]; }
    cambiarExtra();
  } else if (e.target.closest("#limpiar-filtros")) {
    extra = EXTRA_VACIO();
    $("#m2-min").value = "";
    $("#m2-max").value = "";
    cambiarExtra();
  }
});
let temporizadorArea;
for (const id of ["#m2-min", "#m2-max"]) {
  $(id).addEventListener("input", () => {
    clearTimeout(temporizadorArea);
    temporizadorArea = setTimeout(() => {
      extra.m2min = aNumero($("#m2-min").value);
      extra.m2max = aNumero($("#m2-max").value);
      cambiarExtra();
    }, 400);
  });
}
$("#m2-min").value = extra.m2min || "";
$("#m2-max").value = extra.m2max || "";
if (cuantosExtra()) $("#mas-filtros").open = true;

// Filtro por estrato: puedes elegir varios; sin ninguno elegido, se muestran todos.
let estratosSel = new Set((preferencia("estratos", []) || []).map(Number).filter((n) => n >= 1 && n <= 6));
const claveBarrio = (a) => (a.barrio ? slug(a.barrio) : "");
const bonito = (t) => String(t || "").replace(/(^|[\s-])(\p{L})/gu, (m, s, l) => s + l.toUpperCase());
let orden = preferencia("orden", "descuento");
let mostrar = 40;
$("#orden").value = orden;

function lista({ sinBarrio = false, sinEstrato = false } = {}) {
  const c = calculo();
  const rango = rangoDe(op);
  const base = filtro === "guardados"
    ? c.todos.filter((a) => marcaDe(a.id).estado === "guardado")
    : c.unicos.filter((a) => marcaDe(a.id).estado !== "descartado");
  return base.filter((a) => {
    if (a.op !== op) return false;
    if (zonaFiltro !== "todas" && a.zona !== zonaFiltro) return false;
    if (!sinBarrio && !pasaBarrio(a)) return false;
    if (!sinEstrato && estratosSel.size && !estratosSel.has(Number(a.est))) return false;
    if (!pasaExtra(a)) return false;
    if (filtro === "guardados" || filtro === "todos") return true;
    if (!enRango(a, rango)) return false;
    return filtro === "rango" || buena(a);
  });
}
function pasaBarrio(a) {
  if (barriosSel.size) return barriosSel.has(claveBarrio(a));
  const t = slug(textoBarrio);
  return !t || claveBarrio(a).includes(t);
}
// Barrios que aparecen en la lista actual (sin el filtro de barrio), con cuántos avisos tiene cada uno.
function barriosDisponibles() {
  const m = new Map();
  for (const a of lista({ sinBarrio: true })) {
    const k = claveBarrio(a);
    if (!k) continue;
    const x = m.get(k) || { k, nombre: bonito(a.barrio), n: 0 };
    x.n++;
    if (/[^\x00-\x7f]/.test(a.barrio) && !/[^\x00-\x7f]/.test(x.nombre)) x.nombre = bonito(a.barrio); // prefiere «Galerías» a «Galerias»
    m.set(k, x);
  }
  return m;
}
function pintarEstratos() {
  const n = new Map();
  for (const a of lista({ sinEstrato: true })) { const e = Number(a.est); if (e >= 1 && e <= 6) n.set(e, (n.get(e) || 0) + 1); }
  const lista6 = [...new Set([...n.keys(), ...estratosSel])].sort((x, y) => x - y);
  $("#chips-estratos").innerHTML = lista6.length
    ? `<span class="sutil">Estrato</span><button type="button" class="chip" data-estrato="todos" aria-pressed="${!estratosSel.size}">Todos</button>${lista6.map((e) => `<button type="button" class="chip" data-estrato="${e}" aria-pressed="${estratosSel.has(e)}">${e} <span class="sutil">${n.get(e) || 0}</span></button>`).join("")}`
    : "";
}
$("#chips-estratos").addEventListener("click", (e) => {
  const b = e.target.closest("[data-estrato]");
  if (!b) return;
  if (b.dataset.estrato === "todos") estratosSel.clear();
  else { const v = Number(b.dataset.estrato); if (estratosSel.has(v)) estratosSel.delete(v); else estratosSel.add(v); }
  guardarPreferencia("estratos", [...estratosSel]);
  mostrar = 40;
  repintarOfertas();
});

function pintarBarrios() {
  const disp = barriosDisponibles();
  const t = slug(textoBarrio);
  const sugeridos = t ? [...disp.values()].filter((x) => x.k.includes(t)).sort((x, y) => y.n - x.n || x.nombre.localeCompare(y.nombre)).slice(0, 14) : [];
  $("#sugerencias-barrio").innerHTML = t
    ? (sugeridos.map((x) => `<button type="button" class="chip" data-barrio="${escapar(x.k)}" aria-pressed="${barriosSel.has(x.k)}">${escapar(x.nombre)} <span class="sutil">${x.n}</span></button>`).join("")
      || `<span class="sutil">Ningún barrio con «${escapar(textoBarrio)}» en esta lista.</span>`)
    : "";
  const nombreDe = (k) => disp.get(k)?.nombre || bonito(k.replace(/-/g, " "));
  $("#barrios-elegidos").innerHTML = barriosSel.size
    ? `<span class="sutil">Solo:</span>${[...barriosSel].map((k) => `<button type="button" class="chip" aria-pressed="true" data-quitar-barrio="${escapar(k)}" title="Quitar">${escapar(nombreDe(k))} <span class="sutil">${disp.get(k)?.n || 0}</span> ✕</button>`).join("")}<button type="button" class="enlace" data-quitar-barrio="*">Quitar filtro</button>`
    : "";
}
function cambiarBarrios() {
  guardarPreferencia("barrios", [...barriosSel]);
  mostrar = 40;
  repintarOfertas();
}
$("#buscar-barrio").addEventListener("input", (e) => { textoBarrio = e.target.value; mostrar = 40; pintarOfertas(); });
$("#buscar-barrio").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  const primero = $("#sugerencias-barrio [data-barrio]");
  if (primero && !barriosSel.has(primero.dataset.barrio)) { barriosSel.add(primero.dataset.barrio); textoBarrio = ""; e.target.value = ""; cambiarBarrios(); }
});
$("#sugerencias-barrio").addEventListener("click", (e) => {
  const b = e.target.closest("[data-barrio]");
  if (!b) return;
  const k = b.dataset.barrio;
  if (barriosSel.has(k)) barriosSel.delete(k); else barriosSel.add(k);
  cambiarBarrios();
});
$("#barrios-elegidos").addEventListener("click", (e) => {
  const b = e.target.closest("[data-quitar-barrio]");
  if (!b) return;
  if (b.dataset.quitarBarrio === "*") { barriosSel.clear(); textoBarrio = ""; $("#buscar-barrio").value = ""; }
  else barriosSel.delete(b.dataset.quitarBarrio);
  cambiarBarrios();
});

function ordenar(l) {
  const v = (a) => valoracion(a);
  const por = {
    descuento: (a, b) => (v(b).descuento ?? -9) - (v(a).descuento ?? -9),
    precio: (a, b) => a.precio - b.precio,
    ppm: (a, b) => ppm(a) - ppm(b),
    rentabilidad: (a, b) => (v(b).rentabilidad ?? -9) - (v(a).rentabilidad ?? -9),
    nuevos: (a, b) => (b.creado || b.desde || "").localeCompare(a.creado || a.desde || ""),
    m2: (a, b) => b.m2 - a.m2,
  }[orden] || (() => 0);
  return l.sort(por);
}

function pintarAvisosOfertas() {
  const partes = [];
  if (datos.fuente?.bloqueadoEn) {
    partes.push(`<div class="aviso alerta mv-aviso"><p><b>Fincaraíz bloqueó la lectura automática</b> (${escapar(hace(datos.fuente.bloqueadoEn))}). Predio dejó de leerlo para no insistir. Lo que ya tenías sigue aquí.</p>
      <button class="boton mv-presiona" data-accion-app="reintentar-fincaraiz">Intentar de nuevo en la próxima búsqueda</button></div>`);
  }
  if (!rangoDe(op)) {
    partes.push(`<div class="aviso mv-aviso"><p>Dime tu rango de ${op === "venta" ? "compra" : "arriendo"} para marcar las buenas ofertas${op === "venta" ? " y avisarte" : ""}.</p>
      <button class="boton mv-presiona primario" data-accion-app="ajustes-rangos">Poner mi rango</button></div>`);
  }
  if (!Object.keys(datos.inmuebles).length && configGithub()) {
    partes.push(`<p class="vacio">Aún no hay avisos. El revisor lee Fincaraíz cada lunes; toca <b>Buscar ahora</b> para la primera lectura (tarda unos minutos porque va despacio).</p>`);
  }
  $("#avisos-ofertas").innerHTML = partes.join("");
}

function pintarOfertas() {
  pintarAvisosOfertas();
  for (const b of $$("#selector-op [data-op]")) b.setAttribute("aria-pressed", String(b.dataset.op === op));
  for (const b of $$("#selector-filtro [data-filtro]")) b.setAttribute("aria-pressed", String(b.dataset.filtro === filtro));
  const zonas = datos.ajustes.zonas.filter((z) => z.activa !== false);
  if (zonaFiltro !== "todas" && !zonas.some((z) => slug(z.nombre) === zonaFiltro)) zonaFiltro = "todas";
  $("#chips-zonas").innerHTML = [
    `<button type="button" class="chip" data-zona="todas" aria-pressed="${zonaFiltro === "todas"}">Todas</button>`,
    ...zonas.map((z) => `<button type="button" class="chip" data-zona="${escapar(slug(z.nombre))}" aria-pressed="${zonaFiltro === slug(z.nombre)}">${escapar(z.nombre)}</button>`),
  ].join("");
  pintarEstratos();
  pintarExtra();
  pintarBarrios();
  const l = ordenar(lista());
  const que = { buenas: "buenas ofertas", rango: "en tu rango", guardados: "guardados", todos: "avisos" }[filtro];
  const rango = rangoDe(op);
  const nExtra = cuantosExtra();
  const porExtra = nExtra ? ` · ${nExtra === 1 ? "1 filtro más" : `${nExtra} filtros más`}` : "";
  const porEstrato = estratosSel.size ? ` · estrato ${[...estratosSel].sort((x, y) => x - y).join(", ")}` : "";
  const porBarrio = barriosSel.size ? ` en ${barriosSel.size === 1 ? "1 barrio" : `${barriosSel.size} barrios`}` : slug(textoBarrio) ? ` con «${textoBarrio.trim()}»` : "";
  $("#resumen-lista").textContent = `${entero(l.length)} ${que}${porBarrio}${porEstrato}${porExtra}${filtro === "buenas" ? ` (al menos ${pct(datos.ajustes.umbral)} bajo sus parecidos)` : ""}${rango && (filtro === "buenas" || filtro === "rango") ? ` · ${plata(rango.min)} a ${plata(rango.max)}` : ""}`;
  $("#lista-inmuebles").innerHTML = l.slice(0, mostrar).map(fila).join("")
    || `<p class="vacio">${filtro === "buenas" && Object.keys(datos.inmuebles).length ? "Ninguna por ahora. Prueba «En mi rango» para ver todo lo que cabe en tu presupuesto." : "Nada por aquí todavía."}</p>`;
  $("#boton-mas").classList.toggle("oculto", l.length <= mostrar);
}

// Cambios que hace la persona (filtros, orden): la lista se reacomoda con movimiento si es corta.
// Con muchas filas a la vista se repinta directo, para no medir cientos de elementos.
function repintarOfertas() {
  const l = $("#lista-inmuebles");
  const mv = MV();
  if (mv && l.children.length <= 80) mv.reordenar(l, pintarOfertas);
  else pintarOfertas();
}

function fila(a) {
  const v = valoracion(a);
  const m = marcaDe(a.id);
  const etiquetas = [];
  if (v.descuento != null && v.descuento >= datos.ajustes.umbral && !v.sospechoso) etiquetas.push(`<span class="etiqueta buena">${pct(v.descuento)} bajo sus parecidos</span>`);
  else if (v.descuento != null) etiquetas.push(`<span class="etiqueta">${v.descuento >= 0 ? `${pct(v.descuento)} bajo` : `${pct(-v.descuento)} sobre`} sus parecidos</span>`);
  else etiquetas.push(`<span class="etiqueta">Pocos parecidos para comparar</span>`);
  if (v.sospechoso) etiquetas.push(`<span class="etiqueta urgente">Revisar: ${escapar(v.sospechoso.split(":")[0])}</span>`);
  if (a.op === "venta" && v.rentabilidad) etiquetas.push(`<span class="etiqueta">Renta ${pct(v.rentabilidad, 1)}</span>`);
  const rb = rebaja(a);
  if (rb) etiquetas.push(`<span class="etiqueta rebaja">Bajó ${pct(rb)}</span>`);
  if (a.fin) etiquetas.push(`<span class="etiqueta">Ya no aparece</span>`);
  if (m.estado === "guardado") etiquetas.push(`<span class="etiqueta estado-guardado">Guardado</span>`);
  const nuevo = !m.estado && !m.vista && a.desde && diasDesde(a.desde) <= 7;
  const datosFila = [`${entero(a.m2)} m²`, a.hab != null ? `${a.hab} hab` : null, a.ban != null ? `${a.ban} ${a.ban === 1 ? "baño" : "baños"}` : null, a.gar ? "parqueadero" : null, a.est ? `estrato ${a.est}` : null].filter(Boolean).join(" · ");
  return `<button type="button" class="inmueble mv-vivo mv-aparece ${nuevo ? "es-nuevo" : ""}" data-inmueble="${escapar(a.id)}" data-mv-id="${escapar(a.id)}">
    <span class="inmueble-cabeza">${nuevo ? `<span class="punto-nuevo" title="Nuevo esta semana"></span>` : ""}
      <span class="inmueble-lugar">${escapar(bonito(a.barrio) || nombreZona(a.zona))}</span>
      <span class="inmueble-precio">${escapar(plata(a.precio))}${a.op === "arriendo" ? "<small>/mes</small>" : ""}</span></span>
    <span class="inmueble-meta">${escapar(datosFila)} · ${escapar(porM2(ppm(a), a.op))}</span>
    <span class="etiquetas">${etiquetas.join("")}</span>
  </button>`;
}

$("#selector-op").addEventListener("click", (e) => {
  const b = e.target.closest("[data-op]");
  if (!b) return;
  op = b.dataset.op; mostrar = 40; guardarPreferencia("op", op); repintarOfertas();
});
$("#selector-filtro").addEventListener("click", (e) => {
  const b = e.target.closest("[data-filtro]");
  if (!b) return;
  filtro = b.dataset.filtro; mostrar = 40; guardarPreferencia("filtro", filtro); repintarOfertas();
});
$("#chips-zonas").addEventListener("click", (e) => {
  const b = e.target.closest("[data-zona]");
  if (!b) return;
  zonaFiltro = b.dataset.zona; mostrar = 40; guardarPreferencia("zona", zonaFiltro); repintarOfertas();
});
$("#orden").addEventListener("change", (e) => { orden = e.target.value; guardarPreferencia("orden", orden); repintarOfertas(); });
$("#boton-mas").addEventListener("click", () => { mostrar += 40; pintarOfertas(); });
$("#lista-inmuebles").addEventListener("click", (e) => {
  const b = e.target.closest("[data-inmueble]");
  if (b) abrirInmueble(b.dataset.inmueble);
});

// ---------- detalle ----------
let abierto = null;
function abrirInmueble(id) {
  if (!calculo().porId.has(id)) { if (Object.keys(datos.inmuebles).length) mostrarToast("Ese aviso ya no está en Predio."); return; }
  abierto = id;
  const m = datos.marcas[id] || {};
  if (!m.vista) { datos.marcas[id] = { ...m, vista: Date.now() }; guardar(); cache && cache.val.delete(id); }
  pintarInmueble(id);
  if (!$("#dialogo-inmueble").open) $("#dialogo-inmueble").showModal();
}

function graficoHistorial(hist) {
  if (!Array.isArray(hist) || hist.length < 2) return "";
  return `<ol class="historial">${hist.map(([f, p], i) => {
    const antes = i ? hist[i - 1][1] : null;
    const cambio = antes ? (p - antes) / antes : null;
    return `<li><span>${escapar(fechaCorta(f))}</span><b>${escapar(plata(p))}</b>${cambio ? `<span class="${cambio < 0 ? "baja" : "sube"}">${cambio < 0 ? "↓" : "↑"} ${pct(Math.abs(cambio), 1)}</span>` : ""}</li>`;
  }).join("")}</ol>`;
}

function pintarInmueble(id) {
  const c = calculo();
  const a = c.porId.get(id);
  if (!a) return;
  const v = valoracion(a);
  const m = marcaDe(id);
  const ant = ANTIGUEDAD[a.ant]?.texto;
  const dias = diasDesde(a.creado);
  const filas = [
    ["Precio", `${plata(a.precio)}${a.op === "arriendo" ? " al mes" : ""}`],
    ["Por m²", porM2(ppm(a), a.op)],
    ["Área", `${a.m2} m²`],
    ["Habitaciones", a.hab != null ? entero(a.hab) : null],
    ["Baños", a.ban != null ? entero(a.ban) : null],
    ["Parqueadero", a.gar != null ? (a.gar ? (a.gar > 1 ? `${a.gar}` : "Sí") : "No") : null],
    ["Estrato", a.est],
    ["Piso", a.piso || null],
    ["Antigüedad", ant ? `${ant}${a.nuevo ? " (nuevo)" : ""}` : a.nuevo ? "Nuevo" : null],
    ["Administración", a.adm ? `${plata(a.adm)} al mes` : null],
    ["Zona", `${a.barrio ? `${a.barrio} · ` : ""}${nombreZona(a.zona)}`],
    ["Publicado", a.creado ? `${fechaCorta(a.creado)}${dias != null ? ` (hace ${dias} días)` : ""}` : null],
    ["En Predio desde", a.desde ? fechaCorta(a.desde) : null],
    ...(a.fin ? [["Dejó de aparecer", fechaCorta(a.fin)]] : []),
    ...(c.copias.get(id) > 1 ? [["Publicado", `${c.copias.get(id)} veces (varias inmobiliarias)`]] : []),
  ].filter(([, x]) => x != null && x !== "");
  const partes = [];
  partes.push(`<h2 class="titulo-dialogo">${escapar(a.barrio || nombreZona(a.zona))} · ${escapar(plata(a.precio))}${a.op === "arriendo" ? "/mes" : ""}</h2>
    <p class="sutil">${a.op === "venta" ? "Apartamento en venta" : "Apartamento en arriendo"} · ${escapar(nombreZona(a.zona))}</p>`);
  // Valoración
  if (v.nivel) {
    const sobre = v.descuento < 0;
    partes.push(`<div class="valoracion ${!sobre && v.descuento >= datos.ajustes.umbral && !v.sospechoso ? "es-buena" : ""}">
      <p class="valoracion-cifra"><b>${pct(Math.abs(v.descuento))}</b> ${sobre ? "más caro" : "más barato"} que sus parecidos</p>
      <p>Por su tamaño, lo esperable sería cerca de <b>${escapar(plata(v.esperado))}</b>${a.op === "arriendo" ? " al mes" : ""} (mediana de ${v.n} avisos: ${escapar(TEXTO_NIVEL[v.nivel])}). La mitad de esos parecidos pide entre ${escapar(porM2(v.p25, a.op))} y ${escapar(porM2(v.p75, a.op))}.</p>
      ${v.sospechoso ? `<p class="texto-alerta">Ojo: ${escapar(v.sospechoso)}.</p>` : ""}
    </div>`);
  } else {
    partes.push(`<div class="valoracion"><p>Hay menos de ${MIN_PARECIDOS} apartamentos parecidos en esta zona para comparar, así que no opino si es buen precio.</p></div>`);
  }
  if (a.op === "venta" && v.rentabilidad) {
    partes.push(`<p class="renta">Si lo arrendaras: unos <b>${escapar(plata(v.rentaEst))}</b> al mes según ${v.rentaN} arriendos parecidos, una rentabilidad bruta de <b>${pct(v.rentabilidad, 1)}</b> al año${a.adm ? ` (antes de administración, ${escapar(plata(a.adm))} al mes, impuestos y meses vacíos)` : " (antes de administración, impuestos y meses vacíos)"}.</p>`);
  }
  partes.push(`<dl class="datos-clave">${filas.map(([k, x]) => `<dt>${escapar(k)}</dt><dd>${escapar(x)}</dd>`).join("")}</dl>`);
  if (Array.isArray(a.hist) && a.hist.length > 1) partes.push(`<h3>Historial de precio</h3>${graficoHistorial(a.hist)}`);
  if (a.cat && !a.cat.sin) {
    const cambios = [a.cat.var1 != null ? `${a.cat.var1 >= 0 ? "subió" : "bajó"} ${pct(Math.abs(a.cat.var1), 1)} en el último año` : null,
      a.cat.var5 != null ? `${a.cat.var5 >= 0 ? "subió" : "bajó"} ${pct(Math.abs(a.cat.var5))} en 5 años` : null].filter(Boolean).join(" y ");
    partes.push(`<h3>Catastro</h3><p class="ayuda">Valor de referencia del suelo de la manzana (${a.cat.anio}): <b>${escapar(plata(a.cat.v))}/m² de terreno</b>${cambios ? `; ${escapar(cambios)}` : ""}. La ubicación del aviso es aproximada, así que puede ser la manzana vecina. Sirve para ver si la zona se está valorizando, no es el precio del apartamento.</p>`);
  }
  // Parecidos más cercanos en tamaño
  if (v.nivel) {
    const pl = parecidos(a, c.idx.get(`${a.op}|${a.zona}`) || []).lista
      .sort((x, y) => Math.abs(x.m2 - a.m2) - Math.abs(y.m2 - a.m2)).slice(0, 6).sort((x, y) => ppm(x) - ppm(y));
    if (pl.length) partes.push(`<h3>Algunos parecidos</h3><ul class="parecidos">${pl.map((x) => `<li><button type="button" class="enlace" data-ver="${escapar(x.id)}">${escapar(x.barrio || nombreZona(x.zona))}</button> · ${x.m2} m²${x.hab != null ? ` · ${x.hab} hab` : ""} · ${escapar(plata(x.precio))} · ${escapar(porM2(ppm(x), x.op))}</li>`).join("")}</ul>`);
  }
  partes.push(`<label class="campo"><span>Notas</span><textarea id="nota-inmueble" rows="2" placeholder="Lo que viste al llamar o visitar…">${escapar(m.nota || "")}</textarea></label>`);
  $("#cuerpo-inmueble").innerHTML = partes.join("");
  const enlaces = [];
  if (a.link) enlaces.push(`<a class="boton mv-presiona" href="${escapar(SITIO + a.link)}" target="_blank" rel="noopener">Ver en Fincaraíz</a>`);
  if (a.lat != null && a.lon != null) enlaces.push(`<a class="boton mv-presiona" href="https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lon}#map=16/${a.lat}/${a.lon}" target="_blank" rel="noopener">Mapa</a>`);
  $("#pie-inmueble").innerHTML = `${enlaces.join("")}<span class="espaciador"></span>
    <button type="button" class="boton mv-presiona" data-marcar="descartado" aria-pressed="${m.estado === "descartado"}">${m.estado === "descartado" ? "Descartado" : "Descartar"}</button>
    <button type="button" class="boton mv-presiona ${m.estado === "guardado" ? "" : "primario"}" data-marcar="guardado" aria-pressed="${m.estado === "guardado"}">${m.estado === "guardado" ? `Guardado ${checkGuardado(id)}` : "Guardar"}</button>
    <button type="button" class="boton mv-presiona" data-cerrar>Cerrar</button>`;
}
$("#dialogo-inmueble").addEventListener("click", (e) => {
  const ver = e.target.closest("[data-ver]");
  if (ver) { abrirInmueble(ver.dataset.ver); return; }
  const b = e.target.closest("[data-marcar]");
  if (!b || !abierto) return;
  const m = { ...(datos.marcas[abierto] || {}) };
  m.estado = m.estado === b.dataset.marcar ? null : b.dataset.marcar;
  if (!m.estado) delete m.estado;
  datos.marcas[abierto] = m;
  guardar();
  if (m.estado === "guardado") { mostrarToast("Guardado · te aviso si baja de precio"); trazoGuardado = abierto; }
  pintarInmueble(abierto);
  pintarOfertas();
});
// El check de «Guardado» se dibuja solo la vez que lo guardas; al repintar ya aparece hecho.
let trazoGuardado = null;
function checkGuardado(id) {
  const dibujar = trazoGuardado === id;
  trazoGuardado = null;
  return `<svg class="check-guardado" viewBox="0 0 16 16" aria-hidden="true"><path ${dibujar ? 'class="mv-trazo" pathLength="1" ' : ""}d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
let temporizadorNota;
$("#dialogo-inmueble").addEventListener("input", (e) => {
  if (e.target.id !== "nota-inmueble" || !abierto) return;
  const id = abierto;
  const texto = e.target.value.slice(0, 2000);
  clearTimeout(temporizadorNota);
  temporizadorNota = setTimeout(() => {
    const m = { ...(datos.marcas[id] || {}) };
    if (texto.trim()) m.nota = texto; else delete m.nota;
    datos.marcas[id] = m;
    guardar();
  }, 700);
});
$("#dialogo-inmueble").addEventListener("close", () => { abierto = null; pintarVista(); if (location.hash.startsWith("#i=")) history.replaceState(null, "", location.pathname + location.search); });

// ---------- Mercado ----------
function linea(serie, clave) {
  const pts = serie.map((p) => p[clave]?.med).map((x, i) => [i, x]).filter(([, x]) => Number.isFinite(x));
  if (pts.length < 2) return "";
  const xs = pts.map(([i]) => i), ys = pts.map(([, y]) => y);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const w = 240, h = 48;
  const px = (x) => (x1 === x0 ? w / 2 : ((x - x0) / (x1 - x0)) * (w - 8) + 4);
  const py = (y) => (y1 === y0 ? h / 2 : h - 4 - ((y - y0) / (y1 - y0)) * (h - 8));
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${px(x).toFixed(1)},${py(y).toFixed(1)}`).join(" ");
  return `<svg class="linea" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
function cambio(serie, clave, semanas) {
  const pts = serie.filter((p) => Number.isFinite(p[clave]?.med));
  if (pts.length < 2) return null;
  const ult = pts.at(-1);
  const limite = Date.parse(ult.f) - semanas * 7 * 864e5;
  const antes = [...pts].reverse().find((p) => Date.parse(p.f) <= limite + 2 * 864e5);
  return antes && antes !== ult ? { v: ult[clave].med / antes[clave].med - 1, desde: antes.f } : null;
}
function pintarMercado() {
  const zonas = datos.ajustes.zonas.filter((z) => z.activa !== false);
  $("#tarjetas-mercado").innerHTML = zonas.map((z) => {
    const zs = slug(z.nombre);
    const e = datos.zonas[zs];
    const serie = datos.mercado[zs]?.serie || [];
    const ult = serie.at(-1);
    if (!ult) {
      const motivo = e?.reconocida === false ? "Fincaraíz no reconoce esta zona; revisa cómo está escrita en Ajustes." : e?.error ? e.error : "Aún sin datos: se lee en la próxima búsqueda.";
      return `<article class="tarjeta zona mv-aparece"><h3>${escapar(z.nombre)}</h3><p class="vacio-chico">${escapar(motivo)}</p></article>`;
    }
    const c4 = cambio(serie, "venta", 4), c52 = cambio(serie, "venta", 52);
    const tendencia = [c4 ? `${c4.v >= 0 ? "+" : "−"}${pct(Math.abs(c4.v), 1)} en un mes` : null, c52 ? `${c52.v >= 0 ? "+" : "−"}${pct(Math.abs(c52.v), 1)} en un año` : null].filter(Boolean).join(" · ");
    return `<article class="tarjeta zona mv-aparece">
      <h3>${escapar(z.nombre)} <span class="sutil">· ${escapar(fechaCorta(ult.f))}</span></h3>
      <div class="cifras">
        ${ult.venta ? `<div><span>Venta</span><b>${escapar(porM2(ult.venta.med, "venta"))}</b><small>la mitad entre ${escapar(porM2(ult.venta.p25, "venta"))} y ${escapar(porM2(ult.venta.p75, "venta"))} · ${entero(ult.venta.n)} avisos</small></div>` : ""}
        ${ult.arriendo ? `<div><span>Arriendo</span><b>${escapar(porM2(ult.arriendo.med, "arriendo"))}</b><small>${entero(ult.arriendo.n)} avisos</small></div>` : ""}
        ${ult.rentabilidad ? `<div><span>Rentabilidad bruta</span><b>${pct(ult.rentabilidad, 1)}</b><small>al año, típica de la zona</small></div>` : ""}
      </div>
      ${linea(serie, "venta")}
      <p class="sutil">${serie.length < 2 ? "La tendencia aparece cuando haya más de una semana de datos." : escapar(tendencia || `${serie.length} semanas de datos`)}</p>
    </article>`;
  }).join("") || `<p class="vacio">Agrega zonas en Ajustes.</p>`;
}

$("#boton-csv").addEventListener("click", () => {
  const c = calculo();
  const col = ["operacion", "zona", "barrio", "precio", "m2", "precio_m2", "habitaciones", "banos", "parqueaderos", "estrato", "piso", "antiguedad", "administracion",
    "publicado", "en_predio_desde", "retirado", "descuento_vs_parecidos", "parecidos", "precio_esperado", "rentabilidad_bruta", "rebaja", "guardado", "lat", "lon", "enlace"];
  const filas = c.todos.map((a) => {
    const v = valoracion(a);
    return [a.op, nombreZona(a.zona), a.barrio, a.precio, a.m2, Math.round(ppm(a)), a.hab, a.ban, a.gar, a.est, a.piso, ANTIGUEDAD[a.ant]?.texto, a.adm,
      a.creado, a.desde, a.fin, v.descuento != null ? v.descuento.toFixed(3) : "", v.n || "", v.esperado ? Math.round(v.esperado) : "", v.rentabilidad ? v.rentabilidad.toFixed(4) : "",
      rebaja(a) ? rebaja(a).toFixed(3) : "", marcaDe(a.id).estado === "guardado" ? "sí" : "", a.lat, a.lon, a.link ? SITIO + a.link : ""];
  });
  const csv = [col, ...filas].map((f) => f.map((x) => {
    const s = x == null ? "" : String(x);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const enlace = Object.assign(document.createElement("a"), { href: url, download: `predio-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});

// ---------- sincronización ----------
const TEXTO_SYNC = {
  [ESTADOS.SIN_CONFIGURAR]: "Sin conectar",
  [ESTADOS.BLOQUEADO]: "Falta contraseña",
  [ESTADOS.SINCRONIZADO]: "Sincronizado",
  [ESTADOS.PENDIENTE]: "Guardando…",
  [ESTADOS.SINCRONIZANDO]: "Sincronizando…",
  [ESTADOS.ERROR]: "Error",
  [ESTADOS.SIN_CONEXION]: "Sin conexión",
};

function pintarEstadoSync(e, mensaje) {
  const b = $("#boton-sync");
  b.dataset.estado = e;
  $(".texto", b).textContent = TEXTO_SYNC[e] || e;
  b.title = mensaje || TEXTO_SYNC[e] || "";
  const avisos = $("#avisos");
  if (e === ESTADOS.ERROR) {
    avisos.innerHTML = `<div class="aviso alerta mv-aviso"><p><b>No se pudo sincronizar.</b> ${escapar(mensaje)}</p>
      <button class="boton mv-presiona" data-accion-app="reintentar">Reintentar</button></div>`;
  } else if (e === ESTADOS.BLOQUEADO) {
    avisos.innerHTML = `<div class="aviso alerta mv-aviso"><p>${escapar(mensaje || "Escribe tu contraseña de cifrado para sincronizar en este dispositivo.")}</p>
      <button class="boton mv-presiona primario" data-accion-app="desbloquear">Escribir contraseña</button></div>`;
  } else if (e === ESTADOS.SIN_CONFIGURAR) {
    avisos.innerHTML = `<div class="aviso mv-aviso"><p>Para que el revisor lea Fincaraíz cada semana, compare precios y te avise al celular, conecta tu repo privado <b>predio-datos</b>.</p>
      <button class="boton mv-presiona primario" data-accion-app="conectar">Conectar</button></div>`;
  } else avisos.innerHTML = "";
  if ($("#dialogo-ajustes").open) { pintarAjustesSync(); pintarAjustesRevisor(); }
  pintarRevisor();
}

let temporizadorToast;
function mostrarToast(texto, { largo = false } = {}) {
  document.querySelector(".toast")?.remove();
  const t = document.createElement("div");
  t.className = "toast mv-aviso";
  t.setAttribute("role", "status");
  t.innerHTML = `<span>${escapar(texto)}</span>`;
  (document.querySelector("dialog[open]") || document.body).append(t);
  clearTimeout(temporizadorToast);
  temporizadorToast = setTimeout(() => (MV() ? MV().quitar(t) : t.remove()), largo ? 7000 : 3500);
}

// ---------- clics generales ----------
document.addEventListener("click", (e) => {
  if (e.target.closest("#boton-buscar")) { buscarAhora(); return; }
  const b = e.target.closest("[data-accion-app]");
  if (b) {
    switch (b.dataset.accionApp) {
      case "conectar": abrirConectar(); break;
      case "desbloquear": case "reintentar": case "sincronizar-ya": sync.sincronizar({ interactivo: true }); break;
      case "ajustes-ntfy": abrirAjustes().then(() => $("#form-ntfy").scrollIntoView({ block: "start" })); break;
      case "ajustes-rangos": abrirAjustes().then(() => $("#form-rangos").scrollIntoView({ block: "start" })); break;
      case "reintentar-fincaraiz":
        datos.ajustes.reintentarFincaraiz = Date.now();
        guardar();
        mostrarToast("Listo: en la próxima búsqueda vuelvo a intentar una vez. Si bloquea de nuevo, paro otra vez.", { largo: true });
        break;
      case "olvidar-clave":
        if (confirm("¿Olvidar la contraseña en este dispositivo? Se pedirá otra vez al sincronizar.")) sync.olvidarContrasena();
        break;
      case "desconectar":
        if (confirm("¿Desconectar este dispositivo de GitHub? Tus datos siguen en GitHub y el revisor sigue leyendo; solo este dispositivo deja de sincronizar.")) sync.desconectar();
        break;
    }
  }
  if (e.target.matches("[data-cerrar]")) e.target.closest("dialog").close();
});

document.querySelectorAll("dialog").forEach((d) =>
  d.addEventListener("click", (e) => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  })
);

// ---------- ajustes ----------
$("#boton-ajustes").addEventListener("click", abrirAjustes);
$("#boton-sync").addEventListener("click", () => {
  if (sync.estado === ESTADOS.SIN_CONFIGURAR) abrirConectar();
  else sync.sincronizar({ interactivo: true });
});

async function abrirAjustes() {
  $("#version").textContent = VERSION;
  pintarAjustesZonas();
  pintarAjustesRangos();
  pintarAjustesApariencia();
  pintarAjustesNtfy();
  pintarAjustesRevisor();
  pintarAjustesSync();
  if (!$("#dialogo-ajustes").open) $("#dialogo-ajustes").showModal();
}

function pintarAjustesApariencia() {
  for (const b of $("#opciones-tema").children) b.setAttribute("aria-pressed", String(b.dataset.tema === temaDispositivo()));
  $("#seccion-tono").classList.toggle("oculto", datos.ajustes.estilo !== "sobrio" || !window.Apariencia);
  if (window.Apariencia) {
    window.Apariencia.pintarTonos($("#opciones-tono"), () => aplicarApariencia());
    window.Apariencia.pintarMovimiento($("#opciones-movimiento"));
  }
  $("#opciones-estilo").innerHTML = ESTILOS.map((x) => `<button type="button" class="estilo-opcion" data-estilo="${x.id}" aria-pressed="${x.id === datos.ajustes.estilo}">
    <span class="mini" style="background:${x.muestra[0]}" aria-hidden="true"><i style="background:${x.muestra[1]}"></i><i style="background:${x.muestra[2]}"></i><i style="background:${x.muestra[3]}"></i></span>
    <span class="nombre-estilo" style="font-family:${x.letra};font-weight:${x.peso}">${x.nombre}</span></button>`).join("");
}
$("#opciones-tema").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tema]");
  if (!b) return;
  try { localStorage.setItem(K_TEMA, b.dataset.tema); } catch {}
  conCirculo(e, aplicarApariencia);
  pintarAjustesApariencia();
});
$("#opciones-estilo").addEventListener("click", (e) => {
  const b = e.target.closest("[data-estilo]");
  if (!b) return;
  datos.ajustes.estilo = b.dataset.estilo;
  conCirculo(e, aplicarApariencia);
  pintarAjustesApariencia();
  guardar();
});

// El color nuevo se extiende en círculo desde el botón que tocaste (si el movimiento está en Completo).
function conCirculo(evento, cambio) {
  if (MV()) MV().cambiarTema(evento, cambio); else cambio();
}

// --- zonas ---
function estadoZona(z) {
  const e = datos.zonas[slug(z.nombre)];
  if (z.activa === false) return { texto: "En pausa", tono: "" };
  if (!e?.leidaEn) return { texto: "Se lee en la próxima búsqueda", tono: "" };
  if (e.reconocida === false) return { texto: `Fincaraíz no la reconoce${e.lugar ? ` (entendió «${e.lugar}»)` : ""}. Prueba escribirla como aparece en el sitio.`, tono: "alerta" };
  if (e.error) return { texto: e.error, tono: "alerta" };
  const n = [e.venta?.total != null ? `${entero(e.venta.total)} en venta` : null, e.arriendo?.total != null ? `${entero(e.arriendo.total)} en arriendo` : null].filter(Boolean).join(" · ");
  const parcial = e.venta?.completa === false || e.arriendo?.completa === false ? " · lectura parcial (zona muy grande)" : "";
  return { texto: `${e.lugar ? `Fincaraíz: ${e.lugar} · ` : ""}${n || "sin avisos"} · leída ${hace(e.leidaEn)}${parcial}`, tono: "" };
}
function pintarAjustesZonas() {
  $("#lista-zonas").innerHTML = datos.ajustes.zonas.map((z, i) => {
    const e = estadoZona(z);
    return `<div class="fuente-fila" data-zona-i="${i}">
      <div class="fuente-texto"><b>${escapar(z.nombre)}</b><span class="sutil ${e.tono === "alerta" ? "texto-alerta" : ""}">${escapar(e.texto)}</span></div>
      <div class="fuente-botones">
        <button type="button" class="boton mv-presiona boton-chico" data-zona-pausa>${z.activa === false ? "Reanudar" : "Pausar"}</button>
        <button type="button" class="boton mv-presiona boton-chico fantasma" data-zona-quitar title="Quitar">✕</button>
      </div></div>`;
  }).join("") || `<p class="vacio">Sin zonas. Agrega al menos una.</p>`;
}
$("#lista-zonas").addEventListener("click", (e) => {
  const f = e.target.closest("[data-zona-i]");
  if (!f) return;
  const i = Number(f.dataset.zonaI);
  const z = datos.ajustes.zonas[i];
  if (e.target.closest("[data-zona-pausa]")) z.activa = z.activa === false;
  else if (e.target.closest("[data-zona-quitar]")) {
    if (!confirm(`¿Quitar ${z.nombre}? Sus avisos dejan de seguirse (los que guardaste se quedan).`)) return;
    datos.ajustes.zonas.splice(i, 1);
  } else return;
  guardar();
  cache = null;
  pintarAjustesZonas();
  pintar();
});
$("#form-zona").addEventListener("submit", (e) => {
  e.preventDefault();
  const nombre = e.target.nombre.value.trim().replace(/\s+/g, " ");
  if (!slug(nombre)) return;
  if (datos.ajustes.zonas.some((z) => slug(z.nombre) === slug(nombre))) { mostrarToast("Ya tienes esa zona."); return; }
  datos.ajustes.zonas.push({ nombre, activa: true });
  datos.ajustes.reintentarZonas = Date.now();
  guardar();
  e.target.reset();
  pintarAjustesZonas();
  pintar();
  mostrarToast(`${nombre} se lee en la próxima búsqueda`);
});

// --- rangos y avisos ---
const aNumero = (s) => {
  const t = String(s || "").trim().replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const enMillones = (n) => (n ? String(Math.round((n / 1e6) * 100) / 100).replace(".", ",") : "");
function pintarAjustesRangos() {
  const f = $("#form-rangos");
  const a = datos.ajustes;
  f.compraMin.value = enMillones(a.compra?.min);
  f.compraMax.value = enMillones(a.compra?.max);
  f.arriendoMin.value = enMillones(a.arriendo?.min);
  f.arriendoMax.value = enMillones(a.arriendo?.max);
  f.umbral.value = Math.round(a.umbral * 100);
  f.avisarCompra.checked = a.avisarCompra !== false;
  f.avisarArriendo.checked = !!a.avisarArriendo;
}
let temporizadorRangos;
function leerRangos() {
  const f = $("#form-rangos");
  const a = datos.ajustes;
  // Si escribes un número muy grande, se entiende que lo pusiste en pesos y no en millones.
  const m = (s) => { const n = aNumero(s); return n >= 1e5 ? n : n * 1e6; };
  const rango = (x, y) => { const min = m(x), max = m(y); return min || max ? { min, max } : null; };
  a.compra = rango(f.compraMin.value, f.compraMax.value);
  a.arriendo = rango(f.arriendoMin.value, f.arriendoMax.value);
  const u = Number(f.umbral.value);
  if (u >= 3 && u <= 50) a.umbral = u / 100;
  a.avisarCompra = f.avisarCompra.checked;
  a.avisarArriendo = f.avisarArriendo.checked;
}
for (const ev of ["input", "change"]) {
  $("#form-rangos").addEventListener(ev, () => {
    clearTimeout(temporizadorRangos);
    temporizadorRangos = setTimeout(() => { leerRangos(); guardar(); cache = null; pintar(); }, 700);
  });
}
$("#form-rangos").addEventListener("submit", (e) => e.preventDefault());

// --- ntfy ---
function pintarAjustesNtfy() {
  const f = $("#form-ntfy");
  const a = datos.ajustes;
  f.servidor.value = a.ntfyServidor || "https://ntfy.sh";
  f.tema.value = a.ntfyTema || "";
  f.tema.placeholder = "Toca «Generar mi tema»";
  f.token.value = a.ntfyToken || "";
  $("#boton-generar-tema").textContent = a.ntfyTema ? "Generar un tema nuevo" : "Generar mi tema";
  $("#info-ntfy").textContent = "";
}
let temporizadorNtfy;
$("#form-ntfy").addEventListener("input", () => {
  clearTimeout(temporizadorNtfy);
  temporizadorNtfy = setTimeout(() => {
    const f = $("#form-ntfy");
    datos.ajustes.ntfyServidor = f.servidor.value.trim() || "https://ntfy.sh";
    datos.ajustes.ntfyTema = f.tema.value.trim();
    datos.ajustes.ntfyToken = f.token.value.trim();
    guardar();
    pintarRevisor();
  }, 600);
});
$("#form-ntfy").addEventListener("submit", (e) => e.preventDefault());
$("#boton-generar-tema").addEventListener("click", () => {
  if (datos.ajustes.ntfyTema && !confirm("¿Cambiar de tema? Tendrás que suscribirte al nuevo en el celular.")) return;
  datos.ajustes.ntfyTema = temaAleatorio();
  guardar();
  pintarAjustesNtfy();
  pintarRevisor();
});
$("#boton-copiar-tema").addEventListener("click", async () => {
  const tema = $("#form-ntfy").tema.value.trim();
  if (!tema) return;
  try { await navigator.clipboard.writeText(tema); mostrarToast("Tema copiado"); }
  catch { $("#form-ntfy").tema.select(); }
});
$("#boton-probar-aviso").addEventListener("click", async () => {
  clearTimeout(temporizadorNtfy);
  const f = $("#form-ntfy");
  const servidor = (f.servidor.value.trim() || "https://ntfy.sh").replace(/\/+$/, "");
  const tema = f.tema.value.trim();
  const info = $("#info-ntfy");
  if (!tema) { info.textContent = "Primero genera tu tema."; return; }
  datos.ajustes.ntfyServidor = servidor;
  datos.ajustes.ntfyTema = tema;
  datos.ajustes.ntfyToken = f.token.value.trim();
  guardar();
  info.textContent = "Enviando…";
  try {
    const headers = { "Content-Type": "application/json" };
    if (datos.ajustes.ntfyToken) headers.Authorization = `Bearer ${datos.ajustes.ntfyToken}`;
    const r = await fetch(servidor + "/", {
      method: "POST",
      headers,
      body: JSON.stringify({ topic: tema, title: "Predio", message: "¡Listo! Así te llegarán las buenas ofertas y las rebajas de lo que guardes.", tags: ["house"], priority: 3 }),
    });
    info.textContent = r.ok ? "Enviado. Si no te llegó, revisa que estés suscrito a ese mismo tema y servidor." : `El servidor respondió ${r.status}.${r.status === 401 || r.status === 403 ? " Revisa el token de acceso." : ""}`;
  } catch {
    info.textContent = "No pude conectar con el servidor de ntfy.";
  }
});

// --- revisor ---
function pintarAjustesRevisor() {
  const c = configGithub();
  const t = textoRevisor();
  const dueno = c?.owner || "tu-usuario";
  $("#ajustes-revisor").innerHTML = `
    <p class="info-sync"><span class="revisor-punto en-linea" data-tono="${t.tono}"></span> ${escapar(t.texto)}${rondas.ultima?.url ? ` · <a href="${escapar(rondas.ultima.url)}" target="_blank" rel="noopener">ver en GitHub</a>` : ""}</p>
    <ol class="pasos">
      <li>Abre <a href="https://github.com/${encodeURIComponent(dueno)}/${encodeURIComponent(repoApp())}/settings/secrets/actions" target="_blank" rel="noopener">${escapar(repoApp())} → Settings → Secrets and variables → Actions</a>.</li>
      <li>Crea el secreto <code>PREDIO_TOKEN</code> con el mismo token que pusiste en esta app.</li>
      <li>Crea el secreto <code>PREDIO_CLAVE</code> con tu contraseña de cifrado de Predio.</li>
      <li>Vuelve aquí y toca <b>Buscar ahora</b> para la primera lectura.</li>
    </ol>
    <p class="ayuda">Lee Fincaraíz cada lunes a las 5:23 a. m. (hora de Bogotá): una página cada 6 segundos, respetando su robots.txt, y cada zona como mucho una vez cada ${DIAS_ENTRE_LECTURAS} días aunque toques «Buscar ahora». Si el sitio bloquea, para y te avisa. Guarda solo lo del inmueble (precio, área, estrato, barrio), nunca datos de quien publica. El registro de cada lectura es público pero solo dice cuántas páginas leyó; lo demás va cifrado a predio-datos.</p>`;
}

function pintarAjustesSync() {
  const c = sync.config;
  const info = $("#info-sync");
  const botones = $("#botones-sync");
  if (!c) {
    info.textContent = "No está conectada: el revisor no puede leer por ti ni guardar lo que encuentra.";
    botones.innerHTML = `<button class="boton mv-presiona primario" data-accion-app="conectar">Conectar con GitHub</button>`;
    return;
  }
  const cuandoSync = sync.ultimaSincronizacion ? new Date(sync.ultimaSincronizacion).toLocaleString("es-CO") : "aún no";
  info.innerHTML = `Conectada a <code>${escapar(c.usuario)}/${escapar(c.repo)}</code> · ${escapar(TEXTO_SYNC[sync.estado])} · última sincronización: ${escapar(cuandoSync)}`;
  botones.innerHTML = `
    <button class="boton mv-presiona" data-accion-app="sincronizar-ya">Sincronizar ahora</button>
    ${sync.estado === ESTADOS.BLOQUEADO ? `<button class="boton mv-presiona" data-accion-app="desbloquear">Escribir contraseña</button>` : ""}
    <button class="boton mv-presiona" data-accion-app="conectar">Cambiar conexión</button>
    <button class="boton mv-presiona" data-accion-app="olvidar-clave">Olvidar contraseña aquí</button>
    <button class="boton mv-presiona peligro" data-accion-app="desconectar">Desconectar</button>`;
}

// ---------- conectar / contraseña ----------
function abrirConectar() {
  const f = $("#form-conectar");
  const c = sync.config;
  if (c) { f.usuario.value = c.usuario; f.repo.value = c.repo; }
  $("#error-conectar").textContent = "";
  $("#dialogo-conectar").showModal();
}
$("#form-conectar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const boton = $("#boton-conectar-ok");
  boton.disabled = true;
  boton.textContent = "Probando…";
  $("#error-conectar").textContent = "";
  try {
    $("#dialogo-conectar").close();
    await sync.configurar({ usuario: f.usuario.value, repo: f.repo.value, token: f.token.value });
    f.token.value = "";
    if (sync.estado === ESTADOS.SINCRONIZADO) mostrarToast("Conectado con GitHub");
    consultarRondas();
  } catch (err) {
    $("#error-conectar").textContent = err.message || String(err);
    $("#dialogo-conectar").showModal();
  } finally {
    boton.disabled = false;
    boton.textContent = "Conectar";
  }
});

function pedirContrasena({ isNew }) {
  return new Promise((resolver) => {
    const dlg = $("#dialogo-desbloquear");
    const f = $("#form-desbloquear");
    f.reset();
    $("#titulo-contrasena").textContent = isNew ? "Crea una contraseña de cifrado" : "Escribe tu contraseña de cifrado";
    $("#texto-contrasena").textContent = isNew
      ? "Cifra tus datos antes de subirlos a GitHub. Usa una solo para Predio: también la vas a poner como secreto del revisor. Si la pierdes, no se puede recuperar."
      : "Es la contraseña con la que cifraste Predio en tu otro dispositivo.";
    $("#repetir-contrasena").classList.toggle("oculto", !isNew);
    f.repetir.required = !!isNew;
    $("#error-desbloquear").textContent = "";
    const terminar = (valor) => {
      f.removeEventListener("submit", enviar);
      dlg.removeEventListener("close", cerrar);
      if (dlg.open) dlg.close();
      resolver(valor);
    };
    const enviar = (e) => {
      e.preventDefault();
      if (isNew && f.contrasena.value.length < 8) { $("#error-desbloquear").textContent = "Usa al menos 8 caracteres."; return; }
      if (isNew && f.contrasena.value !== f.repetir.value) { $("#error-desbloquear").textContent = "Las contraseñas no coinciden."; return; }
      terminar(f.contrasena.value);
    };
    const cerrar = () => terminar(null);
    f.addEventListener("submit", enviar);
    dlg.addEventListener("close", cerrar);
    dlg.showModal();
    f.contrasena.focus();
  });
}

// ---------- arranque ----------
aplicarApariencia();
listo = true;
pintar();
pintarEstadoSync(sync.estado, sync.mensaje);
sync.iniciar();
consultarRondas();
function abrirDelHash() {
  const m = /^#i=(.+)$/.exec(location.hash);
  if (m) { vista = "ofertas"; pintarVista(); abrirInmueble(decodeURIComponent(m[1])); }
  else if (location.hash === "#mercado") { vista = "mercado"; pintarVista(); }
}
abrirDelHash();
window.addEventListener("hashchange", abrirDelHash);

setInterval(() => {
  if (document.visibilityState !== "visible") return;
  consultarRondas();
  if (!pedido) sync.sincronizar();
}, 3 * 60 * 1000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { consultarRondas(); pintar(); } });

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
