// Páginas falsas de Fincaraíz para las pruebas (misma forma que __NEXT_DATA__).
export function aviso(id, { op = 1, precio, m2, est = 3, hab = 2, gar = 1, ant = 3, lat = 4.64, lon = -74.07, barrio = "Galerías", localidad = "Teusaquillo", extra = {} }) {
  return {
    id, operation_type_id: op, property_type_id: 2, price: { amount: precio, hidePrice: false }, m2Built: m2, m2, bedrooms: hab, bathrooms: 2, garage: gar,
    stratum: est, antiquity: ant, floor: 4, latitude: lat, longitude: lon, link: `/apto/${id}`, created_at: "2026-11-01",
    description: "Llame al 300 123 4567", owner: { name: "Fulano", phone: "3001234567" }, address: "Calle 1 # 2-3",
    commonExpenses: { amount: 400000 }, technicalSheet: [{ field: "construction_state_name", value: "Usado" }],
    locations: { location_main: { name: barrio, location_type: "neighbourhood" }, locality: [{ name: localidad }], neighbourhood: [{ name: barrio }] },
    ...extra,
  };
}
export function pagina(avisos, { actual = 1, ultima = 1, total = avisos.length, lugar = "Teusaquillo", tipo = "LOCALITY" } = {}) {
  const query = { hashed: Buffer.from(JSON.stringify({ filters: { locations: { value: [{ name: lugar, type: tipo }] } } })).toString("base64") };
  const datos = { props: { pageProps: { fetchResult: { searchFast: { data: avisos, paginatorInfo: { currentPage: actual, lastPage: ultima, total, perPage: 21 } } } } }, query, page: "/searchPage" };
  return `<!doctype html><html><head></head><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(datos)}</script></body></html>`;
}
export const respuesta = (texto, { status = 200, url = "" } = {}) => ({
  ok: status >= 200 && status < 300, status, url,
  headers: new Map([["content-type", "text/html"]]),
  arrayBuffer: async () => new TextEncoder().encode(texto).buffer,
});
