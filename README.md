# Rastreador de apartamentos en Bogotá: fase 0

Sondeo de fuentes desde GitHub Actions. Ejecuta "Fase 0 - sondeo de fuentes" a mano y revisa `informe-fase0.json`.

- Mercado Libre: API oficial, categoría Inmuebles (MCO1459). Prueba sin token y, si existen los secretos ML_APP_ID y ML_APP_SECRET, con token de aplicación.
- Catastro Bogotá: servicio REST del valor de referencia por m² de terreno por manzana.
- Datos Abiertos Bogotá: recursos del conjunto "Predios Bogotá D.C."

No se recogen Ciencuadras ni Metrocuadrado (sus términos o su robots.txt no lo permiten). Fincaraíz: solo páginas que su robots.txt permite, pocas y con pausas; si responde con bloqueo o verificación, se detiene.
No se guardan datos personales de vendedores.

`ajustes.json` guarda tus zonas (puedes agregar más barrios o localidades) y tus rangos de compra y arriendo.
