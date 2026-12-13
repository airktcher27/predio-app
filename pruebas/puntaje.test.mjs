import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizar, leerPagina, zonaReconocida, pareceBloqueo, slug, urlPagina } from "../js/fincaraiz.js";
import { valorar, indexar, sinCopias, esBuena, mediana, parecidos, rebaja, resumenZona } from "../js/puntaje.js";
import { aviso, pagina } from "./ayuda.mjs";
import { parsearRobots, permitido } from "../js/robots.js";

test("normalizar guarda solo lo del inmueble", () => {
  const n = normalizar(aviso(1, { precio: 400e6, m2: 60 }), { zona: "teusaquillo" });
  assert.equal(n.id, "fr1");
  assert.equal(n.op, "venta");
  assert.equal(n.precio, 400e6);
  assert.equal(n.barrio, "Galerías");
  const texto = JSON.stringify(n);
  for (const prohibido of ["300 123", "Fulano", "Calle 1", "description", "owner", "address"]) assert.ok(!texto.includes(prohibido), prohibido);
});

test("normalizar descarta lo que no sirve", () => {
  assert.equal(normalizar(aviso(2, { precio: 0, m2: 50 }), { zona: "x" }), null);
  assert.equal(normalizar({ ...aviso(3, { precio: 1, m2: 50 }), property_type_id: 1 }, { zona: "x" }), null);
  assert.equal(normalizar({ ...aviso(4, { precio: 1, m2: 50 }), isProject: true }, { zona: "x" }), null);
  assert.equal(normalizar(aviso(5, { op: 2, precio: 2e6, m2: 50 }), { zona: "x" }).op, "arriendo");
});

test("leer página y reconocer la zona", () => {
  const html = pagina([aviso(1, { precio: 3e8, m2: 50 }), aviso(2, { precio: 4e8, m2: 60 })], { ultima: 5, total: 100, lugar: "Castilla", tipo: "NEIGHBOURHOOD" });
  const p = leerPagina(html, { zona: "castilla" });
  assert.equal(p.avisos.length, 2);
  assert.equal(p.paginas, 5);
  assert.equal(p.total, 100);
  assert.ok(zonaReconocida(p.lugar, "Castilla"));
  assert.ok(!zonaReconocida(p.lugar, "Chapinero"));
  assert.equal(leerPagina("<html>nada</html>", { zona: "x" }), null);
});

test("bloqueos", () => {
  assert.ok(pareceBloqueo(403, ""));
  assert.ok(pareceBloqueo(200, "<html>Please solve this CAPTCHA</html>"));
  assert.ok(!pareceBloqueo(200, pagina([])));
});

test("slug y paginación", () => {
  assert.equal(slug("Niza Córdoba"), "niza-cordoba");
  assert.equal(slug("Usaquén"), "usaquen");
  assert.equal(urlPagina("https://x/venta/apartamentos/teusaquillo/bogota", 1), "https://x/venta/apartamentos/teusaquillo/bogota");
  assert.equal(urlPagina("https://x/venta/apartamentos/teusaquillo/bogota", 3), "https://x/venta/apartamentos/teusaquillo/bogota/pagina3");
});

test("robots", () => {
  const g = parsearRobots("User-agent: *\nDisallow: /*-y-*\nAllow: /venta/*san-andres-y-providencia\nDisallow: /apps/\n\nUser-agent: MalBot\nDisallow: /");
  assert.ok(permitido(g, "Predio", "/venta/apartamentos/teusaquillo/bogota/pagina2"));
  assert.ok(!permitido(g, "Predio", "/apps/x"));
  assert.ok(!permitido(g, "Predio", "/venta/casas-y-lotes"));
  assert.ok(permitido(g, "Predio", "/venta/apartamentos/san-andres-y-providencia"));
});

function mercado() {
  const l = [];
  // 20 apartamentos de 60 m² estrato 3 a ~6 M/m² (360 M) y uno muy barato.
  for (let i = 0; i < 20; i++) l.push({ ...normalizar(aviso(100 + i, { precio: (5.6e6 + i * 4e4) * 60, m2: 60 }), { zona: "teusaquillo" }) });
  l.push(normalizar(aviso(999, { precio: 4.8e6 * 60, m2: 60 }), { zona: "teusaquillo" }));
  for (let i = 0; i < 12; i++) l.push(normalizar(aviso(500 + i, { op: 2, precio: (30000 + i * 500) * 60, m2: 60 }), { zona: "teusaquillo" }));
  return l;
}

test("valorar: descuento frente a parecidos y rentabilidad", () => {
  const l = mercado();
  const idx = indexar(sinCopias(l).lista);
  const barato = l.find((a) => a.id === "fr999");
  const v = valorar(barato, idx);
  assert.equal(v.nivel, 1);
  assert.equal(v.n, 20);
  assert.ok(v.descuento > 0.17 && v.descuento < 0.2, String(v.descuento));
  assert.ok(esBuena(barato, v));
  assert.ok(v.rentabilidad > 0.07 && v.rentabilidad < 0.1, String(v.rentabilidad));
  const normal = valorar(l.find((a) => a.id === "fr110"), idx);
  assert.ok(Math.abs(normal.descuento) < 0.05);
  assert.ok(!esBuena(l[10], normal));
});

test("sin parecidos suficientes no opina; demasiado barato es sospechoso", () => {
  const l = mercado().slice(0, 5);
  const idx = indexar(l);
  assert.equal(valorar(l[0], idx).nivel, null);
  const m = mercado();
  m.push(normalizar(aviso(777, { precio: 2e6 * 60, m2: 60 }), { zona: "teusaquillo" }));
  const v = valorar(m.at(-1), indexar(m));
  assert.ok(v.sospechoso);
  assert.ok(!esBuena(m.at(-1), v));
});

test("copias del mismo apartamento cuentan una vez", () => {
  const a = normalizar(aviso(1, { precio: 3e8, m2: 60 }), { zona: "z" });
  const b = { ...a, id: "fr2", precio: 2.995e8 };
  const { lista, copias } = sinCopias([a, b]);
  assert.equal(lista.length, 1);
  assert.equal(copias.get("fr2"), 2);
  // y una copia no se usa como su propio parecido
  const grupo = [b, ...mercado()];
  assert.ok(!parecidos(a, grupo).lista.some((x) => x.id === "fr2"));
});

test("rebaja e indicadores de zona", () => {
  assert.equal(rebaja({ precio: 90, hist: [["2026-01-01", 100], ["2026-02-01", 90]] }), 0.1);
  assert.equal(rebaja({ precio: 100, hist: [["2026-01-01", 100]] }), 0);
  const r = resumenZona(mercado(), "teusaquillo");
  assert.equal(r.venta.n, 21);
  assert.ok(r.rentabilidad > 0.05);
  assert.equal(mediana([3, 1, 2]), 2);
});
