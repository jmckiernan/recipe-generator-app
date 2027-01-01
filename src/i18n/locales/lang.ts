// The Language setting, and messages from quick-add / voice-add parsing and the AI client.

export const en = {
  setting: 'Language',
  automatic: 'Automatic',
  english: 'English',
  spanish: 'Español',
  fromDevice: 'Following your device ({language}) until you choose.',
  hint: 'Recipes from the recipe bank stay in English for now.',
  ai: {
    notConfigured: 'AI server not configured. Set EXPO_PUBLIC_AI_URL.',
    noRecipe: 'The AI didn’t send back a recipe. Try again.',
    allergen: 'The recipe the AI wrote has something you’re allergic to, so it wasn’t used. Try again, or list the ingredients you want.',
    unreachable: 'Couldn’t reach the AI. Check your connection and try again.',
    timeout: 'The AI took too long to answer. Try again, or ask for something simpler.',
    unexpected: 'The AI sent back something unexpected. Try again.',
    serverError: 'AI server error {status}',
    blocked: 'The server turned this request away ({status}). The site may be behind a login. Try again later.',
  },
  speech: {
    blocked: 'Microphone access was blocked. Allow it in your browser’s site settings to talk to Already Dinner.',
    noSpeech: 'Didn’t hear anything. Tap 🎤 and try again.',
    noMic: 'No microphone found.',
    network: 'Speech recognition needs an internet connection.',
    unavailable: 'Speech isn’t available in this browser. Type instead.',
    failed: 'Couldn’t hear that. Try again.',
  },
};

export const es: typeof en = {
  setting: 'Idioma',
  automatic: 'Automático',
  english: 'English',
  spanish: 'Español',
  fromDevice: 'Usamos el idioma de tu dispositivo ({language}) hasta que elijas uno.',
  hint: 'Por ahora, las recetas del banco de recetas siguen en inglés.',
  ai: {
    notConfigured: 'El servidor de IA no está configurado. Define EXPO_PUBLIC_AI_URL.',
    noRecipe: 'La IA no devolvió ninguna receta. Intenta de nuevo.',
    allergen: 'La receta que escribió la IA lleva algo a lo que eres alérgico, así que no la usamos. Intenta de nuevo o indica los ingredientes que quieres.',
    unreachable: 'No se pudo conectar con la IA. Revisa tu conexión e intenta de nuevo.',
    timeout: 'La IA tardó demasiado en responder. Intenta de nuevo o pide algo más sencillo.',
    unexpected: 'La IA respondió algo inesperado. Intenta de nuevo.',
    serverError: 'Error del servidor de IA {status}',
    blocked: 'El servidor rechazó la solicitud ({status}). Puede que el sitio esté detrás de un inicio de sesión. Intenta más tarde.',
  },
  speech: {
    blocked: 'Se bloqueó el acceso al micrófono. Permítelo en la configuración del sitio de tu navegador para hablarle a Already Dinner.',
    noSpeech: 'No se escuchó nada. Toca 🎤 e intenta de nuevo.',
    noMic: 'No se encontró ningún micrófono.',
    network: 'El reconocimiento de voz necesita conexión a internet.',
    unavailable: 'Este navegador no reconoce voz. Mejor escríbelo.',
    failed: 'No se entendió. Intenta de nuevo.',
  },
};
