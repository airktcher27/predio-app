import { test } from "node:test";
import assert from "node:assert/strict";
import { revisarTodo, memoria } from "../revisor/recolectar.mjs";
import { aviso, pagina, respuesta } from "./ayuda.mjs";

const DIA = 864e5;
const T0 = Date.parse("2026-12-14T10:30:00Z");

function sitio({ bloquear = false, robots = "User-agent: *\nDisallow: /apps/\n", precioBarato = 4.8e6 * 70 } = {}) {
  const pedidos = [];
  const ntfy = [];
  const fetchFn = async (url, op = {}) => {
    pedidos.push(url);
    if (url.startsWith("https://ntfy.sh")) { ntfy.push(JSON.parse(op.body)); return respuesta("{}"); }
    if (url.includes("catastrobogota")) return respuesta(JSON.stringify({ features: [
      { attributes: { MANCODIGO: "006101001", V_REF: 2.2e6, ANO: Date.UTC(2026, 0, 1) } },
      { attributes: { MANCODIGO: "006101001", V_REF: 2.0e6, ANO: Date.UTC(2025, 0, 1) } },
      { attributes: { MANCODIGO: "006101001", V_REF: 1.5e6, ANO: Date.UTC(2021, 0, 1) } },
    ] }));
    if (url.endsWith("/robots.txt")) return respuesta(robots);
    if (bloquear) return respuesta("<html>Please complete the CAPTCHA</html>", { status: 403 });
    const u = new URL(url);
    const pag = Number(/pagina(\d+)$/.exec(u.pathname)?.[1] || 1);
    const zona = u.pathname.split("/")[3];
    const lugar = { teusaquillo: "Teusaquillo", castilla: "Castilla", chapinero: "Chapinero" }[zona] || "Bogotá";
    if (u.pathname.startsWith("/venta/")) {
      if (zona !== "teusaquillo") return respuesta(pagina([], { lugar }));
      const l = [];
      for (let i = 0; i < 10; i++) l.push(aviso(pag * 100 + i, { precio: (5.6e6 + i * 4e4) * 70, m2: 70, lat: 4.64 + i / 1000 }));
      if (pag === 2) l.push(aviso(999, { precio: precioBarato, m2: 70 }));
      return respuesta(pagina(l, { actual: pag, ultima: 2, total: 21, lugar }), { url });
    }
    if (zona !== "teusaquillo") return respuesta(pagina([], { lugar }));
    const l = [];
    for (let i = 0; i < 12; i++) l.push(aviso(5000 + i, { op: 2, precio: (30000 + i * 500) * 70, m2: 70 }));
    return respuesta(pagina(l, { lugar }), { url });
  };
  return { fetchFn, pedidos, ntfy };
}

const ajustes = (extra = {}) => ({ col: "ajustes", id: "general", updatedAt: 1, dev: "app", deleted: false,
  zonas: [{ nombre: "Teusaquillo", activa: true }, { nombre: "Narnia", activa: true }],
  compra: { min: 250e6, max: 900e6 }, arriendo: { min: 1.5e6, max: 4e6 }, ntfyTema: "predio-prueba", ...extra });

async function ronda(store, s, t) {
  const r = await revisarTodo({ store, fetchFn: s.fetchFn, ahora: () => t, pausa: 0, urlApp: "https://x.github.io/predio-app/" });
  await store.putRecords(r.cambios);
  return r;
}
const registros = async (store, col) => (await store.getAllRecords()).filter((r) => r.col === col && !r.deleted);

test("una ronda: lee, guarda sin datos personales, valora y avisa", async () => {
  const store = memoria();
  await store.putRecords([ajustes()]);
  const s = sitio();
  const r = await ronda(store, s, T0);
  assert.equal(r.bloqueo, false);
  const inm = await registros(store, "inmuebles");
  assert.equal(inm.length, 21 + 12);
  assert.ok(!JSON.stringify(inm).match(/300 123|Fulano|Calle 1/));
  const barato = inm.find((x) => x.id === "fr999");
  assert.deepEqual(barato.hist, [["2026-12-14", 4.8e6 * 70]]);
  assert.equal(barato.cat.v, 2.2e6);
  assert.equal(barato.cat.var1, 0.1);
  const zonas = await registros(store, "zonas");
  assert.equal(zonas.find((z) => z.id === "narnia").reconocida, false);
  assert.equal(zonas.find((z) => z.id === "teusaquillo").venta.total, 21);
  assert.equal(s.ntfy.length, 1);
  assert.match(s.ntfy[0].title, /Buena oferta/);
  assert.match(s.ntfy[0].click, /#i=fr999$/);
  const res = (await registros(store, "resumen"))[0];
  assert.equal(res.compra, 1);
  assert.equal(res.top[0].id, "fr999");
  assert.equal((await registros(store, "mercado")).find((m) => m.id === "teusaquillo").serie.length, 1);
  // Pausa entre páginas: nunca pide páginas que el robots no deja.
  assert.ok(s.pedidos.every((u) => !u.includes("/apps/")));
});

test("no relee antes de 3 días ni repite el aviso; luego avisa la rebaja de un guardado", async () => {
  const store = memoria();
  await store.putRecords([ajustes(), { col: "marcas", id: "fr205", estado: "guardado", updatedAt: 1, dev: "app", deleted: false }]);
  await ronda(store, sitio(), T0);
  const s2 = sitio();
  const r2 = await ronda(store, s2, T0 + DIA);
  assert.equal(r2.paginas, 0);
  assert.equal(s2.ntfy.length, 0);
  // A la semana: el barato bajó aún más y uno de los guardados también
  const s3 = sitio({ precioBarato: 4.5e6 * 70 });
  const base = s3.fetchFn;
  s3.fetchFn = async (url, op) => {
    const r = await base(url, op);
    if (url.includes("/venta/apartamentos/teusaquillo/bogota/pagina2")) {
      const html = new TextDecoder().decode(await r.arrayBuffer());
      const cambiado = html.replace(/"id":209,/, '"id":209,"zz":1,').replace(/"id":205,"operation_type_id":1,"property_type_id":2,"price":\{"amount":\d+/, '"id":205,"operation_type_id":1,"property_type_id":2,"price":{"amount":300000000');
      return respuesta(cambiado, { url });
    }
    return r;
  };
  const r3 = await ronda(store, s3, T0 + 7 * DIA);
  assert.ok(r3.paginas > 0);
  const inm = await registros(store, "inmuebles");
  assert.equal(inm.find((x) => x.id === "fr999").hist.length, 2);
  assert.equal(s3.ntfy.length, 1);
  assert.match(s3.ntfy[0].title, /Bajó de precio uno que guardaste/);
});

test("si Fincaraíz bloquea, para, avisa una vez y no insiste", async () => {
  const store = memoria();
  await store.putRecords([ajustes()]);
  const s = sitio({ bloquear: true });
  const r = await ronda(store, s, T0);
  assert.equal(r.bloqueo, true);
  const paginasPedidas = s.pedidos.filter((u) => u.includes("fincaraiz") && !u.endsWith("robots.txt")).length;
  assert.equal(paginasPedidas, 1);
  assert.equal(s.ntfy.length, 1);
  assert.match(s.ntfy[0].title, /dejó de leer Fincaraíz/);
  const s2 = sitio();
  const r2 = await ronda(store, s2, T0 + 8 * DIA);
  assert.equal(r2.paginas, 0, "no vuelve a intentar sin que se lo pidas");
  // Con «Reintentar» en la app, vuelve a leer.
  await store.putRecords([ajustes({ reintentarFincaraiz: T0 + 9 * DIA, updatedAt: 2 })]);
  const r3 = await ronda(store, sitio(), T0 + 10 * DIA);
  assert.ok(r3.paginas > 0);
  const f = (await registros(store, "fuente"))[0];
  assert.equal(f.bloqueadoEn, null);
});

test("sin rango de compra no opina ni avisa; robots que prohíbe no se lee", async () => {
  const store = memoria();
  await store.putRecords([ajustes({ compra: null, arriendo: null })]);
  const s = sitio();
  const r = await ronda(store, s, T0);
  assert.equal(r.buenas, 0);
  assert.equal(s.ntfy.length, 0);
  const store2 = memoria();
  await store2.putRecords([ajustes()]);
  const s2 = sitio({ robots: "User-agent: *\nDisallow: /venta/\nDisallow: /arriendo/\n" });
  const r2 = await ronda(store2, s2, T0);
  assert.equal(r2.paginas, 0);
  const z = (await registros(store2, "zonas")).find((x) => x.id === "teusaquillo");
  assert.match(z.error, /robots/);
});
