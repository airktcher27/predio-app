// Cómo se parten los datos de Predio en registros para sincronizar (módulo común).
//   ajustes/general        estilo, zonas, rangos, umbral, avisos        → los escribe la app
//   marcas/<idInmueble>    lo que decidiste de cada aviso (guardado…)   → los escribe la app
//   inmuebles/<id>         cada apartamento leído (sin datos de quien    → los escribe el revisor
//                          publica) con su historial de precio
//   zonas/<slug>           cómo le fue al revisor con cada zona          → los escribe el revisor
//   mercado/<slug>         serie semanal de precios por m² de la zona    → los escribe el revisor
//   fuente/fincaraiz       si Fincaraíz bloqueó al revisor               → los escribe el revisor
//   alertas/enviadas       qué avisos al celular ya se mandaron          → los escribe el revisor
//   resumen/ultimo         lo que lee la tarjeta de Inicio               → los escribe el revisor
//   revisor/ultimo         la última ronda                               → los escribe el revisor
// Al estar separados, la app y el revisor nunca se pisan.

const COLECCIONES_APP = ["marcas"];
const COLECCIONES_REVISOR = ["inmuebles", "zonas", "mercado"];
const UNICOS = { fuente: "fincaraiz", alertas: "enviadas", resumen: "ultimo", revisor: "ultimo" };

export function aRegistros(d) {
  const regs = [{ col: "ajustes", id: "general", ...d.ajustes }];
  for (const col of [...COLECCIONES_APP, ...COLECCIONES_REVISOR]) {
    for (const [id, v] of Object.entries(d[col] || {})) regs.push({ col, id, ...v });
  }
  for (const [col, id] of Object.entries(UNICOS)) if (d[col]) regs.push({ col, id, ...d[col] });
  return regs;
}

export const sin = (r) => {
  const { col, id, updatedAt, dev, deleted, ...resto } = r;
  return resto;
};

export function desdeRegistros(regs) {
  const d = { ajustes: {} };
  for (const col of [...COLECCIONES_APP, ...COLECCIONES_REVISOR]) d[col] = {};
  for (const col of Object.keys(UNICOS)) d[col] = null;
  for (const r of regs) {
    if (r.deleted) continue;
    if (r.col === "ajustes" && r.id === "general") d.ajustes = sin(r);
    else if (UNICOS[r.col] === r.id) d[r.col] = sin(r);
    else if (d[r.col] && typeof d[r.col] === "object" && !(r.col in UNICOS)) d[r.col][r.id] = sin(r);
  }
  return d;
}

export const DEL_REVISOR = [...COLECCIONES_REVISOR, ...Object.keys(UNICOS)];
export const ES_UNICO = (col) => col in UNICOS;
