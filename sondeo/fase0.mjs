// Fase 0: comprueba qué fuentes responden desde GitHub Actions.
// No guarda nombres, teléfonos ni datos de vendedores. Pocas llamadas, con pausa entre ellas.
import { writeFile, readFile } from 'node:fs/promises';
import { parsearRobots, permitido } from './robots.mjs';

const ajustes = JSON.parse(await readFile(new URL('../ajustes.json', import.meta.url), 'utf8'));

const UA = 'rastreador-fase0 (uso personal; contacto en el repo)';
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const informe = { fecha: new Date().toISOString(), fuentes: {} };

async function pedir(url, opciones = {}) {
  await pausa(1500);
  try {
    const r = await fetch(url, { ...opciones, headers: { 'User-Agent': UA, ...(opciones.headers || {}) } });
    const texto = await r.text();
    let json = null;
    try { json = JSON.parse(texto); } catch {}
    return { ok: r.ok, estado: r.status, json, texto: json ? null : texto.slice(0, 300) };
  } catch (e) {
    return { ok: false, estado: 0, error: String(e.message || e) };
  }
}

// ---------- Mercado Libre ----------
async function mercadoLibre() {
  const res = { pasos: [] };
  let token = null;
  const id = process.env.ML_APP_ID, secreto = process.env.ML_APP_SECRET;
  if (id && secreto) {
    const t = await pedir('https://api.mercadolibre.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secreto }),
    });
    res.pasos.push({ paso: 'token', estado: t.estado, ok: !!t.json?.access_token });
    token = t.json?.access_token || null;
  } else {
    res.pasos.push({ paso: 'token', nota: 'sin ML_APP_ID/ML_APP_SECRET: se prueba sin token' });
  }
  const cab = token ? { Authorization: `Bearer ${token}` } : {};

  const cat = await pedir('https://api.mercadolibre.com/categories/MCO1459', { headers: cab });
  res.pasos.push({ paso: 'categoria', estado: cat.estado, nombre: cat.json?.name ?? null });

  const base = 'https://api.mercadolibre.com/sites/MCO/search?category=MCO1459&limit=5';
  const b1 = await pedir(base, { headers: cab });
  res.pasos.push({ paso: 'busqueda', estado: b1.estado, total: b1.json?.paging?.total ?? null, mensaje: b1.json?.message ?? b1.texto ?? null });
  if (b1.ok) {
    const filtros = [...(b1.json.available_filters || []), ...(b1.json.filters || [])];
    const estados = filtros.find((f) => f.id === 'state')?.values || [];
    const bogota = estados.find((v) => /bogot/i.test(v.name));
    res.bogota = bogota ? { id: bogota.id, nombre: bogota.name, avisos: bogota.results ?? null } : null;
    if (bogota) {
      const b2 = await pedir(`${base}&state=${bogota.id}`, { headers: cab });
      const r0 = b2.json?.results?.[0];
      res.pasos.push({ paso: 'busqueda_bogota', estado: b2.estado, total: b2.json?.paging?.total ?? null });
      // Solo los nombres de campos y atributos disponibles, no datos del vendedor.
      res.campos_aviso = r0 ? Object.keys(r0).filter((k) => !/seller/i.test(k)) : [];
      res.atributos = r0 ? (r0.attributes || []).map((a) => a.id) : [];
      // Filtros que ofrece Mercado Libre para Bogotá: operación, ciudad/localidad y barrio.
      const fb = [...(b2.json?.available_filters || []), ...(b2.json?.filters || [])];
      res.filtros_disponibles = fb.map((f) => f.id);
      const operacion = fb.find((f) => /operation/i.test(f.id))?.values || [];
      const lugares = fb.filter((f) => /city|neighborhood/i.test(f.id)).flatMap((f) => (f.values || []).map((v) => ({ filtro: f.id, ...v })));
      res.zonas = ajustes.zonas.map((z) => {
        const hallado = lugares.find((v) => v.name?.toLowerCase().includes(z.toLowerCase()));
        return { zona: z, filtro: hallado?.filtro ?? null, id: hallado?.id ?? null, avisos: hallado?.results ?? null };
      });
      // Conteos por zona y operación dentro de los rangos de precio de ajustes.json.
      const venta = operacion.find((v) => /venta/i.test(v.name));
      const arriendo = operacion.find((v) => /arriendo|alquiler/i.test(v.name));
      res.conteos = [];
      for (const z of res.zonas.filter((z) => z.id)) {
        for (const [nombre, op, rango] of [['compra', venta, ajustes.compra], ['arriendo', arriendo, ajustes.arriendo]]) {
          if (!op) continue;
          const c = await pedir(`${base}&state=${bogota.id}&${z.filtro}=${z.id}&${operacion.length ? fb.find((f) => /operation/i.test(f.id)).id : 'OPERATION'}=${op.id}&price=${rango.min}-${rango.max}`, { headers: cab });
          res.conteos.push({ zona: z.zona, tipo: nombre, estado: c.estado, avisos: c.json?.paging?.total ?? null });
        }
      }
    }
  }
  return res;
}

// ---------- Catastro Bogotá (valor de referencia m² de terreno por manzana) ----------
async function catastro() {
  const capa = 'https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services/catastro/valorreferencia/MapServer/0/query';
  const conteo = await pedir(`${capa}?where=1%3D1&returnCountOnly=true&f=json`);
  const muestra = await pedir(`${capa}?where=1%3D1&outFields=MANCODIGO,V_REF,ANO&returnGeometry=false&resultRecordCount=3&f=json`);
  const anos = await pedir(`${capa}?where=1%3D1&outFields=ANO&returnDistinctValues=true&returnGeometry=false&f=json`);
  return {
    conteo: { estado: conteo.estado, manzanas: conteo.json?.count ?? null },
    muestra: { estado: muestra.estado, filas: (muestra.json?.features || []).map((f) => f.attributes) },
    anos: { estado: anos.estado, valores: (anos.json?.features || []).map((f) => f.attributes?.ANO).slice(0, 20) },
  };
}

// ---------- Datos Abiertos Bogotá (predios, CKAN) ----------
async function datosAbiertos() {
  const p = await pedir('https://datosabiertos.bogota.gov.co/api/3/action/package_show?id=predios-bogota');
  const recursos = (p.json?.result?.resources || []).map((r) => ({ nombre: r.name, formato: r.format, url: r.url, actualizado: r.last_modified || r.created }));
  return { estado: p.estado, recursos: recursos.slice(-4) };
}


// ---------- Fincaraíz (respetando robots.txt, pocas páginas, sin datos de anunciantes) ----------
function bloqueo(r) {
  if (!r) return 'sin respuesta';
  if (r.estado === 403 || r.estado === 429 || r.estado === 503) return `estado ${r.estado}`;
  if (r.texto && /captcha|cf-chl|challenge|access denied|incapsula/i.test(r.texto)) return 'página de verificación';
  return null;
}
async function fincaraiz() {
  const res = { paginas: [] };
  const rob = await fetch('https://www.fincaraiz.com.co/robots.txt', { headers: { 'User-Agent': UA } }).then(async (r) => ({ estado: r.status, texto: await r.text() })).catch((e) => ({ estado: 0, texto: '', error: String(e) }));
  res.robots = { estado: rob.estado };
  if (rob.estado !== 200) { res.conclusion = 'no se pudo leer robots.txt; no se sigue'; return res; }
  const grupos = parsearRobots(rob.texto);
  const rutas = [
    ...ajustes.zonas.map((z) => `/venta/apartamentos/${encodeURIComponent(z.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-'))}/bogota`),
    '/venta/apartamentos/bogota',
    '/arriendo/apartamentos/bogota',
  ].slice(0, 5);
  for (const ruta of rutas) {
    if (!permitido(grupos, UA, ruta)) { res.paginas.push({ ruta, robots: 'no permitido' }); continue; }
    await pausa(8000);
    let r;
    try {
      const x = await fetch('https://www.fincaraiz.com.co' + ruta, { headers: { 'User-Agent': UA, Accept: 'text/html' } });
      r = { estado: x.status, texto: await x.text() };
    } catch (e) { r = { estado: 0, texto: '', error: String(e) }; }
    const b = bloqueo({ estado: r.estado, texto: r.texto?.slice(0, 5000) });
    const info = { ruta, robots: 'permitido', estado: r.estado, bloqueo: b };
    if (!b && r.estado === 200) {
      const m = r.texto.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      info.next_data = !!m;
      if (m) {
        try {
          const d = JSON.parse(m[1]);
          // Busca la primera lista de avisos y guarda solo los nombres de sus campos.
          const listas = [];
          (function rec(o, camino, prof) {
            if (!o || typeof o !== 'object' || prof > 9) return;
            if (Array.isArray(o) && o.length && typeof o[0] === 'object' && o[0] && ('price' in o[0] || 'precio' in o[0] || 'area' in o[0] || 'm2' in o[0])) listas.push({ camino, n: o.length, campos: Object.keys(o[0]).filter((k) => !/phone|tel|email|owner|contact|user|client|seller|agent|whats/i.test(k)) });
            for (const [k, v] of Object.entries(o)) rec(v, camino + '.' + k, prof + 1);
          })(d, '', 0);
          info.listas = listas.slice(0, 3);
          const total = JSON.stringify(d).match(/"(?:total|totalResults|total_count|count)"\s*:\s*(\d+)/);
          info.total_aprox = total ? Number(total[1]) : null;
        } catch (e) { info.error_json = String(e.message || e); }
      }
    }
    res.paginas.push(info);
    if (b) { res.conclusion = `bloqueado (${b}); se deja de intentar`; break; }
  }
  if (!res.conclusion) res.conclusion = res.paginas.some((p) => p.next_data) ? 'se puede leer con baja frecuencia' : 'respondió, pero sin datos estructurados';
  return res;
}

informe.fuentes.mercadolibre = await mercadoLibre();
informe.fuentes.catastro = await catastro();
informe.fuentes.datos_abiertos = await datosAbiertos();
informe.fuentes.fincaraiz = await fincaraiz();

await writeFile('informe-fase0.json', JSON.stringify(informe, null, 2));
console.log(JSON.stringify(informe, null, 2));
