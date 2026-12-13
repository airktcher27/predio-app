// Predio · valores de fábrica compartidos por la app y el revisor.
export const VERSION = "0.2.2";
export const ZONAS_POR_DEFECTO = () => [
  { nombre: "Teusaquillo", activa: true },
  { nombre: "Castilla", activa: true },
  { nombre: "Chapinero", activa: true },
];
// Fincaraíz se lee despacio: una página cada PAUSA_MS y cada zona como mucho una vez cada DIAS_ENTRE_LECTURAS.
export const PAUSA_MS = 6000;
export const DIAS_ENTRE_LECTURAS = 3;
export const MAX_PAGINAS = 110; // por zona y operación (21 avisos por página)
export const DIAS_GUARDAR_RETIRADOS = 60;
export const MAX_CATASTRO = 40; // consultas a Catastro por ronda
export const CATASTRO = "https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services/catastro/valorreferencia/MapServer/0/query";
