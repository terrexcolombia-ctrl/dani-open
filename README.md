# dani-open

An open-source engine for a WhatsApp assistant that guides travelers to the places and people of a small town. It runs **Dani**, the assistant of [¿Cuál es el plan?](https://cualeselplan.co) in Santander, Colombia. MIT license. Docs below are in Spanish.

**Status: version 0.3 (December 2026).** Tested against the real model (text and voice notes, six languages). It has not yet replaced the engine in production: a trial on a test WhatsApp number comes first.

---

## Qué es

Un programa pequeño que conecta un número de WhatsApp con un modelo de lenguaje y con el conocimiento de tu pueblo, escrito en archivos de texto. Alguien escribe «¿qué hago mañana?» y el asistente propone un plan con lugares y negocios reales, y avisa a tu equipo cuando hace falta una persona.

Está hecho para que un pueblo lo monte sin depender de una plataforma:

- **El conocimiento es tuyo y es texto.** Carpetas de Markdown que cualquiera puede leer y corregir.
- **Cualquier modelo.** Habla con toda API compatible con OpenAI: OpenRouter, un proveedor directo o un modelo propio en tu servidor (Ollama, vLLM).
- **Pocas piezas.** Node.js, dos dependencias y SQLite, que ya viene incluido en Node. Sin base de datos externa.

## Por qué es rápido

1. **Lee solo lo que la pregunta necesita.** Las reglas van siempre; los datos de los pueblos se buscan en un índice local y se envía únicamente lo relevante. Con el conocimiento real de ¿Cuál es el plan? (15 municipios, unos 171.000 tokens), cada mensaje envía en promedio unos 16.800 tokens: 10 veces menos. La búsqueda tarda entre 2 y 14 milisegundos y no usa ningún servicio externo.
2. **Las reglas se guardan en caché** en los modelos que lo permiten, así no se procesan completas en cada mensaje.
3. **Espera corta y adaptable.** Junta los mensajes seguidos de una persona esperando 1,5 segundos tras el último (6 como máximo), en vez de un tiempo fijo largo.
4. **Los planes largos no se bloquean:** se parten en varios mensajes sin cortar frases ni enlaces.

Mídelo con tus propios datos: `node scripts/medir.js <carpeta-conocimiento> preguntas.json`.

## Empezar

Necesitas Node.js 22.13 o más reciente.

```bash
git clone https://github.com/terrexcolombia-ctrl/dani-open.git
cd dani-open
npm install
cp .env.example .env     # pon tu LLM_API_KEY
npm run probar           # conversa en la terminal, sin WhatsApp
npm start                # conecta WhatsApp: escanea el código QR que aparece
```

El panel queda en `http://localhost:3000` (define `PANEL_CLAVE`). `GET /salud` responde sin clave, para los monitores.

## Cómo se organiza el conocimiento

```
conocimiento/
  nucleo/            reglas del asistente; van SIEMPRE en el prompt
  pueblos/
    barichara/
      lugares.md     datos del pueblo; se envía solo lo relevante
      _alias.txt     otros nombres que activan este pueblo (uno por línea): guane
  temas/             cualquier otra carpeta funciona igual, sin pueblo asociado
```

- El asistente recuerda de qué pueblo se está hablando en cada conversación.
- Un archivo puede empezar con `<!-- activar: expresión regular -->` para tener prioridad cuando el mensaje coincide (por ejemplo, reglas para dueños de negocio).
- `scripts/partir.js` convierte un archivo grande de «todo en uno» en esta estructura.
- `conocimiento-ejemplo/` trae las reglas públicas de Dani y los lugares de Barichara.

## Herramientas del asistente

| Herramienta | Qué hace |
|---|---|
| `guardarContacto` | Guarda el nombre y notas de la persona para recordarla la próxima vez |
| `avisarEquipo` | Registra un aviso (reserva, consulta, afiliación) y lo envía por WhatsApp a los números de `EQUIPO_WHATSAPP` |

Los avisos sin cerrar se ven en el panel, para que ninguna promesa de «el equipo te escribe» se pierda.

## Notas de voz

Las notas de voz se pasan a texto con un modelo que entiende audio, por la misma API y con la misma clave que el chat (por defecto `google/gemini-3.1-flash-lite` en OpenRouter). El texto entra como un mensaje más, marcado como nota de voz. Para que no confunda los nombres de los lugares, se le dan como pista los pueblos del conocimiento.

- `AUDIO=off` las desactiva. `AUDIO_MAX_SEGUNDOS` (180 por defecto) fija el largo máximo.
- Si no se entiende o falla, la persona recibe un mensaje amable pidiendo que escriba (`MENSAJE_AUDIO_FALLIDO`).

## Fotos

Las fotos se describen con el mismo modelo que entiende audio (`FOTO_MODELO`; `FOTOS=off` las desactiva) y entran como un mensaje más, con lo que la persona haya escrito junto a la foto. Si no se puede ver, la persona recibe `MENSAJE_FOTO_FALLIDA`.

## «Lo atiendo yo»: el equipo toma la conversación

Cuando una persona del equipo responde, el asistente calla en ese chat durante `HUMANO_HORAS` (12 por defecto) y luego retoma con todo el historial. Hay dos formas:

1. **Desde el teléfono vinculado:** escribe en el chat como siempre. El programa distingue lo que envió el asistente de lo que escribió una persona.
2. **Desde el panel:** abre la conversación y usa «Lo atiendo yo» o «Responder como equipo». El botón «Devolverla a Dani» la regresa al asistente antes de tiempo.

## Panel

| Dirección | Qué muestra |
|---|---|
| `/` | Cifras, avisos sin cerrar y lista de conversaciones |
| `/c?id=…` | Una conversación completa, sus avisos (con botón para cerrarlos), «Lo atiendo yo» y responder como equipo |
| `/api/resumen`, `/api/conversaciones`, `/api/mensajes?id=…` | Lo mismo en JSON |
| `/qr` | Código para vincular WhatsApp desde el navegador, sin terminal |
| `/salud` | Estado, sin clave |

Todo pide usuario y clave (`PANEL_USUARIO`, `PANEL_CLAVE`), y los botones rechazan envíos que vengan de otra página. En el mismo computador, `/qr` abre sin clave; `PANEL_LOCAL_SIN_CLAVE=1` abre todo el panel sin clave solo desde ese computador.

## Avisos desde otros sistemas

Una web o un formulario puede avisarle al equipo por WhatsApp sin la clave del panel:

```
POST /api/avisar
Authorization: Bearer <AVISOS_TOKEN>
{"tipo": "calificacion", "texto": "Nueva calificación: 5 estrellas…"}
```

El texto queda guardado como aviso y se envía a los números de `EQUIPO_WHATSAPP`. Sin `AVISOS_TOKEN` (mínimo 16 caracteres) la entrada responde 401.

## Guardas

- Solo se envían enlaces de los dominios de `ENLACES_PERMITIDOS`; cualquier otro bloquea la respuesta y se envía un mensaje de respaldo.
- Si la respuesta contiene el `CANARIO` (una cadena secreta al final de tus reglas), se bloquea: el modelo estaría revelando sus instrucciones.
- Límite de mensajes por minuto por persona.
- `MARCA`: si el modelo traduce el nombre de la marca («¿Cuál es der Plan?»), se devuelve a su forma original.

## Límites conocidos

- Usa WhatsApp Web mediante [Baileys](https://github.com/WhiskeySockets/Baileys), que no es la API oficial de WhatsApp. Sirve para un piloto; un número puede ser restringido por WhatsApp. Un adaptador para la API oficial es el siguiente paso.
- Aún no procesa ubicaciones, stickers ni videos sin texto.
- La búsqueda es por palabras, con sinónimos en español, inglés, francés, italiano, alemán y portugués. No usa vectores; con un conocimiento mucho mayor habría que evaluarlo de nuevo.

## Pruebas

```bash
npm test
```

## Licencia

MIT. El conocimiento de ejemplo está bajo CC BY 4.0, como en [cualeselplan-open](https://github.com/terrexcolombia-ctrl/cualeselplan-open).

## Resultados medidos (7 de diciembre de 2026)

Prueba con el modelo real (`anthropic/claude-haiku-5.5` por OpenRouter), el conocimiento real de ¿Cuál es el plan? y `scripts/evaluar.js`: 24 preguntas sueltas y 18 mensajes en conversaciones de varios turnos, en español, inglés y francés.

| Medida | Resultado |
|---|---|
| Respuestas | 42 de 42 completas, 0 bloqueadas, 0 cortadas |
| Tiempo por respuesta | 2,7 s de promedio; 4,6 s la más lenta |
| Costo por respuesta | unos 0,0011 USD |
| Entrada por mensaje | unos 17.000 tokens, de los cuales unos 10.000 salen de la caché |

Es una prueba de laboratorio, no tráfico real de WhatsApp. Lo que las pruebas enseñaron y quedó en el código: apagar el razonamiento del modelo (consumía el límite de salida), cerrar en la última frase completa si el modelo se corta, conservar la propuesta completa cuando el modelo llama una herramienta, quitar los códigos internos de ficha y verificar cada enlace contra el conocimiento antes de enviarlo (`repararEnlaces`).

## Resultados medidos (9 de diciembre de 2026)

**Notas de voz.** Cuatro notas generadas en español, italiano, alemán y portugués, en OGG/Opus como las de WhatsApp, con `google/gemini-3.1-flash-lite`: las cuatro transcritas palabra por palabra, con los nombres de los pueblos bien escritos gracias a la pista. Unos 1,5 s y 0,0001 USD por nota. Sin la pista, el modelo escribió «Bariloche» y «St. Gilgen».

**Idiomas.** Siete preguntas en italiano, alemán, portugués y una nota de voz en español, con `anthropic/claude-haiku-5.5`: 7 de 7 respondidas en el idioma de la persona, con 2 o 3 opciones y enlaces, 0 bloqueadas, 3,3 s de promedio y unos 0,0014 USD por respuesta.
