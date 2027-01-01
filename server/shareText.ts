// The public recipe pages' own words (server/share.ts), in English and Spanish.
// The pages are rendered on the server, outside the app, so they can't use the
// app's dictionaries in src/i18n. Recipe content (title, ingredients, steps)
// always stays as written, in English.
//
// The language comes from the request's Accept-Language header: Spanish when the
// first preferred language is Spanish ("es", "es-MX", "es-419"...), else English.

export type ShareLang = 'en' | 'es';

/** Spanish if the first language in an Accept-Language header is Spanish, else English. */
export function shareLangFrom(acceptLanguage: string | null | undefined): ShareLang {
  const langs = (acceptLanguage ?? '')
    .split(',')
    .map((part) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.map((p) => /^\s*q\s*=\s*([\d.]+)\s*$/i.exec(p)).find(Boolean);
      return { tag: tag.trim(), q: q ? Number(q[1]) : 1 };
    })
    .filter((l) => l.tag && l.tag !== '*' && l.q > 0);
  // Highest quality first; equal ones keep the order they were sent in.
  langs.sort((a, b) => b.q - a.q);
  return langs[0] && /^es(-|_|$)/i.test(langs[0].tag) ? 'es' : 'en';
}

interface ShareText {
  /** "1 hr 5 min" */
  hours: (h: number, m: number) => string;
  minutes: (m: number) => string;
  servings: (n: number) => string;
  /** Start of the page description: "Italian recipe" / "Recipe". */
  recipeKind: (cuisine?: string) => string;
  /** The page description, before the ingredient names. */
  describeLead: (what: string, time: string, servings: number) => string;
  andMore: string;
  optional: string;
  perServing: (kcal: number, protein: number, carbs: number, fat: number) => string;
  openInApp: string;
  ctaStrong: string;
  ctaText: string;
  ctaButton: string;
  ingredients: string;
  how: string;
  steps: string;
  footerFrom: string;
  footerOpen: string;
  footerPhone: string;
  notFoundTitle: string;
  notFoundText: string;
  notFoundButton: string;
  errorTitle: string;
  errorText: string;
  errorButton: string;
}

export const SHARE_TEXT: Record<ShareLang, ShareText> = {
  en: {
    hours: (h, m) => `${h} hr${m ? ` ${m} min` : ''}`,
    minutes: (m) => `${m} min`,
    servings: (n) => `${n} serving${n === 1 ? '' : 's'}`,
    recipeKind: (cuisine) => (cuisine ? `${cuisine} recipe` : 'Recipe'),
    describeLead: (what, time, servings) => `${what} ready in ${time}, serves ${servings}. With `,
    andMore: 'and more.',
    optional: 'optional',
    perServing: (kcal, protein, carbs, fat) => `Per serving ≈ ${kcal} kcal · ${protein} g protein · ${carbs} g carbs · ${fat} g fat`,
    openInApp: 'Open in the app',
    ctaStrong: "Cook this with what's in your fridge.",
    ctaText: 'Already Dinner checks this recipe against your food, scales it, suggests swaps, and walks you through it step by step. Free on the web and your phone.',
    ctaButton: 'Get Already Dinner · Open this recipe',
    ingredients: 'Ingredients',
    how: 'How',
    steps: 'Steps',
    footerFrom: 'From the Already Dinner recipe bank.',
    footerOpen: 'Open in Already Dinner',
    footerPhone: 'Open in the phone app',
    notFoundTitle: 'Recipe not found',
    notFoundText: 'This recipe may have been removed, or the link is incomplete.',
    notFoundButton: 'Find something to cook in Already Dinner',
    errorTitle: 'Something went wrong',
    errorText: 'Please try again in a minute.',
    errorButton: 'Open Already Dinner',
  },
  es: {
    hours: (h, m) => `${h} h${m ? ` ${m} min` : ''}`,
    minutes: (m) => `${m} min`,
    servings: (n) => `${n} ${n === 1 ? 'porción' : 'porciones'}`,
    recipeKind: (cuisine) => (cuisine ? `Receta (${cuisine})` : 'Receta'),
    describeLead: (what, time, servings) => `${what} lista en ${time}, rinde ${servings} ${servings === 1 ? 'porción' : 'porciones'}. Con `,
    andMore: 'y más.',
    optional: 'opcional',
    perServing: (kcal, protein, carbs, fat) => `Por porción ≈ ${kcal} kcal · ${protein} g de proteína · ${carbs} g de carbohidratos · ${fat} g de grasa`,
    openInApp: 'Abrir en la app',
    ctaStrong: 'Prepárala con lo que tienes en el refri.',
    ctaText: 'Already Dinner compara esta receta con tu comida, ajusta las porciones, te sugiere cambios de ingredientes y te guía paso a paso. Gratis en la web y en tu teléfono.',
    ctaButton: 'Descarga Already Dinner · Abre esta receta',
    ingredients: 'Ingredientes',
    how: 'Cómo se hace',
    steps: 'Pasos',
    footerFrom: 'Del banco de recetas de Already Dinner.',
    footerOpen: 'Abrir en Already Dinner',
    footerPhone: 'Abrir en la app del teléfono',
    notFoundTitle: 'Receta no encontrada',
    notFoundText: 'Puede que esta receta se haya quitado, o que el enlace esté incompleto.',
    notFoundButton: 'Busca qué cocinar en Already Dinner',
    errorTitle: 'Algo salió mal',
    errorText: 'Intenta de nuevo en un minuto.',
    errorButton: 'Abrir Already Dinner',
  },
};
