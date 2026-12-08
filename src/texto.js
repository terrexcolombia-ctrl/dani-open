// Utilidades de texto: normalizar, partir en palabras y estimar tokens.
const VACIAS = new Set(('a al algo como con cual cuando de del donde el ella ellos en entre es esta este esto hay la las le les lo los mas me mi muy no nos o para pero por que quiero se si sin sobre su sus te tu un una uno unos y ya hola buenas gracias favor puedo quisiera ' +
  'the a an and or to of in on for is are i we you my me what where how can do want with at it this that').split(/\s+/));

export function normalizar(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// Raíz muy simple: quita plurales y terminaciones comunes. Basta para emparejar "hoteles" con "hotel".
function raiz(p) {
  if (p.length > 5 && p.endsWith('es')) return p.slice(0, -2);
  if (p.length > 4 && p.endsWith('s')) return p.slice(0, -1);
  return p;
}

export function palabras(s) {
  const out = [];
  for (const p of normalizar(s).split(/[^a-z0-9ñ]+/)) {
    if (p.length < 3 || VACIAS.has(p)) continue;
    out.push(raiz(p));
  }
  return out;
}

// Estimación gruesa, calibrada con modelos Claude recientes en español: un token son unos 2,1 caracteres.
export function tokensAprox(s) {
  return Math.ceil(String(s).length / 2.1);
}
