// Lector sencillo de robots.txt: grupos por User-agent, Allow/Disallow con * y $ (gana la regla más larga).
export function parsearRobots(texto) {
  const grupos = [];
  let actual = null, ultimaFueAgente = false;
  for (const linea of texto.split(/\r?\n/)) {
    const l = linea.replace(/#.*$/, '').trim();
    if (!l) continue;
    const i = l.indexOf(':');
    if (i < 0) continue;
    const clave = l.slice(0, i).trim().toLowerCase();
    const valor = l.slice(i + 1).trim();
    if (clave === 'user-agent') {
      if (!ultimaFueAgente) { actual = { agentes: [], reglas: [] }; grupos.push(actual); }
      actual.agentes.push(valor.toLowerCase());
      ultimaFueAgente = true;
    } else if ((clave === 'allow' || clave === 'disallow') && actual) {
      actual.reglas.push({ permitir: clave === 'allow', patron: valor });
      ultimaFueAgente = false;
    } else {
      ultimaFueAgente = false;
    }
  }
  return grupos;
}

function aRegex(patron) {
  const fin = patron.endsWith('$');
  const cuerpo = (fin ? patron.slice(0, -1) : patron).replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp('^' + cuerpo + (fin ? '$' : ''));
}

export function permitido(grupos, agente, ruta) {
  const a = agente.toLowerCase();
  let grupo = grupos.filter((g) => g.agentes.some((x) => x !== '*' && a.includes(x)));
  if (!grupo.length) grupo = grupos.filter((g) => g.agentes.includes('*'));
  const reglas = grupo.flatMap((g) => g.reglas).filter((r) => r.patron !== '');
  let mejor = null;
  for (const r of reglas) {
    if (aRegex(r.patron).test(ruta)) {
      if (!mejor || r.patron.length > mejor.patron.length || (r.patron.length === mejor.patron.length && r.permitir)) mejor = r;
    }
  }
  return mejor ? mejor.permitir : true;
}
