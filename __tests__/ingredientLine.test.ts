import { parseIngredientLine, parseIngredientLines } from '../src/domain/ingredientLine';
import { ingredientMatches } from '../src/domain/normalize';
import { isStaple } from '../src/domain/matcher';
import { itemMatches } from '../src/domain/inventory';
import { parseUserIngredients } from '../src/domain/userRecipe';
import { swapsListedFor } from '../src/domain/swaps';
import { classify } from '../src/domain/taxonomy';

const name = (line: string) => parseIngredientLine(line)?.name;

describe('ingredient names keep the words that make the food', () => {
  it.each([
    ['2 tbsp hot sauce', 'hot sauce'],
    ['2 tbsp buffalo hot sauce', 'buffalo hot sauce'],
    ['4 hot dogs', 'hot dog'],
    ['4 hot dog buns', 'hot dog bun'],
    ['1 tbsp hot honey', 'hot honey'],
    ['1 lb hot italian sausage', 'hot italian sausage'],
    ['1 cup hot chocolate mix', 'hot chocolate mix'],
    ['1 cup cold brew coffee', 'cold brew coffee'],
    ['4 oz cold cuts', 'cold cut'],
    ['1/2 cup dry white wine', 'dry white wine'],
    ['1 bottle red wine', 'red wine'],
    ['2 tbsp red wine vinegar', 'red wine vinegar'],
    ['1/4 cup white vinegar', 'white vinegar'],
    ['1/4 tsp white pepper', 'white pepper'],
    ['2 (15-ounce) cans white beans, drained', 'white bean'],
    ['1/2 cup white chocolate chips', 'white chocolate chip'],
    ['4 egg whites', 'egg white'],
    ['1/2 cup red lentils, rinsed', 'red lentil'],
    ['2 tbsp red curry paste', 'red curry paste'],
    ['1 jar roasted red peppers, drained', 'roasted red pepper'],
    ['1/2 head red cabbage, shredded', 'red cabbage'],
    ['1 box red velvet cake mix', 'red velvet cake mix'],
    ['1 tbsp yellow mustard', 'yellow mustard'],
    ['2 yellow squash, sliced', 'yellow squash'],
    ['2 cups whole wheat flour', 'whole wheat flour'],
    ['1 tbsp whole grain mustard', 'whole grain mustard'],
    ['1 cup whole milk', 'whole milk'],
    ['1 whole chicken (4 lb)', 'whole chicken'],
    ['1 tsp ground ginger', 'ground ginger'],
    ['1 tbsp ground mustard', 'ground mustard'],
    ['1 lb ground lamb', 'ground lamb'],
    ['1/2 cup dried cranberries', 'dried cranberry'],
    ['1 cup dried apricots, chopped', 'dried apricot'],
    ['2 tbsp dried shrimp', 'dried shrimp'],
    ['3 dried red chiles', 'dried red chile'],
    ['2 tbsp sun dried tomatoes', 'sun-dried tomato'],
  ])('%s → %s', (line, expected) => {
    expect(name(line)).toBe(expected);
  });
});

describe('words that only describe the food still go', () => {
  it.each([
    ['2 cups hot water', 'water'],
    ['2 cups hot cooked rice', 'rice'],
    ['2 cups hot vegetable broth', 'vegetable broth'],
    ['1/2 cup warm water', 'water'],
    ['1/2 cup cold unsalted butter, cubed', 'butter'],
    ['1 cup cold heavy cream', 'heavy cream'],
    ['2 whole eggs', 'egg'],
    ['2 tsp dried oregano', 'oregano'],
    ['8 oz dried egg noodles', 'egg noodle'],
    ['1/2 tsp freshly ground pepper', 'pepper'],
    ['1/2 cup ground almonds', 'almond'],
    ['2 large yellow onions, thinly sliced', 'onion'],
    ['1 large white onion', 'onion'],
    ['1 red onion, sliced', 'red onion'],
    ['1 tbsp fresh ginger, grated', 'ginger'],
    ['1 package fully cooked chicken sausage', 'chicken sausage'],
    // A name at the end still takes in the words before it, so the fridge's version counts.
    ['1 lb lean ground beef', 'ground beef'],
    ['1 1/2 cups light brown sugar, packed', 'brown sugar'],
    ['1 red bell pepper', 'bell pepper'],
    ['Freshly cracked black pepper', 'black pepper'],
  ])('%s → %s', (line, expected) => {
    expect(name(line)).toBe(expected);
  });

  it('keeps the rest of a name that only starts with one of those foods', () => {
    expect(name('Olive oil cooking spray')).toBe('olive oil cooking spray');
    expect(name('1 can olive oil-packed tuna')).toBe('olive oil-packed tuna');
    expect(name('8 oz sweet potato starch noodles')).toBe('sweet potato starch noodle');
    expect(name('2 tbsp black bean sauce')).toBe('black bean sauce');
    expect(name('1 tub cream cheese frosting')).toBe('cream cheese frosting');
  });

  it('never drops what makes it a different food', () => {
    expect(name('1 cup vegan cream cheese')).toBe('vegan cream cheese');
    expect(name('1/2 cup dairy-free sour cream')).toBe('dairy-free sour cream');
    expect(name('1 lb plant-based ground beef')).toBe('plant-based ground beef');
    expect(name('2 tbsp fermented black beans')).toBe('fermented black bean');
  });

  it('gives one name to foods with more than one', () => {
    expect(name('1/2 tsp crushed red pepper')).toBe('red pepper flake');
    expect(name('1 tsp red pepper flakes')).toBe('red pepper flake');
    expect(name('1/2 tsp ground red pepper')).toBe('cayenne pepper');
    expect(name('1 cup half and half')).toBe('half and half');
    expect(name('1 cup half-and-half')).toBe('half and half');
    expect(name('1/2 cup half & half')).toBe('half and half');
    expect(name('6 whole black peppercorns')).toBe('black pepper');
  });
});

describe('small words inside a name', () => {
  it.each([
    ['1/2 tsp cream of tartar', 'cream of tartar'],
    ['1 can cream of mushroom soup', 'cream of mushroom soup'],
    ['2 lb beef eye of round roast', 'beef eye of round roast'],
    ['4 ears corn on the cob', 'corn on the cob'],
    ['1 box mac and cheese', 'mac and cheese'],
    ['1 bag salt and vinegar chips', 'salt and vinegar chip'],
    ['1/2 cup sour cream and onion dip', 'sour cream and onion dip'],
    ['1 bag frozen peas and carrots', 'frozen peas and carrot'],
  ])('%s → %s', (line, expected) => {
    expect(name(line)).toBe(expected);
  });

  it('still takes the first of two foods on one line', () => {
    expect(name('Salt and freshly ground black pepper')).toBe('salt');
    expect(name('salt & pepper')).toBe('salt');
    expect(name('2 tbsp butter and oil')).toBe('butter');
    expect(name('1 onion and 2 carrots')).toBe('onion');
    expect(name('1/2 tsp each salt and pepper')).toBe('salt');
    expect(name('pinch each of salt and pepper')).toBe('salt');
    expect(name('1 tsp each cumin and coriander')).toBe('cumin');
  });
});

describe('"or" in a line', () => {
  it.each([
    // The first choice, made whole when it only names a kind of the second.
    ['2 cups chicken or vegetable broth', 'chicken broth'],
    ['1 tbsp olive or vegetable oil', 'olive oil'],
    ['2 tbsp lemon or lime juice', 'lemon juice'],
    ['1 cup red or white wine', 'red wine'],
    ['1 cup dry white or red wine', 'dry white wine'],
    ['red or white wine vinegar', 'red wine vinegar'],
    ['light or dark brown sugar', 'brown sugar'],
    ['1 cup fresh or frozen blueberries', 'blueberry'],
    ['salted or unsalted butter', 'butter'],
    ['sea or kosher salt', 'sea salt'],
    ['corn or flour tortillas', 'corn tortilla'],
    ['penne or rigatoni pasta', 'penne pasta'],
    ['hickory or apple wood pellets', 'hickory wood pellet'],
    ['1 cup whole or 2% milk', 'whole milk'],
    // The first choice when it's a food of its own.
    ['2 tbsp butter or olive oil', 'butter'],
    ['1/2 cup chopped walnuts or pecans', 'walnut'],
    ['2 tbsp chopped fresh parsley or cilantro', 'parsley'],
    ['1 cup milk or heavy cream', 'milk'],
    ['water or chicken broth', 'water'],
    ['honey or maple syrup', 'honey'],
    ['shallot or red onion', 'shallot'],
    ['spinach or baby kale', 'spinach'],
    ['1 lb ground beef or turkey', 'ground beef'],
    ['1 cup sour cream or plain greek yogurt', 'sour cream'],
    ['1 cup milk or 1/2 cup cream', 'milk'],
    ['salt and/or pepper', 'salt'],
  ])('%s → %s', (line, expected) => {
    expect(name(line)).toBe(expected);
  });
});

describe('amounts written out', () => {
  it.each([
    ['Juice of 1 lemon', 'lemon', 'all'],
    ['Zest and juice of 1 lime', 'lime', 'all'],
    ['juice of 1/2 orange', 'orange', 'half'],
    ['juice of half a lime', 'lime', 'half'],
    ['half an onion, diced', 'onion', 'half'],
    ['a pinch of salt', 'salt', 'some'],
    ['a handful of spinach', 'spinach', 'some'],
    ['a knob of butter', 'butter', 'some'],
    ['1 scoop vanilla protein powder', 'vanilla protein powder', 'some'],
    ['two eggs', 'egg', 'all'],
    ['a dozen eggs', 'egg', 'all'],
    ['one 14-ounce can coconut milk', 'coconut milk', 'all'],
    ['a 1/2 cup of milk', 'milk', 'some'],
    ['one 2 lb bag of rice', 'rice', 'all'],
    ['1 14-ounce can coconut milk', 'coconut milk', 'all'],
    ['15 oz can black beans', 'black bean', 'all'],
    ['2 8-inch flour tortillas', 'flour tortilla', 'all'],
    ['1 2-inch piece ginger', 'ginger', 'all'],
    ['1 cup plus 2 tablespoons flour', 'flour', 'some'],
    ['about 2 cups flour', 'flour', 'some'],
    ['1 heaping tablespoon flour', 'flour', 'some'],
    ['2 or 3 cloves garlic', 'garlic', 'all'],
    ['4 strips bacon', 'bacon', 'all'],
    ['1 envelope onion soup mix', 'onion soup mix', 'all'],
    ['2 sheets puff pastry', 'puff pastry', 'all'],
    ['1 tin of tuna', 'tuna', 'all'],
    ['2 rashers of bacon', 'bacon', 'all'],
    ['1 wedge of brie', 'brie', 'all'],
    ['1 thumb-sized piece of ginger', 'ginger', 'all'],
    ['1 inch piece of fresh ginger', 'ginger', 'all'],
    ['1 cup of the sauce', 'sauce', 'some'],
  ])('%s → %s (%s)', (line, expected, use) => {
    expect(parseIngredientLine(line)).toMatchObject({ name: expected, use });
  });

  it('leaves numbers and units that are part of the food', () => {
    expect(name('five spice powder')).toBe('five spice powder');
    expect(name('three bean salad')).toBe('three bean salad');
    expect(name('2 strip steaks')).toBe('strip steak');
    expect(name('2 cloves')).toBe('clove');
    expect(name('rainbow sprinkles')).toBe('rainbow sprinkle');
  });

  it('drops serving notes and examples', () => {
    expect(name('vegetable oil for frying')).toBe('vegetable oil');
    expect(name('1 cup butter at room temperature')).toBe('butter');
    expect(name('1 cup mixed berries such as raspberries and blueberries')).toBe('mixed berry');
    expect(name('1 lb white fish like cod')).toBe('white fish');
    expect(parseIngredientLine('Salt to taste')).toEqual({ name: 'salt', use: 'all', optional: true });
  });
});

describe('the names work with the fridge and staples', () => {
  it('matches the same foods, not ones that share a word', () => {
    expect(ingredientMatches('hot sauce', name('2 tbsp hot sauce')!)).toBe(true);
    expect(ingredientMatches('barbecue sauce', name('2 tbsp hot sauce')!)).toBe(false);
    expect(ingredientMatches('olive oil', name('1 tbsp olive or vegetable oil')!)).toBe(true);
    expect(ingredientMatches('kalamata olive', name('1 tbsp olive or vegetable oil')!)).toBe(false);
    expect(ingredientMatches('chicken broth', name('2 cups chicken or vegetable broth')!)).toBe(true);
    expect(ingredientMatches('cream of tartar', name('1/2 tsp cream of tartar')!)).toBe(true);
    expect(ingredientMatches('ground beef', name('1 lb lean ground beef')!)).toBe(true);
    expect(ingredientMatches('bell pepper', name('1 red bell pepper')!)).toBe(true);
    expect(ingredientMatches('olive oil', name('1 can olive oil-packed tuna')!)).toBe(false);
    expect(ingredientMatches('red pepper flake', name('1/2 tsp crushed red pepper')!)).toBe(true);
    // Cream of tartar isn't cream: it doesn't stand in for cream or get cream's swaps.
    expect(ingredientMatches(name('1/2 tsp cream of tartar')!, 'cream')).toBe(false);
    expect(swapsListedFor(name('1/2 tsp cream of tartar')!)).toEqual([]);
  });

  it('half and half matches with or without hyphens', () => {
    expect(ingredientMatches('half-and-half', name('1 cup half and half')!)).toBe(true);
    expect(ingredientMatches('half and half', 'half-and-half')).toBe(true);
  });

  it('a plain one-word food in the fridge still covers the named kind', () => {
    expect(ingredientMatches('milk', name('1 cup whole milk')!)).toBe(true);
    expect(ingredientMatches('egg', name('4 egg whites')!)).toBe(true);
    // Fresh cranberries and a ginger root aren't the dried fruit or the ground spice.
    expect(ingredientMatches('cranberry', name('1/2 cup dried cranberries')!)).toBe(false);
    expect(ingredientMatches('ginger', name('1 tsp ground ginger')!)).toBe(false);
    // In the pantry they are.
    expect(itemMatches({ name: 'cranberry', location: 'pantry' }, name('1/2 cup dried cranberries')!)).toBe(true);
    expect(itemMatches({ name: 'cranberry', location: 'pantry' }, 'fresh cranberries')).toBe(false);
    expect(itemMatches({ name: 'ginger', location: 'pantry' }, name('1 tsp ground ginger')!)).toBe(true);
    expect(itemMatches({ name: 'ginger', location: 'fridge' }, name('1 tsp ground ginger')!)).toBe(false);
  });

  it('staples still count', () => {
    const staples = ['salt', 'pepper', 'olive oil', 'sugar', 'flour'];
    for (const line of ['6 whole black peppercorns', '1/4 tsp ground black pepper', '3 tbsp white sugar', '2 cups all-purpose flour', '2 tbsp extra-virgin olive oil']) {
      expect(isStaple(name(line)!, staples)).toBe(true);
    }
    // White pepper is another spice, and whole wheat flour bakes differently.
    for (const line of ['1/4 tsp white pepper', '2 cups whole wheat flour']) {
      expect(isStaple(name(line)!, staples)).toBe(false);
    }
  });

  it('shopping aisles and swaps know the names', () => {
    expect(classify(name('4 hot dogs')!)).toBe('sausages');
    expect(classify(name('2 tbsp hot sauce')!)).toBe('hot_sauce');
    expect(classify(name('1 cup half-and-half')!)).toBe('milk_cream');
    expect(swapsListedFor(name('1 cup half-and-half')!).map((sw) => sw.id)).toContain('half-and-half-milk-cream');
  });

  it('typed recipes and imports get the same names', () => {
    expect(parseUserIngredients('2 tbsp hot sauce\n4 hot dogs\n1 cup cold brew coffee').map((i) => i.name)).toEqual([
      'hot sauce',
      'hot dog',
      'cold brew coffee',
    ]);
    expect(parseIngredientLines(['1 cup white rice', '2 cups rice', '1 red pepper', '1 yellow pepper']).map((i) => i.name)).toEqual([
      'white rice',
      'rice',
      'red pepper',
      'yellow pepper',
    ]);
  });
});
