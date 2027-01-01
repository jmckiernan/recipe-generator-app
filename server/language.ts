// The app's language on the server: which language the AI writes in, and the
// server's own messages in Spanish. The app sends `lang: 'es'` in each request
// body when it runs in Spanish (src/ai/client.ts); anything else means English.

export type Lang = 'en' | 'es';

/** The request's language: body.lang === 'es', else English. */
export function langOf(body: unknown): Lang {
  return body && typeof body === 'object' && (body as { lang?: unknown }).lang === 'es' ? 'es' : 'en';
}

/**
 * Added to a prompt so the AI writes for a Spanish-speaking user. Food names
 * the app matches against the fridge stay English (the app translates units and
 * matches Spanish food names itself).
 */
export function writeInSpanish(fields: string): string {
  return [
    `LANGUAGE: The user reads the app in Spanish. Write ${fields} in natural, neutral Latin American Spanish, addressing the user as "tú".`,
    'Use everyday kitchen Spanish (e.g. "pica la cebolla", "a fuego medio"), not a literal translation.',
  ].join(' ');
}

// The server's messages, English → Spanish. Exact strings first, then patterns
// for the ones with numbers or names in them.
const EXACT: Record<string, string> = {
  'AI is not set up on the server yet (ANTHROPIC_API_KEY is missing).': 'La IA todavía no está configurada en el servidor (falta ANTHROPIC_API_KEY).',
  'The model declined this request. Try rephrasing your extra request.': 'La IA no quiso responder a esto. Intenta pedirlo con otras palabras.',
  'Could not read this image.': 'No se pudo leer esta imagen.',
  'Could not read the receipt. Try again with a clearer, flatter photo or screenshot.': 'No se pudo leer el ticket. Intenta de nuevo con una foto más nítida y con el ticket bien estirado, o una captura de pantalla.',
  'Could not read the order. Try again with clearer screenshots of its list of items.':
    'No se pudo leer el pedido. Intenta de nuevo con capturas de pantalla más nítidas de la lista de productos.',
  'Could not make out the food in this photo. Try again with a closer, brighter photo.': 'No se distingue la comida en esta foto. Intenta de nuevo con una foto más cerca y con más luz.',
  "Could not read the AI's answer. Try again.": 'No se pudo leer la respuesta de la IA. Intenta de nuevo.',
  'The search was declined. Try different wording.': 'No se pudo hacer la búsqueda. Intenta con otras palabras.',
  'Search did not finish. Try again.': 'La búsqueda no terminó. Intenta de nuevo.',
  'Send a full link starting with https://': 'Envía el enlace completo, que empiece con https://',
  'That link is not a public web page.': 'Ese enlace no es una página web pública.',
  'That link is not a web page.': 'Ese enlace no es una página web.',
  'The site sent an empty page.': 'El sitio envió una página vacía.',
  'Too many redirects.': 'Demasiadas redirecciones.',
  'Could not read these lines.': 'No se pudieron leer estas líneas.',
  'Could not read these lines. Try again.': 'No se pudieron leer estas líneas. Intenta de nuevo.',
  'The AI took too long to answer. Try again, or ask for something simpler.': 'La IA tardó demasiado en responder. Intenta de nuevo o pide algo más sencillo.',
  'Busy, try again shortly': 'Hay mucha demanda, intenta de nuevo en un momento',
  'Could not reach the AI. Try again.': 'No se pudo conectar con la IA. Intenta de nuevo.',
  'The AI is having trouble right now. Try again in a minute.': 'La IA está teniendo problemas en este momento. Intenta de nuevo en un minuto.',
  "The server's Claude API key is invalid": 'La clave de la API de Claude del servidor no es válida',
  'Internal error': 'Error interno',
  "YouTube's search limit for today is used up. Try again tomorrow.": 'Ya se acabó el límite de búsquedas de YouTube por hoy. Intenta mañana.',
  "The server's YouTube API key is invalid.": 'La clave de la API de YouTube del servidor no es válida.',
  'YouTube could not find that.': 'YouTube no encontró eso.',
  'YouTube search is not set up on the server yet (YOUTUBE_API_KEY is missing).': 'La búsqueda en YouTube todavía no está configurada en el servidor (falta YOUTUBE_API_KEY).',
  'Could not reach YouTube.': 'No se pudo conectar con YouTube.',
  'Could not reach Brave Search.': 'No se pudo conectar con Brave Search.',
  "The server's Brave Search key is invalid.": 'La clave de Brave Search del servidor no es válida.',
  'Brave Search is busy or out of searches for now. Try again later.': 'Brave Search está ocupado o se quedó sin búsquedas por ahora. Intenta más tarde.',
  'Type something to search for.': 'Escribe algo para buscar.',
  'Type a channel name, @handle, or link.': 'Escribe el nombre de un canal, su @usuario o un enlace.',
  'That is not a YouTube video link.': 'Ese no es un enlace de un video de YouTube.',
  'That video is private, deleted, or not on YouTube.': 'Ese video es privado, se eliminó o no está en YouTube.',
  'That is not an Instagram post link.': 'Ese no es un enlace de una publicación de Instagram.',
  'That Instagram post is private or was deleted.': 'Esa publicación de Instagram es privada o se eliminó.',
  'There is not enough text to read a recipe from.': 'No hay suficiente texto para sacar una receta.',
  'Could not read this text.': 'No se pudo leer este texto.',
  'Could not read the recipe. Try again.': 'No se pudo leer la receta. Intenta de nuevo.',
  'Sign in (Taste → Household) to use AI features.': 'Inicia sesión (Gustos → Hogar) para usar las funciones de IA.',
  'AI features are not enabled for this account.': 'Las funciones de IA no están activadas para esta cuenta.',
  'This feature is turned off for now. Everything else in Already Dinner still works.':
    'Esta función está desactivada por ahora. Todo lo demás de Already Dinner sigue funcionando.',
  "This feature is still being tested and isn't open to everyone yet.": 'Esta función todavía está en pruebas y aún no está abierta para todos.',
  'AI features and YouTube search are turned off for this account.': 'Las funciones de IA y la búsqueda en YouTube están desactivadas para esta cuenta.',
  'This is part of the paid plan. See Taste & settings → Your plan.': 'Esto es parte del plan de pago. Mira Gustos y ajustes → Tu plan.',
  'The AI could not rewrite this recipe.': 'La IA no pudo reescribir esta receta.',
  'AI features are taking a short break. Everything else in Already Dinner still works. Try again a little later.':
    'Las funciones de IA están en una pausa corta. Todo lo demás en Already Dinner sigue funcionando. Intenta de nuevo un poco más tarde.',
  'Already Dinner’s online features are taking a short break for maintenance. Your food, recipes and plans on this phone still work. Try again a little later.':
    'Las funciones en línea de Already Dinner están en una pausa corta por mantenimiento. Tu comida, recetas y planes en este teléfono siguen funcionando. Intenta de nuevo un poco más tarde.',
  "AI features have reached today's limit for the whole app. They start again at midnight UTC; everything else still works.":
    'Las funciones de IA llegaron al límite de hoy para toda la app. Vuelven a la medianoche (UTC); todo lo demás sigue funcionando.',
  'Request too large': 'La solicitud es demasiado grande',
  'Invalid JSON': 'JSON no válido',
  'Not found': 'No encontrado',
};

const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^AI error (\d+)$/, (m) => `Error de la IA ${m[1]}`],
  [/^YouTube error (\d+)$/, (m) => `Error de YouTube ${m[1]}`],
  [/^The site answered (\d+)\.$/, (m) => `El sitio respondió ${m[1]}.`],
  [
    /^(.+) (doesn't|don't) allow AI search\. Use the links to search (it|them) yourself, or add another site\.$/,
    (m) =>
      `${m[1]} no ${m[2] === "doesn't" ? 'permite' : 'permiten'} búsquedas con IA. Usa los enlaces para buscar tú mismo o agrega otro sitio.`,
  ],
  [/^Brave Search error (\d+)$/, (m) => `Error de Brave Search ${m[1]}`],
  [
    /^This search needs (\d+) YouTube searches \(one per creator\) and you have (\d+) left today\. Pick fewer creators, or search all of YouTube\.$/,
    (m) =>
      `Esta búsqueda necesita ${m[1]} búsquedas de YouTube (una por creador) y te quedan ${m[2]} hoy. Elige menos creadores o busca en todo YouTube.`,
  ],
  [
    /^You've used your (\d+) (free )?YouTube searches for today\. They reset at midnight UTC\. Your creators' latest videos and pasted links still work\.$/,
    (m) =>
      `Ya usaste tus ${m[1]} búsquedas de YouTube${m[2] ? ' gratis' : ''} de hoy. Se renuevan a la medianoche (UTC). Los videos recientes de tus creadores y los enlaces que pegues siguen funcionando.`,
  ],
  [
    /^You've used your (\d+) (free )?AI requests for today\. They reset at midnight UTC\.$/,
    (m) => `Ya usaste tus ${m[1]} solicitudes de IA${m[2] ? ' gratis' : ''} de hoy. Se renuevan a la medianoche (UTC).`,
  ],
  [
    /^You've used your (\d+) (free )?recipe-site searches for this month\. They reset on the 1st \(UTC\)\.$/,
    (m) => `Ya usaste tus ${m[1]} búsquedas en sitios de recetas${m[2] ? ' gratis' : ''} de este mes. Se renuevan el día 1 (UTC).`,
  ],
  // Family plan: one allowance for the whole household.
  [
    /^Your household has used its (\d+) shared AI requests for today\. They reset at midnight UTC\.$/,
    (m) => `Tu hogar ya usó sus ${m[1]} solicitudes de IA compartidas de hoy. Se renuevan a la medianoche (UTC).`,
  ],
  [
    /^Your household has used its (\d+) shared recipe-site searches for this month\. They reset on the 1st \(UTC\)\.$/,
    (m) => `Tu hogar ya usó sus ${m[1]} búsquedas en sitios de recetas compartidas de este mes. Se renuevan el día 1 (UTC).`,
  ],
  [
    /^Your household has used its (\d+) shared YouTube searches for today\. They reset at midnight UTC\. Your creators' latest videos and pasted links still work\.$/,
    (m) =>
      `Tu hogar ya usó sus ${m[1]} búsquedas de YouTube compartidas de hoy. Se renuevan a la medianoche (UTC). Los videos recientes de tus creadores y los enlaces que pegues siguen funcionando.`,
  ],
];

/** A server message in the user's language (unknown messages stay as they are). */
export function localizeMessage(message: string, lang: Lang): string {
  if (lang !== 'es') return message;
  if (EXACT[message]) return EXACT[message];
  for (const [re, fn] of PATTERNS) {
    const m = message.match(re);
    if (m) return fn(m);
  }
  return message;
}

/** An API answer with its `error` (if any) in the user's language. */
export function localizeBody(body: unknown, lang: Lang): unknown {
  if (lang !== 'es' || !body || typeof body !== 'object') return body;
  const b = body as { error?: unknown };
  return typeof b.error === 'string' ? { ...b, error: localizeMessage(b.error, lang) } : body;
}
