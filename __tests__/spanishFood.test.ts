// Food typed in Spanish keeps its Spanish name but matches recipes, groups and
// shelf life through its English meaning. Quick-add and voice-add understand
// Spanish quantities and units.

import { englishFood, spanishName } from '../src/domain/spanishFood';
import { coreName, ingredientMatches, normalizeName } from '../src/domain/normalize';
import { classify, GROUPS, SECTIONS } from '../src/domain/taxonomy';
import { parseQuickAdd } from '../src/domain/quickAdd';
import { voiceEntries } from '../src/domain/voiceAdd';
import { speechLang } from '../src/lib/speech';
import { setLanguage } from '../src/i18n';

jest.mock('react-native', () => ({ Platform: { OS: 'web' } }));

afterEach(() => setLanguage('en'));

describe('Spanish food names', () => {
  test('keep their Spanish, singular, for display', () => {
    expect(normalizeName('Pimientos')).toBe('pimiento');
    expect(normalizeName('limones')).toBe('limón');
    expect(normalizeName('nueces')).toBe('nuez');
    expect(normalizeName('Pechugas de pollo')).toBe('pechuga de pollo');
    expect(normalizeName('tomates frescos')).toBe('tomate fresco');
    expect(normalizeName('jalapeños')).toBe('jalapeño');
    // English names with an accent or apostrophe keep the word whole.
    expect(normalizeName('Gruyère cheese')).toBe('gruyere cheese');
    expect(normalizeName('sazón seasoning')).toBe('sazon seasoning');
    expect(normalizeName("za'atar")).toBe('zaatar');
    expect(normalizeName('pickled jalapeños')).toBe('pickled jalapeno');
  });
  test('mean the English food', () => {
    expect(englishFood('pimientos rojos')).toBe('red bell pepper');
    expect(englishFood('jitomates')).toBe('tomato');
    expect(englishFood('frijoles negros')).toBe('black bean');
    expect(englishFood('pechuga de pollo sin piel')).toBe('chicken breast');
    expect(englishFood('fresas congeladas')).toBe('strawberry');
    expect(englishFood('queso manchego')).toBe('manchego cheese');
    expect(englishFood('aceite de oliva')).toBe('olive oil');
    // With or without the accent: serrano ham, not serrano peppers.
    expect(englishFood('jamón serrano')).toBe('serrano ham');
    expect(englishFood('jamon serrano')).toBe('serrano ham');
  });
  test('English stays English, even words spelled the same', () => {
    for (const n of ['onion', 'lima beans', 'tortilla chips', 'salmon', 'banana', 'pasta', 'red onion']) expect(spanishName(n)).toBeUndefined();
    expect(normalizeName('salmon')).toBe('salmon');
    expect(coreName('salmon')).toBe('salmon');
    expect(coreName('red onion')).toBe('onion');
  });
  test('match recipe ingredients', () => {
    expect(ingredientMatches('pimientos', 'bell pepper')).toBe(true);
    expect(ingredientMatches('pechugas de pollo', 'chicken')).toBe(true);
    expect(ingredientMatches('cebolla morada', 'onion')).toBe(true);
    expect(ingredientMatches('jitomates', 'tomato')).toBe(true);
    expect(ingredientMatches('leche', 'milk')).toBe(true);
    expect(ingredientMatches('huevos', 'egg')).toBe(true);
    expect(ingredientMatches('arroz', 'rice')).toBe(true);
    expect(ingredientMatches('queso', 'cheese')).toBe(true);
    expect(ingredientMatches('aguacates', 'avocado')).toBe(true);
    expect(ingredientMatches('jalapeños', 'jalapeno')).toBe(true);
    expect(ingredientMatches('jalapeño', 'jalapeño')).toBe(true);
    expect(ingredientMatches('semillas de chía', 'chia seed')).toBe(true);
    expect(ingredientMatches('semillas de ajonjolí', 'sesame seed')).toBe(true);
    // Different foods still don't match.
    expect(ingredientMatches('queso crema', 'cheese')).toBe(false);
    expect(ingredientMatches('leche de coco', 'milk')).toBe(false);
    expect(ingredientMatches('cebolla', 'garlic')).toBe(false);
    expect(ingredientMatches('jamon serrano', 'serrano pepper')).toBe(false);
  });
  test('go in the right group', () => {
    expect(classify('pechuga de pollo')).toBe('poultry');
    expect(classify('queso crema')).toBe('cheese');
    expect(classify('salsa de soya')).toBe('condiments');
    expect(classify('helado')).toBe('ice_cream');
    expect(classify('espinacas')).toBe('leafy');
    expect(classify('frijoles negros')).toBe('canned');
  });
  test('everyday pantry words: olives, capers, pickles, syrups, molasses, piloncillo', () => {
    expect(englishFood('aceitunas')).toBe('olives');
    expect(englishFood('aceitunas negras')).toBe('black olives');
    expect(englishFood('alcaparras')).toBe('capers');
    expect(englishFood('pepinillos')).toBe('pickle');
    expect(englishFood('jarabe')).toBe('syrup');
    expect(englishFood('jarabe de maíz')).toBe('corn syrup');
    expect(englishFood('melaza')).toBe('molasses');
    expect(englishFood('piloncillo')).toBe('brown sugar');
    // Kept in Spanish, singular, for display.
    expect(normalizeName('Aceitunas verdes')).toBe('aceituna verde');
    expect(normalizeName('alcaparras')).toBe('alcaparra');
    // They match the recipes' English names.
    expect(ingredientMatches('aceitunas', 'olive')).toBe(true);
    // Plain olives aren't the kalamatas a recipe names (they may be black or green).
    expect(ingredientMatches('aceitunas', 'kalamata olive')).toBe(false);
    expect(ingredientMatches('alcaparras', 'caper')).toBe(true);
    expect(ingredientMatches('pepinillos', 'dill pickle')).toBe(true);
    expect(ingredientMatches('piloncillo', 'brown sugar')).toBe(true);
    expect(ingredientMatches('melaza', 'molasses')).toBe(true);
    expect(ingredientMatches('aceitunas', 'olive oil')).toBe(false);
    // And go where the English ones go.
    expect(classify('aceitunas')).toBe('canned');
    expect(classify('alcaparras')).toBe('condiments');
    expect(classify('pepinillos')).toBe('condiments');
    expect(classify('jarabe')).toBe('sweeteners');
    expect(classify('melaza')).toBe('sweeteners');
    expect(classify('piloncillo')).toBe('sweeteners');
    // "Panela" alone is left out on purpose (queso panela in Mexico, cane sugar in Colombia).
    expect(englishFood('panela')).toBeUndefined();
    expect(classify('queso panela')).toBe('cheese');
  });
});

describe('group and section labels', () => {
  test('follow the app language', () => {
    expect(GROUPS.poultry.label).toBe('Poultry');
    expect(SECTIONS[0].label).toBe('Meat & seafood');
    setLanguage('es');
    expect(GROUPS.poultry.label).toBe('Aves');
    expect(SECTIONS[0].label).toBe('Carne y mariscos');
  });
});

describe('Spanish quick-add', () => {
  const short = (t: string) => parseQuickAdd(t).map((e) => `${e.count} ${e.name}${e.qtyLevel === 'full' ? '' : ` (${e.qtyLevel})`}`);
  test('number words, units and "y"', () => {
    expect(short('dos pimientos, leche, media bolsa de espinacas y una docena de huevos')).toEqual([
      '2 pimiento',
      '1 leche',
      '1 espinaca (half)',
      '12 huevo',
    ]);
    expect(short('1 kilo de arroz')).toEqual(['1 arroz']);
    expect(short('2 latas de frijoles negros')).toEqual(['2 frijol negro']);
    expect(short('un par de aguacates')).toEqual(['2 aguacate']);
    expect(short('media docena de huevos')).toEqual(['6 huevo']);
    expect(short('un poco de queso')).toEqual(['1 queso (little)']);
    expect(short('tres limones')).toEqual(['3 limón']);
    expect(short('unos jitomates')).toEqual(['1 jitomate']);
  });
  test('media crema is a cream, not half of one', () => {
    expect(short('media crema')).toEqual(['1 media crema']);
    expect(short('Media Crema y café')).toEqual(['1 media crema', '1 café']);
    expect(short('la media crema')).toEqual(['1 media crema']);
    // "Media" before anything else is still half.
    expect(short('media lata de media crema')).toEqual(['1 media crema (half)']);
    expect(short('media taza de crema')).toEqual(['1 crema (half)']);
  });
  test('medio galón is the size, not half of one', () => {
    expect(short('medio galón de leche')).toEqual(['1 leche']);
  });
  test('English is unchanged', () => {
    expect(short('2 onions, milk, half a bag of spinach and a dozen eggs')).toEqual(['2 onion', '1 milk', '1 spinach (half)', '12 egg']);
  });
});

describe('Spanish voice-add', () => {
  test('lead-ins, fillers and places', () => {
    const got = voiceEntries('Compré pollo, dos pimientos y arroz. El helado en el congelador');
    expect(got.map((e) => [e.name, e.count, e.location])).toEqual([
      ['pollo', 1, undefined],
      ['pimiento', 2, undefined],
      ['arroz', 1, undefined],
      ['helado', 1, 'freezer'],
    ]);
    const more = voiceEntries('acabo de comprar tres plátanos y también una bolsa de zanahorias para la despensa');
    expect(more.map((e) => [e.name, e.count, e.location])).toEqual([
      ['plátano', 3, undefined],
      ['zanahoria', 1, 'pantry'],
    ]);
  });
  test('media crema is a cream, not half of one', () => {
    expect(voiceEntries('compré media crema y huevos')).toEqual([
      { name: 'media crema', count: 1, qtyLevel: 'full' },
      { name: 'huevo', count: 1, qtyLevel: 'full' },
    ]);
    expect(voiceEntries('media crema en el refri')).toEqual([{ name: 'media crema', count: 1, qtyLevel: 'full', location: 'fridge' }]);
  });
  test('listens in the app language', () => {
    expect(speechLang('es-AR', 'es')).toBe('es-AR');
    expect(speechLang('en-US', 'es')).toBe('es-MX');
    expect(speechLang('es-AR', 'en')).toBe('en-US');
    expect(speechLang(undefined, 'en')).toBe('en-US');
  });
});

import { parseNoteLine, locationHeader } from '../src/domain/noteParser';

describe('Spanish kitchen lists', () => {
  const today = new Date(2026, 11, 14);
  test('headings, dates, sealed and places', () => {
    expect(locationHeader('Congelador:')).toBe('freezer');
    expect(locationHeader('REFRI')).toBe('fridge');
    expect(locationHeader('Despensa')).toBe('pantry');
    setLanguage('es');
    const a = parseNoteLine('2 pechugas de pollo, vence el 4 de enero de 2027', { today })!;
    expect([a.name, a.count, a.printedDate, a.dateKind]).toEqual(['pechuga de pollo', 2, '2027-01-04', 'use-by']);
    const b = parseNoteLine('queso crema sin abrir, consumir antes de 20/01/2027', { today })!;
    expect([a.issues, b.name, b.opened, b.printedDate, b.dateKind]).toEqual([[], 'queso crema', false, '2027-01-20', 'best-by']);
    const c = parseNoteLine('espinacas en el congelador, úsalas pronto', { today })!;
    expect([c.name, c.location, c.useSoon]).toEqual(['espinaca', 'freezer', true]);
    const d = parseNoteLine('jalapeños, queda la mitad', { today })!;
    expect([d.name, d.qtyLevel]).toEqual(['jalapeño', 'half']);
  });
  test('English numeric dates stay month first', () => {
    const e = parseNoteLine('cream cheese best by 1/20/2027', { today })!;
    expect(e.printedDate).toBe('2027-01-20');
  });
});

import { isAllergen } from '../src/domain/taste';

describe('allergies typed in Spanish', () => {
  test('groups expand like the English ones', () => {
    expect(isAllergen('cheddar cheese', ['lácteos'])).toBe(true);
    expect(isAllergen('butter', ['Lacteos'])).toBe(true);
    expect(isAllergen('shrimp', ['mariscos'])).toBe(true);
    expect(isAllergen('cashew', ['nueces'])).toBe(true);
    expect(isAllergen('peanut', ['cacahuates'])).toBe(true);
    expect(isAllergen('mayonnaise', ['huevo'])).toBe(true);
    expect(isAllergen('tuna', ['pescado'])).toBe(true);
    expect(isAllergen('tofu', ['soya'])).toBe(true);
    expect(isAllergen('tahini', ['ajonjolí'])).toBe(true);
    expect(isAllergen('spaghetti', ['trigo'])).toBe(true);
  });
  test('single foods in Spanish match too', () => {
    expect(isAllergen('shrimp', ['camarones'])).toBe(true);
    expect(isAllergen('strawberry', ['fresas'])).toBe(true);
    expect(isAllergen('rice', ['mariscos'])).toBe(false);
  });
  test('a food named in Spanish is checked by what it is in English', () => {
    expect(isAllergen('ajonjolí', ['sesame'])).toBe(true);
    expect(isAllergen('semillas de sésamo', ['sesame'])).toBe(true);
    expect(isAllergen('aceite de sésamo', ['sesame'])).toBe(true);
    expect(isAllergen('mantequilla de maní', ['peanuts'])).toBe(true);
    expect(isAllergen('leche condensada', ['dairy'])).toBe(true);
    expect(isAllergen('salsa de soja', ['soy'])).toBe(true);
    expect(isAllergen('Nutella', ['nuts'])).toBe(true);
    expect(isAllergen('arroz', ['sesame'])).toBe(false);
    // Look-alikes pass in Spanish as in English.
    expect(isAllergen('leche de coco', ['dairy'])).toBe(false);
    expect(isAllergen('berenjena', ['eggs'])).toBe(false);
    expect(isAllergen('mantequilla de maní', ['dairy'])).toBe(false);
  });

  /** The foods in the list that don't count for the allergy. */
  const missed = (allergy: string, foods: string[]) => foods.filter((f) => !isAllergen(f, [allergy]));

  test('seafood, nata and pine nuts in Spanish, under the group in either language', () => {
    const shellfish = ['pulpo', 'pulpos', 'ostra', 'ostras', 'ostión', 'ostiones', 'ostion', 'salsa de ostión', 'salsa de ostion', 'salsa de ostras'];
    expect(missed('shellfish', shellfish)).toEqual([]);
    expect(missed('mariscos', shellfish)).toEqual([]);
    const fish = ['anchoa', 'anchoas', 'sardina', 'sardinas', 'trucha', 'truchas'];
    expect(missed('fish', fish)).toEqual([]);
    expect(missed('pescado', fish)).toEqual([]);
    expect(missed('dairy', ['nata', 'natas'])).toEqual([]);
    expect(missed('lácteos', ['nata', 'natas'])).toEqual([]);
    const pineNuts = ['piñón', 'piñones', 'pinon', 'pinones'];
    expect(missed('tree nuts', pineNuts)).toEqual([]);
    expect(missed('nueces de árbol', pineNuts)).toEqual([]);
  });

  test('the same names match recipes and show in Spanish', () => {
    expect(normalizeName('ostiones')).toBe('ostión');
    expect(normalizeName('pinones')).toBe('piñón');
    expect(normalizeName('anchoas')).toBe('anchoa');
    expect(ingredientMatches('pulpo', 'octopus')).toBe(true);
    expect(ingredientMatches('ostras', 'oysters')).toBe(true);
    expect(ingredientMatches('anchoas', 'anchovies')).toBe(true);
    expect(ingredientMatches('sardinas', 'sardines')).toBe(true);
    expect(ingredientMatches('trucha', 'trout')).toBe(true);
    expect(ingredientMatches('piñones', 'pine nuts')).toBe(true);
    expect(ingredientMatches('salsa de ostión', 'oyster sauce')).toBe(true);
    expect(ingredientMatches('nata', 'heavy cream')).toBe(true);
    expect(ingredientMatches('nata montada', 'whipped cream')).toBe(true);
    // Oyster sauce isn't oysters, as in English.
    expect(ingredientMatches('salsa de ostión', 'oysters')).toBe(false);
    // Nata de coco is coconut jelly, not cream.
    expect(ingredientMatches('nata de coco', 'coconut cream')).toBe(false);
    expect(isAllergen('nata de coco', ['dairy'])).toBe(false);
  });

  test.each<[string, string, string[]]>([
    [
      'fish',
      'pescado',
      [
        'boquerones', 'caballa', 'macarela', 'jurel', 'arenque', 'lenguado', 'lubina', 'róbalo', 'robalo', 'lobina', 'mero', 'huachinango',
        'pargo', 'fletán', 'abadejo', 'basa', 'panga', 'mojarra', 'pez espada', 'merluza', 'anguila', 'corvina', 'huevas', 'kanikama',
        'palitos de cangrejo',
      ],
    ],
    [
      'shellfish',
      'mariscos',
      [
        'mariscos', 'pulpitos', 'quisquillas', 'gambones', 'cigalas', 'bogavante', 'centolla', 'centollo', 'callos de hacha',
        'conchas de abanico', 'chirlas', 'berberechos', 'choros', 'choritos', 'chipirones', 'sepia', 'jibia', 'abulón', 'camarones pelados',
        'gambas al ajillo',
      ],
    ],
    [
      'eggs',
      'huevo',
      [
        'blanquillos', 'yemas', 'yemas de huevo', 'claras de huevo', 'merengue', 'ponche de huevo', 'suflé', 'natillas', 'alioli',
        'salsa holandesa', 'salsa tártara', 'tortilla española', 'tortilla de patatas', 'tortilla de papa', 'tortilla francesa',
      ],
    ],
    [
      'dairy',
      'lácteos',
      [
        'suero de leche', 'proteína de suero', 'proteína en polvo', 'natillas', 'arequipe', 'manjar blanco', 'quesillo', 'ricota',
        'muzzarella', 'mozarela', 'provoleta', 'jocoque', 'tarta de queso', 'mantequilla derretida', 'salsa blanca', 'besamel', 'hojaldre',
      ],
    ],
    [
      'gluten',
      'trigo',
      [
        'harina integral', 'harina leudante', 'coditos', 'lasaña', 'ñoquis', 'ravioles', 'canelones', 'galletitas', 'crutones', 'picatostes',
        'hojaldre', 'masa quebrada', 'pastel', 'tarta', 'queque', 'bizcocho', 'bizcochuelo', 'ponqué', 'panqué', 'magdalenas', 'mantecadas',
        'obleas', 'barquillos', 'panqueques', 'gofres', 'wafles', 'crepas', 'medialunas', 'cruasanes', 'empanadillas', 'roles de canela',
        'rollitos de primavera', 'tabulé', 'barra de pan',
      ],
    ],
    [
      'tree nuts',
      'nueces de árbol',
      [
        'pecanas', 'pacanas', 'castañas de cajú', 'merey', 'castañas de Brasil', 'castañas de Pará', 'castañas', 'frutos secos', 'mazapán',
        'turrón', 'almendras tostadas',
      ],
    ],
    // Mexican mazapán is made of peanuts.
    ['peanuts', 'cacahuates', ['mazapán', 'mazapan']],
    ['soy', 'soya', ['soja', 'lecitina de soja', 'proteína de soja', 'leche de soja']],
    ['sesame', 'ajonjolí', ['humus', 'baba ganush']],
  ])('%s from Mexico, Spain and Latin America, under %s too', (english, spanish, foods) => {
    expect(missed(english, foods)).toEqual([]);
    expect(missed(spanish, foods)).toEqual([]);
  });

  /** The foods in the list that count for the allergy. */
  const flagged = (allergy: string, foods: string[]) => foods.filter((f) => isAllergen(f, [allergy]));

  test('look-alikes among them stay unflagged', () => {
    // Water chestnuts and chestnut mushrooms aren't tree nuts, in either language; chestnuts are.
    expect(flagged('tree nuts', ['castañas de agua', 'water chestnuts', 'chestnut mushrooms'])).toEqual([]);
    expect(missed('tree nuts', ['castañas', 'chestnuts', 'chestnut flour'])).toEqual([]);
    // "Chestnuts" typed as an allergy still counts everything named for them.
    expect(missed('chestnuts', ['water chestnuts', 'chestnut mushrooms'])).toEqual([]);
    // Marzipan named in English is almond paste, not the peanut mazapán.
    expect(isAllergen('marzipan', ['peanuts'])).toBe(false);
    expect(isAllergen('marzipan', ['tree nuts'])).toBe(true);
    // Corn flours aren't wheat flour.
    expect(flagged('gluten', ['harina pan', 'harina P.A.N.', 'harina precocida', 'harina Maseca', 'harina de maíz'])).toEqual([]);
    // Hake and eel count under their English names too, but milkshakes and orange peel don't.
    expect(missed('fish', ['hake', 'eel'])).toEqual([]);
    expect(flagged('fish', ['milkshake', 'protein shake', 'orange peel'])).toEqual([]);
    // "Clara" alone is also a light beer.
    expect(isAllergen('cerveza clara', ['eggs'])).toBe(false);
  });

  test('phrases with "en" and allergens named first read as the food', () => {
    expect(englishFood('ajo en polvo')).toBe('garlic powder');
    expect(englishFood('atún en lata')).toBe('canned tuna');
    expect(ingredientMatches('chile en polvo', 'chili powder')).toBe(true);
    expect(ingredientMatches('levadura en polvo', 'baking powder')).toBe(true);
    expect(isAllergen('camarones pelados', ['shellfish'])).toBe(true);
    expect(isAllergen('almendras fileteadas', ['tree nuts'])).toBe(true);
    expect(isAllergen('mantequilla suavizada', ['dairy'])).toBe(true);
    expect(isAllergen('harina leudante', ['gluten'])).toBe(true);
    expect(isAllergen('cacahuates japoneses', ['peanuts'])).toBe(true);
  });

  test('"leche" typed as an allergy counts all dairy, as "milk" does', () => {
    expect(missed('leche', ['cheddar cheese', 'queso fresco', 'mantequilla', 'yogurt', 'leche'])).toEqual([]);
    expect(missed('milk', ['cheddar cheese', 'queso fresco', 'mantequilla', 'yogurt', 'leche'])).toEqual([]);
  });

  test('the new names match recipes and show in Spanish', () => {
    expect(normalizeName('castañas')).toBe('castaña');
    expect(normalizeName('pecanas')).toBe('pecana');
    expect(ingredientMatches('merluza', 'hake')).toBe(true);
    expect(ingredientMatches('caballa', 'mackerel')).toBe(true);
    expect(ingredientMatches('yemas', 'egg yolks')).toBe(true);
    expect(ingredientMatches('suero de leche', 'buttermilk')).toBe(true);
    expect(ingredientMatches('ricota', 'ricotta')).toBe(true);
    expect(ingredientMatches('pecanas', 'pecans')).toBe(true);
    expect(ingredientMatches('hojaldre', 'puff pastry')).toBe(true);
    expect(ingredientMatches('harina pan', 'masarepa')).toBe(true);
    expect(ingredientMatches('castañas de agua', 'water chestnuts')).toBe(true);
    // Not the wheat flour or the tortillas they look like.
    expect(ingredientMatches('harina pan', 'all-purpose flour')).toBe(false);
    expect(ingredientMatches('tortilla española', 'corn tortillas')).toBe(false);
    expect(ingredientMatches('tortilla española', 'tortillas')).toBe(false);
  });
});
