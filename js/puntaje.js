// Predio · ¿es buena oferta? Lo usan la app (para mostrar) y el revisor (para avisar). Sin dependencias.
//
// Idea: el precio por m² de un apartamento se compara con el de sus «parecidos»: misma zona y operación,
// estrato, tamaño, habitaciones, antigüedad y parqueadero parecidos. Si no hay suficientes, se va aflojando
// el parecido paso a paso (nivel 1 a 4) y se dice cuál se usó. Con menos de MIN_PARECIDOS no se opina.
//   descuento = 1 − (precio por m² del aviso / mediana de los parecidos)   (0,15 = 15 % más barato)
// Para la compra también se estima el arriendo con los parecidos en arriendo → rentabilidad bruta anual.

export const MIN_PARECIDOS = 8;
export const UMBRAL_POR_DEFECTO = 0.12;
export const SOSPECHOSO = 0.45; // más barato que esto suele ser error, remate, cuota parte o derecho de uso

export const ppm = (a) => a.precio / a.m2;

export function mediana(v) {
  const s = v.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function percentil(v, p) {
  const s = v.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const i = (s.length - 1) * p;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

const cerca = (a, b, f) => a / b >= 1 / f && a / b <= f;
const igualSi = (x, y) => x == null || y == null || x === y;
const conParq = (a) => (a.gar == null ? null : a.gar > 0);

const NIVELES = [
  // 1: casi gemelo
  (a, b) => b.est != null && a.est != null && b.est === a.est && cerca(a.m2, b.m2, 1.25) && igualSi(a.hab, b.hab) && igualSi(a.ant, b.ant) && igualSi(conParq(a), conParq(b)),
  // 2: mismo estrato y tamaño parecido
  (a, b) => (a.est == null || b.est === a.est) && cerca(a.m2, b.m2, 1.33),
  // 3: estrato vecino
  (a, b) => (a.est == null || b.est == null || Math.abs(b.est - a.est) <= 1) && cerca(a.m2, b.m2, 1.4),
  // 4: solo la zona y un tamaño no tan distinto
  (a, b) => cerca(a.m2, b.m2, 1.6),
];
export const TEXTO_NIVEL = {
  1: "mismo estrato, tamaño, habitaciones, antigüedad y parqueadero",
  2: "mismo estrato y tamaño parecido",
  3: "estrato vecino y tamaño parecido",
  4: "misma zona y tamaño no tan distinto",
};

// Huella para reconocer el mismo apartamento publicado por varias inmobiliarias.
const huellas = new WeakMap();
export function huellaCopia(a) {
  let h = huellas.get(a);
  if (h) return h;
  h = calcularHuella(a);
  huellas.set(a, h);
  return h;
}
function calcularHuella(a) {
  const geo = a.lat != null && a.lon != null ? `${a.lat.toFixed(3)},${a.lon.toFixed(3)}` : a.barrio || "";
  return [a.op, a.zona, a.est ?? "", a.hab ?? "", Math.round(a.m2), Math.round(a.precio / (a.op === "venta" ? 1e6 : 1e4)), geo].join("|");
}

// Agrupa copias: devuelve los avisos sin repetir (se queda con el más barato) y cuántas copias tiene cada uno.
export function sinCopias(lista) {
  const grupos = new Map();
  for (const a of lista) {
    const h = huellaCopia(a);
    const g = grupos.get(h);
    if (!g) grupos.set(h, { mejor: a, n: 1 });
    else { g.n++; if (a.precio < g.mejor.precio) g.mejor = a; }
  }
  const copias = new Map();
  for (const g of grupos.values()) copias.set(g.mejor.id, g.n);
  return { lista: [...grupos.values()].map((g) => g.mejor), copias };
}

// Índice por operación y zona, para no recorrer todo cada vez.
export function indexar(lista) {
  const idx = new Map();
  for (const a of lista) {
    if (a.fin || !(a.precio > 0) || !(a.m2 > 0)) continue;
    const k = `${a.op}|${a.zona}`;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push(a);
  }
  return idx;
}

export function parecidos(a, grupo, { op = a.op, min = MIN_PARECIDOS } = {}) {
  const propia = calcularHuella({ ...a, op });
  const base = (grupo || []).filter((b) => b.id !== a.id && b.op === op && huellaCopia(b) !== propia);
  for (let i = 0; i < NIVELES.length; i++) {
    const l = base.filter((b) => NIVELES[i](a, b));
    if (l.length >= min) return { lista: l, nivel: i + 1 };
  }
  return { lista: [], nivel: null };
}

export function rebaja(a) {
  const h = Array.isArray(a.hist) ? a.hist : [];
  const primero = h.length ? h[0][1] : null;
  const propia = primero && primero > a.precio ? (primero - a.precio) / primero : 0;
  return propia > 0.005 ? propia : 0;
}

// Valoración de un aviso frente a sus parecidos. idx = indexar(todos los avisos sin copias).
export function valorar(a, idx) {
  const grupo = idx.get(`${a.op}|${a.zona}`) || [];
  const { lista, nivel } = parecidos(a, grupo);
  const r = { n: lista.length, nivel, rebaja: rebaja(a) };
  if (a.m2 < 20) r.sospechoso = "área muy pequeña";
  if (nivel) {
    const v = lista.map(ppm);
    r.ppmMed = mediana(v);
    r.p25 = percentil(v, 0.25);
    r.p75 = percentil(v, 0.75);
    r.esperado = r.ppmMed * a.m2;
    r.descuento = 1 - ppm(a) / r.ppmMed;
    // Qué tan abajo queda entre sus parecidos (0 = el más barato).
    r.posicion = v.filter((x) => x < ppm(a)).length / v.length;
    if (r.descuento > SOSPECHOSO) r.sospechoso = "demasiado barato: revisa si es remate, cuota parte, error o derecho de uso";
  }
  if (a.op === "venta") {
    const alq = parecidos(a, idx.get(`arriendo|${a.zona}`) || [], { op: "arriendo" });
    if (alq.nivel) {
      r.rentaEst = mediana(alq.lista.map(ppm)) * a.m2;
      r.rentaN = alq.lista.length;
      r.rentabilidad = (r.rentaEst * 12) / a.precio;
    }
  }
  return r;
}

export function esBuena(a, v, { umbral = UMBRAL_POR_DEFECTO } = {}) {
  return !!(v && v.nivel && !v.sospechoso && v.descuento >= umbral && !a.fin);
}

export function enRango(a, rango) {
  if (!rango) return true;
  const { min, max } = rango;
  return (!(min > 0) || a.precio >= min) && (!(max > 0) || a.precio <= max);
}

// Resumen del mercado de una zona (para la serie semanal).
export function resumenZona(lista, zona) {
  const de = (op) => lista.filter((a) => a.zona === zona && a.op === op && !a.fin && a.precio > 0 && a.m2 >= 20);
  const v = de("venta").map(ppm);
  const al = de("arriendo").map(ppm);
  const r = {};
  if (v.length) r.venta = { n: v.length, med: Math.round(mediana(v)), p25: Math.round(percentil(v, 0.25)), p75: Math.round(percentil(v, 0.75)) };
  if (al.length) r.arriendo = { n: al.length, med: Math.round(mediana(al)) };
  if (r.venta && r.arriendo) r.rentabilidad = Math.round(((r.arriendo.med * 12) / r.venta.med) * 10000) / 10000;
  return r;
}
