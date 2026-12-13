// Predio · cómo se leen las páginas de búsqueda de Fincaraíz.
//
// Cada página de resultados trae sus avisos en el JSON de Next.js (__NEXT_DATA__), 21 por página.
// De cada aviso se guarda SOLO lo del inmueble: precio, área, habitaciones, estrato, barrio, ubicación
// aproximada y el enlace. Nunca la descripción, la dirección, ni datos de quien publica (nombre,
// teléfono, correo, inmobiliaria): no hacen falta para comparar precios y pueden ser datos personales.

export const SITIO = "https://www.fincaraiz.com.co";

// Lo que GitHub Actions dice ser al pedir cada página.
export const AGENTE = "Mozilla/5.0 (compatible; Predio/0.1; uso personal, una lectura semanal lenta)";

export const OPERACIONES = { venta: "venta", arriendo: "arriendo" };

export function slug(texto) {
  return String(texto || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/ñ/g, "n").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export const urlBusqueda = (operacion, zonaSlug) => `${SITIO}/${operacion}/apartamentos/${zonaSlug}/bogota`;
export const urlPagina = (base, n) => (n <= 1 ? base : `${base.replace(/\/+$/, "")}/pagina${n}`);

// ¿La respuesta parece un bloqueo (captcha, «acceso denegado», demasiadas visitas)?
export function pareceBloqueo(status, html) {
  if ([401, 403, 429, 503].includes(status)) return true;
  const inicio = String(html || "").slice(0, 20000).toLowerCase();
  return /captcha|cf-chl|cf_chl|incapsula|_incapsula_resource|access denied|acceso denegado|are you a robot|unusual traffic/.test(inicio)
    && !inicio.includes("__next_data__");
}

export function leerNextData(html) {
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(String(html || ""));
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

function decodificarBase64(b64) {
  if (typeof Buffer !== "undefined") return Buffer.from(b64, "base64").toString("utf8");
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

// Qué lugar entendió Fincaraíz para esta búsqueda (sirve para saber si reconoció el barrio o localidad).
export function lugarBuscado(datos) {
  try {
    const q = JSON.parse(decodificarBase64(datos.query.hashed));
    const l = q?.filters?.locations?.value || [];
    return l.map((x) => ({ nombre: x.name, tipo: String(x.type || "").toLowerCase() }));
  } catch {
    return [];
  }
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const pos = (v) => { const n = num(v); return n && n > 0 ? n : null; };
const redondear = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

// Antigüedad según Fincaraíz (código → texto y años aproximados para comparar).
export const ANTIGUEDAD = {
  1: { texto: "Menos de 1 año", anios: 0 },
  2: { texto: "1 a 8 años", anios: 5 },
  3: { texto: "9 a 15 años", anios: 12 },
  4: { texto: "16 a 30 años", anios: 23 },
  5: { texto: "Más de 30 años", anios: 35 },
};

function fichaTecnica(x, campo) {
  const f = (Array.isArray(x.technicalSheet) ? x.technicalSheet : []).find((t) => t && t.field === campo);
  return f ? f.value : null;
}

// Un aviso de Fincaraíz → el registro compacto de Predio (o null si no sirve para comparar).
export function normalizar(x, { zona }) {
  if (!x || typeof x !== "object") return null;
  const op = x.operation_type_id === 1 || x.operation_type?.id === 1 ? "venta" : x.operation_type_id === 2 || x.operation_type?.id === 2 ? "arriendo" : null;
  if (!op) return null;
  if ((x.property_type_id ?? x.property_type?.id) !== 2) return null; // solo apartamentos
  if (x.isProject || x.isProjectUnit || x.hidePrice || x.price?.hidePrice || x.sold || x.deleted || x.draft) return null;
  const precio = pos(x.price?.amount);
  const m2 = pos(x.m2Built) || pos(x.m2) || pos(x.m2apto);
  if (!precio || !m2) return null;
  const loc = x.locations || {};
  const principal = loc.location_main?.location_type === "neighbourhood" ? loc.location_main.name : null;
  const barrio = principal || loc.neighbourhood?.[0]?.name || null;
  const ant = num(x.antiquity);
  const estado = fichaTecnica(x, "construction_state_name");
  const link = typeof x.link === "string" && x.link.startsWith("/") ? x.link : null;
  const r = {
    op, zona,
    precio,
    adm: x.commonExpenses?.hidePrice ? null : pos(x.commonExpenses?.amount),
    m2: redondear(m2, 1),
    hab: num(x.bedrooms),
    ban: num(x.bathrooms),
    gar: num(x.garage),
    est: num(x.stratum) && x.stratum >= 1 && x.stratum <= 6 ? x.stratum : null,
    piso: num(x.floor),
    ant: ANTIGUEDAD[ant] ? ant : null,
    nuevo: estado === "Nuevo" ? true : undefined,
    barrio: barrio ? String(barrio).slice(0, 60) : null,
    localidad: loc.locality?.[0]?.name ? String(loc.locality[0].name).slice(0, 40) : null,
    lat: redondear(num(x.latitude), 5),
    lon: redondear(num(x.longitude), 5),
    link,
    creado: /^\d{4}-\d{2}-\d{2}/.test(x.created_at || "") ? x.created_at.slice(0, 10) : null,
  };
  for (const k of Object.keys(r)) if (r[k] == null) delete r[k];
  return { id: `fr${x.id}`, ...r };
}

// Lee una página de resultados ya descargada.
export function leerPagina(html, { zona }) {
  const datos = leerNextData(html);
  const sf = datos?.props?.pageProps?.fetchResult?.searchFast;
  if (!sf || !Array.isArray(sf.data)) return null;
  const info = sf.paginatorInfo || {};
  const avisos = [];
  for (const x of sf.data) {
    const n = normalizar(x, { zona });
    if (n) avisos.push(n);
  }
  return {
    avisos,
    leidos: sf.data.length,
    total: num(info.total),
    paginas: num(info.lastPage) || 1,
    actual: num(info.currentPage) || 1,
    lugar: lugarBuscado(datos),
  };
}

// ¿El lugar que entendió Fincaraíz corresponde a la zona pedida?
export function zonaReconocida(lugar, nombreZona) {
  const s = slug(nombreZona);
  return lugar.some((l) => slug(l.nombre) === s || slug(l.nombre).startsWith(s) || s.startsWith(slug(l.nombre)));
}
