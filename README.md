# Predio

Ofertas de venta y arriendo de apartamentos en tus zonas de Bogotá, comparadas con sus parecidos para saber cuándo un precio es bueno.

- **Ofertas:** cada aviso se compara con los apartamentos parecidos de la misma zona (mismo estrato, tamaño, habitaciones, antigüedad y parqueadero; si hay pocos, se va abriendo la comparación y lo dice). Marca como **buena oferta** lo que está al menos un 12 % por debajo (puedes cambiar ese porcentaje), descarta lo sospechosamente barato (remates, cuota parte, errores), junta los avisos repetidos por varias inmobiliarias y calcula la rentabilidad bruta si lo arrendaras.
- **Mercado:** precio por m² pedido en cada zona, semana a semana, con la rentabilidad típica y enlaces a los índices oficiales (DANE, Banco de la República) y al valor de referencia del suelo de Catastro.
- **Avisos al celular (ntfy):** buenas ofertas nuevas dentro de tu rango y rebajas de lo que guardaste.
- **Zonas editables:** agrega o pausa barrios y localidades en Ajustes.
- **CSV:** descarga todos los avisos para analizarlos en una hoja de cálculo.

Tus datos (zonas, rangos, guardados, notas y avisos leídos) viajan cifrados a tu repo privado `predio-datos`. Este repo solo tiene el código: tu presupuesto nunca está aquí.

## Cómo lee Fincaraíz

El revisor (`.github/workflows/revisor.yml`) corre cada lunes a las 5:23 a. m. de Bogotá y cuando tocas **Buscar ahora**. Va despacio y con cuidado:

- Respeta el `robots.txt` del sitio y se identifica como Predio.
- Lee una página cada 6 segundos, y cada zona como mucho una vez cada 3 días.
- Guarda solo datos del inmueble (precio, área, estrato, barrio, ubicación aproximada). Nunca descripción, dirección exacta ni datos de quien publica.
- Si el sitio bloquea (captcha o acceso denegado), para, te avisa y no vuelve a intentar hasta que se lo pidas en la app.

Ciencuadras y Metrocuadrado no se leen: sus condiciones o su robots.txt no lo permiten.

## Puesta en marcha

1. Haz público este repo (Settings → General → Danger Zone → Change visibility) y activa GitHub Pages (Settings → Pages → Deploy from a branch → `main` / root).
2. Crea un token *fine-grained* (github.com/settings/personal-access-tokens) con acceso a `predio-datos` y `predio-app`:
   - **Contents: Read and write** sobre `predio-datos`.
   - **Actions: Read and write** sobre `predio-app` (para el botón «Buscar ahora»).
3. Abre la app, toca **Conectar**, pega el token y crea tu contraseña de cifrado.
4. En `predio-app` → Settings → Secrets and variables → Actions crea `PREDIO_TOKEN` (el mismo token) y `PREDIO_CLAVE` (tu contraseña de cifrado).
5. En Ajustes → Qué buscas escribe tu rango de compra y de arriendo (en millones).
6. En Ajustes → Avisos al celular toca **Generar mi tema**, suscríbete a ese tema en la app ntfy y toca **Probar aviso**.
7. Toca **Buscar ahora**. La primera lectura tarda alrededor de media hora porque va despacio.

## Pruebas

```
npm test
```

## Novedades de la 0.3.0 · Sobrio y movimiento

- Nuevo estilo **Sobrio**, con su letra incluida (funciona sin internet) y 12 tonos. En Ajustes, la fila **Tono** aparece al elegir Sobrio.
- Nueva fila **Movimiento** en Ajustes: Según el sistema, Completo, Suave o Apagado. Vale para todas tus apps de este equipo.
- Efectos: la pantalla entra por partes al abrir, las filas se levantan al pasar el cursor y aparecen al bajar por la lista, la lista se reacomoda al cambiar filtros u orden, el cambio entre Ofertas y Mercado se desliza, los diálogos y avisos entran suaves, el estilo y el modo cambian en círculo desde el botón, el check de «Guardado» se dibuja y hay un botón para volver arriba.

## Novedades de la 0.2.2 · Más filtros

- En Ofertas hay un apartado «Más filtros», junto a los de estrato y barrio.
- Parqueadero: da igual, con o sin.
- Habitaciones (1, 2, 3, 4 o más) y baños (1, 2, 3 o más). Puedes marcar varias opciones.
- Antigüedad, con los mismos rangos que usa Fincaraíz.
- Área desde y hasta, en m².
- El número junto al título dice cuántos filtros tienes puestos, y «Quitar estos filtros» los borra todos. Se recuerdan en cada dispositivo.

## Novedades de la 0.2.1 · Filtro por estrato

- En Ofertas, una fila de estratos con cuántos avisos tiene cada uno: toca uno o varios para ver solo esos, o «Todos» para quitar el filtro. Se combina con zona, barrio, rango y orden, y se recuerda en este dispositivo.

## Novedades de la 0.2.0 · Filtro por barrio

- En Ofertas, escribe parte del nombre de un barrio (por ejemplo «gale» o «quinta») y la lista se limita a los que coinciden. Debajo salen esos barrios con cuántos avisos tiene cada uno: toca los que quieras para quedarte solo con ellos, y combínalos con los demás filtros (zona, buenas ofertas, rango, orden). La selección se recuerda en este dispositivo.
- Los nombres de barrio se muestran con mayúsculas («Quinta Mutis»), el área sin decimales y «1 baño» en singular.

## Novedades de la 0.1.0 · Predio

- Primera versión: Ofertas, Mercado, zonas editables, puntaje de buena oferta, rentabilidad, valor de suelo de Catastro, avisos por ntfy y CSV.
