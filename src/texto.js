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

// Idioma de un mensaje: cuenta palabras típicas de cada lengua. Los saludos sueltos («Hello Dani»,
// «Bonjour») no cuentan: mucha gente saluda en inglés y escribe en español. Devuelve null si no hay
// señal clara (un «ok», un emoji, un nombre): entonces se mantiene el idioma que ya traía la persona.
const IDIOMAS = {
  es: { nombre: 'español', palabras: 'que de el la los las para por con hay donde como quiero tengo mi mis un una es en y del al esta estoy estamos vamos hacer comer dormir dias tardes noches porfa favor gracias cuanto cual cuales planes plan ninos nino hijo hija esposo esposa pueblo algo puedo quisiera recomiendas recomienda tienes hoy manana noche cerca lejos ir llegar hotel donde cuesta precio' },
  en: { nombre: 'inglés', palabras: 'the is are what where how i you to for and we my can do does there any with want kids please thanks thank need would like looking good best place places today tomorrow night near far get from our your this that which recommend' },
  fr: { nombre: 'francés', palabras: 'le les des est je vous nous pour avec une du ou quoi chemin merci voudrais aller il y a ce cette mon ma mes faire manger dormir aujourd demain soir ici bien tres pas sont peut' },
  de: { nombre: 'alemán', palabras: 'ich und der die das ist wir nicht mit wo gibt es ein eine fur mochte danke bitte heute morgen abend gut kann wie was nach zum zur' },
  it: { nombre: 'italiano', palabras: 'il che di per sono vorrei dove grazie gli della cosa ce questo questa oggi domani sera fare mangiare dormire anche molto buona' },
  pt: { nombre: 'portugués', palabras: 'voce nao onde obrigado obrigada com uma eu quero tem para fazer comer dormir hoje amanha noite muito aqui estou estamos meu minha' },
};
const SALUDOS = new Set('hello hi hey hola bonjour salut hallo ciao ola oi ok okay dani buenas buenos good morning'.split(' '));
const LISTAS = Object.fromEntries(Object.entries(IDIOMAS).map(([k, v]) => [k, new Set(v.palabras.split(' '))]));

export function detectarIdioma(texto) {
  const crudo = String(texto || '');
  const puntos = Object.fromEntries(Object.keys(IDIOMAS).map((k) => [k, 0]));
  if (/[¿¡ñ]/i.test(crudo)) puntos.es += 3;
  if (/[ãõç]/i.test(crudo)) { puntos.pt += 2; puntos.fr += 1; }
  if (/[àèùâêîôûœ]/i.test(crudo)) { puntos.fr += 2; puntos.it += 1; }
  if (/[äöüß]/i.test(crudo)) puntos.de += 3;
  for (const p of normalizar(crudo).split(/[^a-z]+/)) {
    if (!p || SALUDOS.has(p)) continue;
    for (const [k, lista] of Object.entries(LISTAS)) if (lista.has(p)) puntos[k] += 1;
  }
  const orden = Object.entries(puntos).sort((a, b) => b[1] - a[1]);
  const [primero, segundo] = orden;
  if (primero[1] < 2 || primero[1] - segundo[1] < 2) return null;
  return primero[0];
}
export const nombreIdioma = (codigo) => IDIOMAS[codigo]?.nombre || '';
