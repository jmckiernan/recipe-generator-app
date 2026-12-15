// The bar: what counts as alcohol, roughly how strong it is, and the brand names
// people type for it ("Tito's" is vodka, "Cointreau" is orange liqueur).
//
// Used by My Food (the Bar section in domain/taxonomy), the Drinks screen and the
// zero-proof check (domain/drinks): a drink is only zero-proof when nothing in it
// is, or stands in for, alcohol. Pure: no React, no platform code.

import { memoString } from './memo';

/** Lowercase, curly quotes straightened, accents kept (cachaça, crème). */
const lower = (s: string) => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Brand → the bottle it is. Only names that mean one kind of bottle; "Martini" (a
 * brand and a drink) and "Bacardi" (rums of every color) map to their usual meaning.
 */
const BRANDS: [string, string][] = [
  // Vodka
  ["tito's", 'vodka'], ['titos', 'vodka'], ['smirnoff', 'vodka'], ['absolut', 'vodka'], ['grey goose', 'vodka'], ['ketel one', 'vodka'],
  ['belvedere', 'vodka'], ['stolichnaya', 'vodka'], ['stoli', 'vodka'], ['svedka', 'vodka'], ['skyy', 'vodka'], ['deep eddy', 'vodka'],
  // Gin
  ['tanqueray', 'gin'], ['bombay sapphire', 'gin'], ["hendrick's", 'gin'], ['hendricks', 'gin'], ['beefeater', 'gin'], ["gordon's", 'gin'],
  ['plymouth gin', 'gin'], ['the botanist', 'gin'], ['monkey 47', 'gin'], ['roku gin', 'gin'], ['aviation gin', 'gin'],
  // Rum
  ['bacardi', 'white rum'], ['havana club', 'white rum'], ['captain morgan', 'spiced rum'], ['kraken', 'spiced rum'], ['sailor jerry', 'spiced rum'],
  ['mount gay', 'aged rum'], ['appleton', 'aged rum'], ['diplomatico', 'aged rum'], ['diplomático', 'aged rum'], ['goslings', 'dark rum'],
  ["gosling's", 'dark rum'], ['malibu', 'coconut rum'],
  // Tequila and mezcal
  ['patron', 'tequila'], ['patrón', 'tequila'], ['don julio', 'tequila'], ['jose cuervo', 'tequila'], ['josé cuervo', 'tequila'],
  ['casamigos', 'tequila'], ['espolon', 'tequila'], ['espolòn', 'tequila'], ['herradura', 'tequila'], ['el jimador', 'tequila'], ['olmeca', 'tequila'],
  ['1800 tequila', 'tequila'], ['del maguey', 'mezcal'], ['400 conejos', 'mezcal'], ['montelobos', 'mezcal'],
  // Whiskey
  ['jameson', 'irish whiskey'], ['bushmills', 'irish whiskey'], ['tullamore', 'irish whiskey'],
  ['bulleit rye', 'rye whiskey'], ['rittenhouse', 'rye whiskey'], ['old overholt', 'rye whiskey'], ['sazerac rye', 'rye whiskey'],
  ["maker's mark", 'bourbon'], ['makers mark', 'bourbon'], ['jim beam', 'bourbon'], ['bulleit', 'bourbon'], ['buffalo trace', 'bourbon'],
  ['woodford reserve', 'bourbon'], ['four roses', 'bourbon'], ['knob creek', 'bourbon'], ['evan williams', 'bourbon'],
  ['elijah craig', 'bourbon'], ["jack daniel's", 'whiskey'], ['jack daniels', 'whiskey'], ['crown royal', 'whiskey'], ['fireball', 'cinnamon whiskey'],
  ['johnnie walker', 'scotch'], ["dewar's", 'scotch'], ['dewars', 'scotch'], ['monkey shoulder', 'scotch'], ['glenlivet', 'scotch'],
  ['glenfiddich', 'scotch'], ['macallan', 'scotch'], ['laphroaig', 'islay scotch'], ['lagavulin', 'islay scotch'], ['ardbeg', 'islay scotch'],
  // Brandy
  ['hennessy', 'cognac'], ['rémy martin', 'cognac'], ['remy martin', 'cognac'], ['courvoisier', 'cognac'], ['martell', 'cognac'],
  // Liqueurs
  ['cointreau', 'orange liqueur'], ['grand marnier', 'orange liqueur'], ['triple sec', 'orange liqueur'], ['dry curaçao', 'orange liqueur'],
  ['dry curacao', 'orange liqueur'], ['orange curaçao', 'orange liqueur'], ['orange curacao', 'orange liqueur'], ['curaçao', 'orange liqueur'],
  ['curacao', 'orange liqueur'], ['kahlúa', 'coffee liqueur'], ['kahlua', 'coffee liqueur'], ['tia maria', 'coffee liqueur'],
  ['mr black', 'coffee liqueur'], ['baileys', 'irish cream'], ["bailey's", 'irish cream'], ['disaronno', 'amaretto'],
  ['frangelico', 'hazelnut liqueur'], ['st-germain', 'elderflower liqueur'], ['st germain', 'elderflower liqueur'],
  ['chambord', 'raspberry liqueur'], ['luxardo maraschino', 'maraschino liqueur'], ['jägermeister', 'herbal liqueur'],
  ['jagermeister', 'herbal liqueur'], ['midori', 'melon liqueur'], ['rumchata', 'cream liqueur'], ['southern comfort', 'whiskey liqueur'],
  // Vermouth and aperitifs
  ['carpano antica', 'sweet vermouth'], ['cocchi di torino', 'sweet vermouth'], ['martini rosso', 'sweet vermouth'],
  ['dolin dry', 'dry vermouth'], ['noilly prat', 'dry vermouth'], ['martini extra dry', 'dry vermouth'],
  // Beer, cider and seltzer
  ['guinness', 'stout'], ['corona', 'lager'], ['modelo', 'lager'], ['heineken', 'lager'], ['budweiser', 'lager'], ['bud light', 'lager'],
  ['coors', 'lager'], ['michelob', 'lager'], ['stella artois', 'lager'], ['dos equis', 'lager'], ['pacifico', 'lager'], ['tecate', 'lager'],
  ['peroni', 'lager'], ['white claw', 'hard seltzer'], ['angry orchard', 'hard cider'], ['twisted tea', 'hard tea'],
];

/** Longest first, so "bulleit rye" wins over "bulleit". */
const BRAND_RES: [RegExp, string][] = [...BRANDS]
  .sort((a, b) => b[0].length - a[0].length)
  .map(([brand, generic]) => [new RegExp(`(?:^|[^a-z0-9])${escape(brand)}(?![a-z0-9])`), generic]);

/** The bottle a brand name means: "Tito's Handmade" → "vodka". Undefined when no brand is named. */
export const barGeneric = memoString((name: string): string | undefined => {
  const n = lower(name);
  return BRAND_RES.find(([re]) => re.test(n))?.[1];
});

// ---- Alcohol by volume ----

/** Not alcohol, whatever the name says. */
const NOT_ALCOHOL = /\b(ginger beer|root beer|birch beer|ginger ale|cream soda|butterbeer)\b|\b(?:wine|sherry|cider|malt|rice wine|champagne) vinegar\b|\bvinegar\b|\bsyrup\b|\bextract\b|\bflavou?ring\b|\bcooking spray\b/;

/** "Non-alcoholic" beer, wine and spirits: up to 0.5% in the US. Counted as 0 for strength. */
const NA_PRODUCT = /\b(non-?alcoholic|alcohol[- ]free|zero[- ]proof|dealcoholi[sz]ed|de-alcoholi[sz]ed|alcohol[- ]removed|spirit[- ]free|na beer|n\/a beer)\b|\b0\.0\b/;

/** First match wins: specific names before general ones. ABV as a fraction. */
const ABV: [RegExp, number][] = [
  // Bitters
  [/\bpeychaud/, 0.35],
  [/\b(aromatic|angostura) bitters\b|\bangostura\b/, 0.447],
  [/\bbitters\b/, 0.4],
  // Aperitifs and liqueurs that name a wine or spirit ("sloe gin", "Irish cream")
  [/\bsloe gin\b/, 0.26],
  [/\b(irish cream|cream liqueur|eggnog liqueur|advocaat)\b/, 0.17],
  [/\b(whiskey|whisky) liqueur\b/, 0.35],
  [/\bcinnamon whiske?y\b/, 0.33],
  [/\bcoconut rum\b/, 0.21],
  [/\baperol\b/, 0.11],
  [/\bcampari\b/, 0.24],
  [/\bpimm'?s\b/, 0.25],
  [/\blillet\b|\bcocchi americano\b/, 0.17],
  [/\byellow chartreuse\b/, 0.4],
  [/\bchartreuse\b/, 0.55],
  [/\bmaraschino liqueur\b/, 0.32],
  [/\b(orange liqueur|grand marnier|cointreau)\b/, 0.4],
  [/\btriple sec\b/, 0.3],
  [/\bcura[cç]ao\b/, 0.4],
  [/\b(coffee liqueur|kahl[uú]a)\b/, 0.2],
  [/\bamaretto\b/, 0.28],
  [/\belderflower liqueur\b/, 0.2],
  [/\blicor 43\b/, 0.31],
  [/\bcr[eè]me de (cassis|m[uû]re|violette|framboise|p[eê]che)\b|\b(blackberry|raspberry|blackcurrant|cassis|peach|cherry) liqueur\b/, 0.17],
  [/\bcr[eè]me de (menthe|cacao|banane|noyaux?)\b/, 0.25],
  [/\bfernet\b/, 0.39],
  [/\bamaro nonino\b/, 0.35],
  [/\b(amaro|amari)\b/, 0.3],
  [/\blimoncello\b/, 0.3],
  [/\babsinthe\b/, 0.6],
  [/\b(sambuca|ouzo|pastis|anisette|raki|arak)\b/, 0.4],
  [/\b(b[eé]n[eé]dictine|drambuie|galliano|strega)\b/, 0.4],
  [/\bfalernum\b/, 0.11],
  [/\bschnapps\b/, 0.2],
  [/\bliqueurs?\b/, 0.25],
  // Wine-based
  [/\bvermouth\b/, 0.16],
  [/\b(sherry|jerez|fino|amontillado|oloroso)\b/, 0.17],
  [/\bport\b|\b(tawny|ruby) port\b/, 0.2],
  [/\b(madeira|marsala)\b/, 0.18],
  [/\b(champagne|prosecco|cava|cr[eé]mant|sparkling wine|spumante|lambrusco)\b/, 0.12],
  [/\b(sake|soju)\b/, 0.15],
  [/\bshaoxing\b|\bshao hsing\b|\bcooking wine\b|\brice wine\b|\bmirin\b/, 0.14],
  [/\b(wines?|vino|ros[eé] wine|sangria|moscato|riesling|chardonnay|sauvignon|pinot|merlot|cabernet|malbec|zinfandel|shiraz|syrah|tempranillo|rioja|chianti)\b|\brosé(?![a-z])/, 0.13],
  [/\bmead\b/, 0.12],
  // Beer and cider
  [/\b(stout|porter)s?\b/, 0.05],
  [/\b(hard cider|perry|hard seltzer|hard lemonade|hard kombucha|hard (?:iced )?tea)\b/, 0.05],
  [/\b(beers?|cerveza|lagers?|pilsners?|ipas?|pale ales?|ales?|hefeweizen|shandy|radler)\b/, 0.05],
  // Spirits
  [/\b(overproof|navy strength)\b/, 0.57],
  [/\b(cask strength|barrel proof|bottled[- ]in[- ]bond|bonded)\b/, 0.5],
  [/\bspiced rum\b/, 0.35],
  [/\b(rye whiske?y|bourbon)\b/, 0.45],
  [/\b(whiske?y|scotch|whiskey)\b/, 0.4],
  [/\b(rum|ron|rhum|cacha[cç]a|aguardiente)\b/, 0.4],
  [/\b(tequila|mezcal|sotol|raicilla|bacanora)\b/, 0.4],
  [/\b(vodka|gin|genever|aquavit|akvavit)\b/, 0.4],
  [/\b(brandy|cognac|armagnac|calvados|applejack|pisco|grappa|eau de vie)\b/, 0.4],
  [/\bbaijiu\b/, 0.52],
  [/\bshochu\b/, 0.25],
  [/\b(liquor|spirits?|moonshine|everclear|hooch)\b/, 0.4],
  // Spanish
  [/\b(ginebra|co[nñ]ac|orujo)\b/, 0.4],
  [/\bpachar[aá]n\b|\blicor(?:es)?\b/, 0.25],
  [/\bverm(?:ut|[uú](?![a-z]))/, 0.16],
  [/\bchamp[aá][nñ]a?\b/, 0.12],
  [/\bsangr[ií]a(?![a-z])/, 0.13],
  [/\b(sidra|pulque)\b/, 0.05],
];

/** Alcohol by volume of an ingredient (0.4 = 40%). 0 for anything that isn't alcohol. */
export const abvOf = memoString((name: string): number => {
  const n = lower(name);
  if (!n || NOT_ALCOHOL.test(n) || NA_PRODUCT.test(n)) return 0;
  const generic = barGeneric(n);
  for (const text of generic ? [generic, n] : [n]) {
    const hit = ABV.find(([re]) => re.test(text));
    if (hit) return hit[1];
  }
  return 0;
});

// ---- Words that mean alcohol (the zero-proof check) ----

/** Glasses named after a drink are just glasses: "a wine glass", "a martini glass". */
const GLASS_NAMES = /\b(?:wine|martini|margarita|champagne|beer|whiske?y|brandy|sherry|port|cocktail|shot|collins|highball|rocks|pint)\s+(?:glass(?:es)?|flutes?|mugs?|snifters?|tumblers?)\b/g;

/** Alcohol, stand-ins for it, and other things a zero-proof drink can't have. */
const ALCOHOL_WORDS =
  /\b(alcohol|alcoholic|booze|boozy|spiked|liquor|liqueurs?|spirits?|bitters|angostura|peychaud'?s?|vodka|gin|rum|tequila|mezcal|whiske?y|bourbon|scotch|brandy|cognac|armagnac|calvados|applejack|pisco|cacha[cç]a|grappa|absinthe|aquavit|akvavit|schnapps|soju|sake|shochu|baijiu|ouzo|sambuca|pastis|vermouth|sherry|port|madeira|marsala|wines?|vino|champagne|prosecco|cava|sangria|mimosa|beers?|cerveza|lagers?|ales?|stouts?|porters?|ipas?|pilsners?|hefeweizen|shandy|radler|mead|hard (?:cider|seltzer|lemonade|kombucha|tea|iced tea|soda)|perry|campari|aperol|lillet|chartreuse|amaretto|amaro|fernet|limoncello|kahl[uú]a|baileys|irish cream|rumchata|advocaat|rompope|cointreau|triple sec|cura[cç]ao|grand marnier|frangelico|chambord|st[- ]germain|falernum|pimm'?s|mirin|shaoxing|cbd|thc|cannabis|marijuana|kratom|kava|ron|ginebra|licor(?:es)?|aguardiente|vermut|jerez|co[nñ]ac|champ[aá][nñ]a?|sidra|pulque|orujo|pachar[aá]n)\b|\bcr[eè]me de \w+|\b(?:fros[eé]|rosé)(?![a-z])|\bverm[uú](?![a-z])|\bsangr[ií]a(?![a-z])|\b0\.0\b/;

/** Drink names that mean a cocktail. In a title they say "this is a cocktail without the alcohol". */
const COCKTAIL_NAMES =
  /\b(virgin|margaritas?|mojitos?|nojitos?|daiquiris?|martinis?|pi[nñ]a coladas?|cosmopolitans?|bellinis?|negronis?|manhattans?|old[- ]fashioned|juleps?|mai tais?|caipirinhas?|palomas?|bloody (?:mary|marys|maria)|toddy|toddies|micheladas?|cheladas?|mockaritas?|sangritas?|cuba libre|moscow mule|gimlets?|collins|sidecar|sazerac)\b/;

/** Drop the parts of a name that only look like alcohol: "ginger beer", "wine vinegar", "a wine glass". */
function strip(text: string): string {
  return lower(text)
    .replace(GLASS_NAMES, ' ')
    .replace(/\b(ginger beer|root beer|birch beer|ginger ale|cream soda)\b/g, ' ')
    .replace(/\b(?:[a-z]+ )?(?:wine|sherry|cider|malt|champagne|rosé) vinegar\b/g, ' vinegar ');
}

/** The first word in some text that is, or stands in for, alcohol (lowercase). Undefined when there's none. */
export const alcoholIn = memoString((text: string): string | undefined => {
  const t = strip(text);
  const m = t.match(ALCOHOL_WORDS) ?? (barGeneric(t) ? [barGeneric(t)!] : null);
  return m ? m[0] : undefined;
});

/** Like alcoholIn, for a drink's name: cocktail names ("Virgin mojito") count too. */
export const alcoholInTitle = memoString((title: string): string | undefined => {
  const t = strip(title);
  return t.match(COCKTAIL_NAMES)?.[0] ?? alcoholIn(title);
});
