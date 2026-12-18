// Spanish food names → the English names recipes use, so food typed in Spanish
// ("pimientos", "pechuga de pollo", "jitomate") still matches recipes, groups and
// shelf life. What the user typed is kept for display; only matching uses English.
//
//   spanishKey('Pimientos')          → 'pimiento'     (the Spanish name, singular)
//   englishFood('pimientos')         → 'bell pepper'
//   englishFood('pechugas de pollo') → 'chicken breast'
//   englishFood('queso manchego')    → 'manchego cheese'   (head noun known, the rest kept)
//   englishFood('onion')             → undefined           (not Spanish)
//
// Latin American names first, with common Spain / regional variants. Pure and offline.

import { memoString } from './memo';

/** Spanish (singular, lowercase, with accents) → English (singular, lowercase). */
export const SPANISH_FOODS: Record<string, string> = {
  // Vegetables
  cebolla: 'onion',
  'cebolla morada': 'red onion',
  'cebolla blanca': 'white onion',
  'cebolla amarilla': 'yellow onion',
  cebollín: 'green onion',
  cebollino: 'chive',
  'cebolla de verdeo': 'green onion',
  'cebolla cambray': 'green onion',
  ajo: 'garlic',
  'diente de ajo': 'garlic',
  'ajo en polvo': 'garlic powder',
  'cebolla en polvo': 'onion powder',
  chalota: 'shallot',
  echalote: 'shallot',
  puerro: 'leek',
  poro: 'leek',
  papa: 'potato',
  patata: 'potato',
  camote: 'sweet potato',
  batata: 'sweet potato',
  boniato: 'sweet potato',
  zanahoria: 'carrot',
  betabel: 'beet',
  remolacha: 'beet',
  rábano: 'radish',
  nabo: 'turnip',
  jengibre: 'ginger',
  jitomate: 'tomato',
  tomate: 'tomato',
  'tomate cherry': 'cherry tomato',
  'tomate verde': 'tomatillo',
  tomatillo: 'tomatillo',
  pimiento: 'bell pepper',
  'pimiento morrón': 'bell pepper',
  morrón: 'bell pepper',
  'pimiento rojo': 'red bell pepper',
  'pimiento verde': 'green bell pepper',
  'pimiento amarillo': 'yellow bell pepper',
  chile: 'chili',
  ají: 'chili',
  'chile jalapeño': 'jalapeno',
  jalapeño: 'jalapeno',
  'chile serrano': 'serrano pepper',
  'chile poblano': 'poblano pepper',
  'chile chipotle': 'chipotle',
  chipotle: 'chipotle',
  'chile habanero': 'habanero',
  'chile en polvo': 'chili powder',
  pepino: 'cucumber',
  calabacín: 'zucchini',
  calabacita: 'zucchini',
  zapallito: 'zucchini',
  calabaza: 'squash',
  zapallo: 'squash',
  brócoli: 'broccoli',
  brocoli: 'broccoli',
  coliflor: 'cauliflower',
  'arroz de coliflor': 'cauliflower rice',
  champiñón: 'mushroom',
  champiñon: 'mushroom',
  hongo: 'mushroom',
  seta: 'mushroom',
  elote: 'corn',
  maíz: 'corn',
  choclo: 'corn',
  ejote: 'green bean',
  'judía verde': 'green bean',
  vainita: 'green bean',
  chaucha: 'green bean',
  espárrago: 'asparagus',
  berenjena: 'eggplant',
  chícharo: 'pea',
  guisante: 'pea',
  arveja: 'pea',
  edamame: 'edamame',
  apio: 'celery',
  okra: 'okra',
  alcachofa: 'artichoke',
  'verdura mixta': 'mixed vegetables',
  verdura: 'vegetables',
  lechuga: 'lettuce',
  'lechuga romana': 'romaine',
  espinaca: 'spinach',
  arúgula: 'arugula',
  rúcula: 'arugula',
  kale: 'kale',
  'col rizada': 'kale',
  acelga: 'chard',
  col: 'cabbage',
  repollo: 'cabbage',
  'col morada': 'red cabbage',
  'bok choy': 'bok choy',
  aguacate: 'avocado',
  palta: 'avocado',
  // Herbs
  cilantro: 'cilantro',
  perejil: 'parsley',
  albahaca: 'basil',
  menta: 'mint',
  hierbabuena: 'mint',
  eneldo: 'dill',
  tomillo: 'thyme',
  romero: 'rosemary',
  orégano: 'oregano',
  laurel: 'bay leaf',
  'hoja de laurel': 'bay leaf',
  salvia: 'sage',
  epazote: 'epazote',
  // Fruit
  manzana: 'apple',
  plátano: 'banana',
  banana: 'banana',
  banano: 'banana',
  guineo: 'banana',
  'plátano macho': 'plantain',
  naranja: 'orange',
  limón: 'lime',
  lima: 'lime',
  'limón amarillo': 'lemon',
  'limón verde': 'lime',
  mandarina: 'mandarin',
  toronja: 'grapefruit',
  pomelo: 'grapefruit',
  fresa: 'strawberry',
  frutilla: 'strawberry',
  mora: 'blackberry',
  zarzamora: 'blackberry',
  arándano: 'blueberry',
  'arándano rojo': 'cranberry',
  frambuesa: 'raspberry',
  'frutos rojos': 'berries',
  cereza: 'cherry',
  uva: 'grape',
  pera: 'pear',
  durazno: 'peach',
  melocotón: 'peach',
  ciruela: 'plum',
  'ciruela pasa': 'prune',
  mango: 'mango',
  piña: 'pineapple',
  ananá: 'pineapple',
  melón: 'melon',
  sandía: 'watermelon',
  kiwi: 'kiwi',
  guayaba: 'guava',
  papaya: 'papaya',
  granada: 'pomegranate',
  higo: 'fig',
  chabacano: 'apricot',
  albaricoque: 'apricot',
  damasco: 'apricot',
  coco: 'coconut',
  maracuyá: 'passion fruit',
  pasa: 'raisin',
  'uva pasa': 'raisin',
  dátil: 'dates',
  // Meat and fish
  pollo: 'chicken',
  'pechuga de pollo': 'chicken breast',
  pechuga: 'chicken breast',
  'muslo de pollo': 'chicken thigh',
  'pierna de pollo': 'chicken drumstick',
  'ala de pollo': 'chicken wings',
  alita: 'chicken wings',
  'caldo de pollo': 'chicken broth',
  pavo: 'turkey',
  'pechuga de pavo': 'turkey breast',
  'carne molida': 'ground beef',
  'carne picada': 'ground beef',
  'carne de res': 'beef',
  res: 'beef',
  carne: 'beef',
  bistec: 'steak',
  filete: 'steak',
  'caldo de res': 'beef broth',
  cerdo: 'pork',
  puerco: 'pork',
  chuleta: 'pork chop',
  'chuleta de cerdo': 'pork chop',
  tocino: 'bacon',
  tocineta: 'bacon',
  beicon: 'bacon',
  jamón: 'ham',
  salchicha: 'sausage',
  chorizo: 'chorizo',
  salami: 'salami',
  pepperoni: 'pepperoni',
  cordero: 'lamb',
  costilla: 'ribs',
  hamburguesa: 'burger',
  albóndiga: 'meatball',
  'carne fría': 'deli meat',
  pescado: 'fish',
  salmón: 'salmon',
  atún: 'tuna',
  'atún en lata': 'canned tuna',
  bacalao: 'cod',
  tilapia: 'tilapia',
  anchoa: 'anchovy',
  sardina: 'sardine',
  trucha: 'trout',
  boquerón: 'anchovy',
  caballa: 'mackerel',
  macarela: 'mackerel',
  jurel: 'mackerel',
  arenque: 'herring',
  lenguado: 'sole',
  lubina: 'sea bass',
  róbalo: 'sea bass',
  lobina: 'bass',
  mero: 'grouper',
  huachinango: 'red snapper',
  pargo: 'snapper',
  fletán: 'halibut',
  abadejo: 'pollock',
  basa: 'swai',
  panga: 'swai',
  mojarra: 'tilapia',
  'pez espada': 'swordfish',
  merluza: 'hake',
  anguila: 'eel',
  hueva: 'fish roe',
  kanikama: 'imitation crab',
  'palito de cangrejo': 'imitation crab',
  camarón: 'shrimp',
  gamba: 'shrimp',
  langostino: 'shrimp',
  cangrejo: 'crab',
  jaiba: 'crab',
  langosta: 'lobster',
  calamar: 'calamari',
  mejillón: 'mussel',
  almeja: 'clam',
  vieira: 'scallop',
  pulpo: 'octopus',
  ostra: 'oyster',
  ostión: 'oyster',
  marisco: 'shellfish',
  pulpito: 'octopus',
  quisquilla: 'shrimp',
  gambón: 'shrimp',
  cigala: 'langoustine',
  bogavante: 'lobster',
  centolla: 'crab',
  centollo: 'crab',
  // "Callo" alone is tripe.
  'callo de hacha': 'scallop',
  'concha de abanico': 'scallop',
  chirla: 'clam',
  berberecho: 'cockle',
  choro: 'mussel',
  chorito: 'mussel',
  chipirón: 'squid',
  sepia: 'cuttlefish',
  jibia: 'cuttlefish',
  abulón: 'abalone',
  // Dairy and eggs
  huevo: 'egg',
  blanquillo: 'egg',
  yema: 'egg yolk',
  'yema de huevo': 'egg yolk',
  // Not "clara" alone: "cerveza clara" is a light beer.
  'clara de huevo': 'egg white',
  leche: 'milk',
  'leche de almendra': 'almond milk',
  'leche de avena': 'oat milk',
  'leche de coco': 'coconut milk',
  crema: 'cream',
  'crema para batir': 'heavy cream',
  'crema batida': 'whipped cream',
  'crema agria': 'sour cream',
  'crema ácida': 'sour cream',
  'media crema': 'half and half',
  // Spain's word for cream; in Latin America, the cream that rises on milk.
  nata: 'cream',
  'nata para montar': 'heavy cream',
  'nata montada': 'whipped cream',
  'nata agria': 'sour cream',
  // Coconut jelly, not cream.
  'nata de coco': 'nata de coco',
  'suero de leche': 'buttermilk',
  'proteína de suero': 'whey protein',
  'proteína en polvo': 'protein powder',
  natilla: 'custard',
  arequipe: 'dulce de leche',
  manjar: 'dulce de leche',
  'manjar blanco': 'dulce de leche',
  merengue: 'meringue',
  'ponche de huevo': 'eggnog',
  suflé: 'souffle',
  mantequilla: 'butter',
  manteca: 'butter',
  yogur: 'yogurt',
  yogurt: 'yogurt',
  'yogur griego': 'greek yogurt',
  kéfir: 'kefir',
  queso: 'cheese',
  'queso crema': 'cream cheese',
  'queso cheddar': 'cheddar cheese',
  'queso mozzarella': 'mozzarella cheese',
  'queso parmesano': 'parmesan cheese',
  parmesano: 'parmesan cheese',
  'queso fresco': 'queso fresco cheese',
  'queso cotija': 'cotija',
  'queso feta': 'feta cheese',
  'queso de cabra': 'goat cheese',
  'queso suizo': 'swiss cheese',
  'queso ricotta': 'ricotta cheese',
  requesón: 'ricotta cheese',
  'queso rallado': 'shredded cheese',
  'queso oaxaca': 'oaxaca cheese',
  // Oaxaca cheese in Mexico; a fresh cheese or a flan elsewhere, milk all the same.
  quesillo: 'oaxaca cheese',
  'queso panela': 'panela cheese',
  ricota: 'ricotta cheese',
  muzzarella: 'mozzarella cheese',
  mozarela: 'mozzarella cheese',
  provoleta: 'provolone',
  jocoque: 'labneh',
  // Pantry
  arroz: 'rice',
  'arroz integral': 'brown rice',
  pasta: 'pasta',
  espagueti: 'spaghetti',
  fideo: 'noodles',
  tallarín: 'noodles',
  macarrón: 'macaroni',
  codito: 'elbow macaroni',
  lasaña: 'lasagna',
  ñoqui: 'gnocchi',
  raviol: 'ravioli',
  canelón: 'cannelloni',
  quinoa: 'quinoa',
  quinua: 'quinoa',
  avena: 'oats',
  cereal: 'cereal',
  granola: 'granola',
  harina: 'flour',
  'harina de trigo': 'wheat flour',
  trigo: 'wheat',
  // Buckwheat isn't wheat.
  'trigo sarraceno': 'buckwheat',
  alforfón: 'buckwheat',
  cebada: 'barley',
  centeno: 'rye',
  espelta: 'spelt',
  sémola: 'semolina',
  cuscús: 'couscous',
  'harina de maíz': 'cornmeal',
  maicena: 'cornstarch',
  'fécula de maíz': 'cornstarch',
  'harina integral': 'whole wheat flour',
  // Corn flours by brand and kind, not wheat flour.
  'harina pan': 'masarepa',
  // "Harina P.A.N.", as the brand writes it.
  'harina p a n': 'masarepa',
  'harina precocida': 'masarepa',
  'harina maseca': 'masa harina',
  azúcar: 'sugar',
  'azúcar morena': 'brown sugar',
  // Mexican cone sugar: recipes in English call for brown sugar. ("Panela" is left out on
  // purpose: in Mexico it's usually queso panela, in Colombia cane sugar.)
  piloncillo: 'brown sugar',
  melaza: 'molasses',
  miel: 'honey',
  'miel de maple': 'maple syrup',
  'jarabe de arce': 'maple syrup',
  jarabe: 'syrup',
  'jarabe simple': 'simple syrup',
  'jarabe de maíz': 'corn syrup',
  sal: 'salt',
  pimienta: 'black pepper',
  'pimienta negra': 'black pepper',
  comino: 'cumin',
  canela: 'cinnamon',
  paprika: 'paprika',
  pimentón: 'paprika',
  cúrcuma: 'turmeric',
  'nuez moscada': 'nutmeg',
  'polvo para hornear': 'baking powder',
  'levadura en polvo': 'baking powder',
  'bicarbonato de sodio': 'baking soda',
  bicarbonato: 'baking soda',
  levadura: 'yeast',
  vainilla: 'vanilla extract',
  'extracto de vainilla': 'vanilla extract',
  aceite: 'oil',
  'aceite de oliva': 'olive oil',
  'aceite vegetal': 'vegetable oil',
  'aceite de coco': 'coconut oil',
  'aceite de ajonjolí': 'sesame oil',
  'aceite de sésamo': 'sesame oil',
  vinagre: 'vinegar',
  'vinagre de arroz': 'rice vinegar',
  'vinagre de manzana': 'apple cider vinegar',
  'salsa de soya': 'soy sauce',
  'salsa de soja': 'soy sauce',
  'salsa de tomate': 'tomato sauce',
  'puré de tomate': 'tomato sauce',
  'pasta de tomate': 'tomato paste',
  catsup: 'ketchup',
  cátsup: 'ketchup',
  kétchup: 'ketchup',
  mostaza: 'mustard',
  mayonesa: 'mayonnaise',
  'salsa picante': 'hot sauce',
  'salsa inglesa': 'worcestershire sauce',
  'salsa de pescado': 'fish sauce',
  'salsa de ostión': 'oyster sauce',
  'salsa de ostra': 'oyster sauce',
  'salsa holandesa': 'hollandaise sauce',
  'salsa bearnesa': 'bearnaise sauce',
  'salsa tártara': 'tartar sauce',
  'salsa blanca': 'bechamel',
  besamel: 'bechamel',
  alioli: 'aioli',
  'aderezo césar': 'caesar dressing',
  'salsa césar': 'caesar dressing',
  'ensalada césar': 'caesar salad',
  salsa: 'salsa',
  // Plural in English, like the recipes say ("olives", "capers"); the shelf groups match these.
  aceituna: 'olives',
  'aceituna verde': 'green olives',
  'aceituna negra': 'black olives',
  alcaparra: 'capers',
  pepinillo: 'pickle',
  'salsa verde': 'salsa verde',
  'pico de gallo': 'pico de gallo',
  guacamole: 'guacamole',
  frijol: 'beans',
  'frijol negro': 'black bean',
  'frijol pinto': 'pinto bean',
  'frijol refrito': 'refried beans',
  poroto: 'beans',
  judía: 'beans',
  habichuela: 'beans',
  garbanzo: 'chickpea',
  lenteja: 'lentils',
  'caldo de verdura': 'vegetable broth',
  caldo: 'broth',
  consomé: 'broth',
  'leche condensada': 'condensed milk',
  'leche evaporada': 'evaporated milk',
  'chispa de chocolate': 'chocolate chips',
  chocolate: 'chocolate',
  cacao: 'cocoa powder',
  'pan molido': 'breadcrumbs',
  'pan rallado': 'breadcrumbs',
  'mantequilla de maní': 'peanut butter',
  'mantequilla de cacahuate': 'peanut butter',
  'crema de cacahuate': 'peanut butter',
  'crema de maní': 'peanut butter',
  mermelada: 'jam',
  // Nuts and seeds
  nuez: 'walnut',
  almendra: 'almond',
  cacahuate: 'peanut',
  cacahuete: 'peanut',
  maní: 'peanut',
  'nuez de la india': 'cashew',
  anacardo: 'cashew',
  marañón: 'cashew',
  pistache: 'pistachio',
  pistacho: 'pistachio',
  'nuez pecana': 'pecan',
  pecana: 'pecan',
  pacana: 'pecan',
  'castaña de cajú': 'cashew',
  merey: 'cashew',
  'castaña de brasil': 'brazil nut',
  'castaña de pará': 'brazil nut',
  castaña: 'chestnut',
  'castaña de agua': 'water chestnut',
  'fruto seco': 'mixed nuts',
  mazapán: 'marzipan',
  turrón: 'nougat',
  avellana: 'hazelnut',
  piñón: 'pine nut',
  chía: 'chia',
  linaza: 'flax',
  ajonjolí: 'sesame seed',
  sésamo: 'sesame seed',
  'semilla de ajonjolí': 'sesame seed',
  'semilla de sésamo': 'sesame seed',
  'semilla de chía': 'chia seed',
  'semilla de linaza': 'flaxseed',
  'semilla de girasol': 'sunflower seed',
  'semilla de calabaza': 'pumpkin seed',
  pepita: 'pumpkin seed',
  // Bread
  pan: 'bread',
  'pan de caja': 'sandwich bread',
  'pan de molde': 'sandwich bread',
  'pan integral': 'whole wheat bread',
  bolillo: 'roll',
  telera: 'roll',
  baguette: 'baguette',
  'barra de pan': 'baguette',
  bollo: 'bun',
  tortilla: 'tortilla',
  'tortilla de maíz': 'corn tortilla',
  'tortilla de harina': 'flour tortilla',
  // Spain's tortilla is a potato omelette.
  'tortilla española': 'potato omelette',
  'tortilla de patata': 'potato omelette',
  'tortilla de papa': 'potato omelette',
  'tortilla francesa': 'omelette',
  tostada: 'tostada',
  croissant: 'croissant',
  cuernito: 'croissant',
  bagel: 'bagel',
  galleta: 'cookies',
  'galleta salada': 'crackers',
  galletita: 'cookies',
  crutón: 'crouton',
  picatoste: 'crouton',
  hojaldre: 'puff pastry',
  'masa de hojaldre': 'puff pastry',
  'masa hojaldre': 'puff pastry',
  'masa quebrada': 'pie crust',
  pastel: 'cake',
  tarta: 'cake',
  queque: 'cake',
  'tarta de queso': 'cheesecake',
  'pastel de queso': 'cheesecake',
  bizcocho: 'sponge cake',
  bizcochuelo: 'sponge cake',
  ponqué: 'pound cake',
  panqué: 'pound cake',
  magdalena: 'muffin',
  mantecada: 'muffin',
  oblea: 'wafer',
  barquillo: 'wafer',
  panqueque: 'pancake',
  gofre: 'waffle',
  wafle: 'waffle',
  crepa: 'crepe',
  medialuna: 'croissant',
  cruasán: 'croissant',
  empanadilla: 'empanada',
  'rol de canela': 'cinnamon roll',
  'rollo de canela': 'cinnamon roll',
  'rollito de primavera': 'spring roll',
  'rollo de primavera': 'spring roll',
  'rollo primavera': 'spring roll',
  tabulé: 'tabbouleh',
  // Drinks and other
  agua: 'water',
  jugo: 'juice',
  zumo: 'juice',
  'jugo de naranja': 'orange juice',
  'jugo de limón': 'lime juice',
  refresco: 'soda',
  gaseosa: 'soda',
  café: 'coffee',
  té: 'tea',
  vino: 'wine',
  'vino blanco': 'white wine',
  'vino tinto': 'red wine',
  cerveza: 'beer',
  // Not beer, or not in the Bar: root beer is a soda (cerveza de jengibre reads word by word),
  // and beer without the alcohol goes with the drinks (it still has gluten).
  'cerveza de raíz': 'root beer',
  'cerveza sin alcohol': 'non-alcoholic beer',
  // Sidra is alcoholic (Spain's, and Mexico's sparkling sidra), unlike US apple cider.
  sidra: 'hard cider',
  'vino espumoso': 'sparkling wine',
  champaña: 'champagne',
  champán: 'champagne',
  jerez: 'sherry',
  oporto: 'port',
  vermut: 'vermouth',
  vermú: 'vermouth',
  licor: 'liqueur',
  ron: 'rum',
  ginebra: 'gin',
  coñac: 'cognac',
  'amargo de angostura': 'angostura bitters',
  helado: 'ice cream',
  palomita: 'popcorn',
  'palomitas de maíz': 'popcorn',
  'papa frita': 'chips',
  'papas fritas': 'fries',
  tofu: 'tofu',
  hummus: 'hummus',
  humus: 'hummus',
  'baba ganush': 'baba ganoush',
  sobras: 'leftovers',
  sobra: 'leftovers',
};

/** Words that describe a food without changing what it is ("tomates frescos"). */
const DESCRIPTORS = new Set([
  'fresco', 'fresca', 'grande', 'chico', 'chica', 'pequeño', 'pequeña', 'mediano', 'mediana',
  'picado', 'picada', 'rebanado', 'rebanada', 'entero', 'entera', 'orgánico', 'orgánica',
  'natural', 'congelado', 'congelada', 'cocido', 'cocida', 'maduro', 'madura', 'deshuesado', 'deshuesada',
  'light', 'bajo', 'baja', 'en', 'grasa', 'sobrante',
]);

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

const INDEX = new Map<string, string>(Object.keys(SPANISH_FOODS).map((k) => [fold(k), k]));
const FOLDED_DESCRIPTORS = new Set([...DESCRIPTORS].map(fold));
// Spanish connectors: "pechuga sin piel", "frijoles de lata".
/** Words that end English food names, never Spanish ones: "chile powder", "jalapeño slices". */
const ENGLISH_TAIL = /^(?:powder|flakes?|peppers?|sauce|paste|slices?|rings?)$/;
const ES_GLUE = new Set(['de', 'del', 'la', 'el', 'con', 'sin', 'para']);
/**
 * Head nouns that are only Spanish, so "queso manchego" or "pollo rostizado" read as Spanish,
 * typed with or without accents: "jamon serrano" is serrano ham, not serrano peppers.
 */
const SPANISH_HEADS = new Set([
  'queso', 'pollo', 'carne', 'chile', 'frijol', 'frijoles', 'leche', 'jugo', 'aceite', 'vinagre', 'galleta', 'galletas', 'pescado', 'cerdo',
  'res', 'cebolla', 'cebollas', 'pimiento', 'pimientos', 'arroz', 'huevo', 'huevos', 'pan', 'crema', 'caldo', 'vino', 'cerveza', 'ron',
  'ginebra', 'vermut', 'licor', 'jerez', 'sidra', 'jamon',
  // Allergens, so the allergy check reads "camarones pelados", "almendras tostadas", "mantequilla
  // derretida" or "harina leudante" for what they are.
  'camaron', 'camarones', 'gamba', 'gambas', 'cangrejo', 'cangrejos', 'jaiba', 'jaibas', 'langosta', 'langostas', 'almeja', 'almejas',
  'mejillon', 'mejillones', 'calamar', 'calamares', 'pulpo', 'pulpos', 'ostra', 'ostras', 'ostion', 'ostiones', 'atun', 'anchoa', 'anchoas',
  'sardina', 'sardinas', 'trucha', 'truchas', 'arenque', 'arenques', 'almendra', 'almendras', 'nuez', 'nueces', 'avellana', 'avellanas',
  'pistache', 'pistaches', 'pistacho', 'pistachos', 'cacahuate', 'cacahuates', 'cacahuete', 'cacahuetes', 'mani', 'pinon', 'pinones',
  'mantequilla', 'harina', 'fideo', 'fideos',
]);

/** Singular candidates for one Spanish word, most likely first ("limones" → limon, limone). */
function singulars(w: string): string[] {
  const out = [w];
  if (w.endsWith('ces')) out.push(w.slice(0, -3) + 'z'); // nueces → nuez
  if (w.endsWith('es')) out.push(w.slice(0, -2)); // limones → limon
  if (w.endsWith('s')) out.push(w.slice(0, -1)); // tomates → tomate
  return out;
}

const isDescriptor = (w: string) => singulars(w).some((c) => FOLDED_DESCRIPTORS.has(c));

/** The lexicon key for a (folded) phrase, trying singular forms of each word. */
function lookup(words: string[]): string | undefined {
  // Plurals sit on the head noun (first word) and on adjectives (any word): try each
  // word's candidates in turn, keeping the others as typed or already singular.
  let options: string[][] = [[]];
  for (const w of words) {
    const next: string[][] = [];
    for (const o of options) for (const c of singulars(w)) next.push([...o, c]);
    options = next.slice(0, 64);
  }
  for (const o of options) {
    const hit = INDEX.get(o.join(' '));
    if (hit) return hit;
  }
  return undefined;
}

/** Lowercase, accents kept, punctuation dropped. */
function clean(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-záéíóúüñ\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The Spanish name a phrase stands for, singular and with its accents
 * ('Pimientos' → 'pimiento', 'limones' → 'limón'). Undefined when it isn't in the lexicon.
 */
export const spanishKey = memoString(spanishKeyNow);

function spanishKeyNow(raw: string): string | undefined {
  const c = fold(clean(raw));
  if (!c) return undefined;
  return lookup(c.split(' '));
}

/**
 * The English food a Spanish phrase means, or undefined if it doesn't look Spanish.
 * Known phrase → its English; otherwise "X de Y" / "X adjective" with a known head
 * noun becomes English word order ("queso manchego" → "manchego cheese").
 */
export const englishFood = memoString(englishFoodNow);

function englishFoodNow(raw: string): string | undefined {
  const typed = clean(raw);
  const c = fold(typed);
  if (!c) return undefined;
  const words = c.split(' ').filter((w) => !isDescriptor(w));
  if (!words.length) return undefined;
  // A known phrase as typed ("queso fresco" is its own cheese, "carne picada" ground beef),
  // or else without its descriptors ("tomates frescos" are tomatoes).
  const whole = lookup(c.split(' ')) ?? lookup(words);
  if (whole) return SPANISH_FOODS[whole];
  // "sin piel", "sin hueso": drop them and retry.
  const sin = words.indexOf('sin');
  if (sin > 0) return englishFood(words.slice(0, sin).join(' '));
  // Longest known head ("pechuga de pollo …", "queso …"), then the rest as a modifier.
  // Only for phrases that are clearly Spanish, so "lima beans" or "tortilla chips" stay English.
  const spanish = /[áéíóúüñ]/.test(typed) || words.some((w) => ES_GLUE.has(w)) || SPANISH_HEADS.has(words[0]);
  if (!spanish) return undefined;
  for (let n = words.length - 1; n >= 1; n--) {
    const head = lookup(words.slice(0, n));
    if (!head) continue;
    const rest = words.slice(n).filter((w) => !ES_GLUE.has(w));
    if (!rest.length) return SPANISH_FOODS[head];
    const restKey = lookup(rest);
    // An English name with a Spanish word in it, only its accent Spanish: "jalapeño pepper" is
    // a jalapeno pepper, in English order, not "pepper jalapeno".
    // "Chile powder" and "chile flakes" are English too, though "chile" is also Spanish.
    if (!restKey && !words.some((w) => ES_GLUE.has(w)) && (!SPANISH_HEADS.has(words[0]) || rest.every((w) => ENGLISH_TAIL.test(w)))) return `${SPANISH_FOODS[head]} ${rest.join(' ')}`;
    const modifier = restKey ? SPANISH_FOODS[restKey] : rest.join(' ');
    return `${modifier} ${SPANISH_FOODS[head]}`;
  }
  return undefined;
}

/** One Spanish word in the singular, by the usual rules ("frescos" → "fresco", "nueces" → "nuez"). */
function singularWord(w: string): string {
  if (w.length <= 3 || !w.endsWith('s')) return w;
  if (w.endsWith('ces')) return w.slice(0, -3) + 'z';
  // Consonant + "es" (limones, pimentones, panes); a vowel + "s" otherwise (tomates, fresas).
  if (/[^aeiouáéíóú]es$/.test(w) && !/[^aeiou](t|d|ch|gu|qu|v|p|b|c|g|f|m)es$/.test(w)) return w.slice(0, -2);
  return w.slice(0, -1);
}

/**
 * How to show a Spanish food name: singular, as the user would write it
 * ("Limones" → "limón", "tomates frescos" → "tomate fresco"). Undefined if it isn't Spanish.
 */
export const spanishName = memoString(spanishNameNow);

function spanishNameNow(raw: string): string | undefined {
  const key = spanishKey(raw);
  // Same word in both languages ("salmon", "banana", "jalapeno"): English unless typed with accents.
  if (key && fold(key) === fold(SPANISH_FOODS[key]) && !/[áéíóúüñ]/.test(clean(raw))) return undefined;
  if (key) return key;
  if (englishFood(raw) === undefined) return undefined;
  return clean(raw)
    .split(' ')
    .map((w) => {
      const k = spanishKey(w);
      return k ?? (ES_GLUE.has(w) ? w : singularWord(w));
    })
    .join(' ');
}
