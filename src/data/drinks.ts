// Built-in zero-proof drinks: every platform, the phone app included. Shown only
// when Drinks are on (Taste & settings → Drinks); see src/domain/drinks.ts.
//
// Rules for this file (a test checks them):
// - Nothing with alcohol in it, nothing that stands in for it: no bitters, no
//   "non-alcoholic" beer, wine or spirits (they can have up to 0.5%).
// - No cocktail names, and no words for alcohol, in a title, ingredient, step or
//   garnish. These are drinks in their own right, not cocktails with the alcohol
//   left out. Glasses are "tall", "short", "stemmed": not "wine" or "martini" glasses.
// - Special bar tools are never required: a jar with a tight lid shakes, the back
//   of a spoon presses mint.
//
// Which cocktail each drink stands in for is kept in src/data/cocktails.web.ts,
// the web-only file; nothing here names one.

import type { DrinkInfo, Recipe, RecipeIngredient } from '../domain/types';

/** An ingredient with its amount for the recipe's servings. */
const d = (name: string, amount?: string, optional = false): RecipeIngredient => ({
  name,
  use: 'some',
  ...(amount ? { amount } : {}),
  ...(optional ? { optional } : {}),
});

const SHAKE = 'in a shaker or a jar with a tight lid';

function drink(
  id: string,
  title: string,
  info: Omit<DrinkInfo, 'zeroProof'>,
  r: Pick<Recipe, 'ingredients' | 'steps'> & Partial<Pick<Recipe, 'minutes' | 'activeMinutes' | 'servings' | 'cuisine'>>,
): Recipe {
  return {
    id: `zp-${id}`,
    title,
    kind: 'recipe',
    minutes: r.minutes ?? 5,
    ...(r.activeMinutes ? { activeMinutes: r.activeMinutes } : {}),
    ...(r.cuisine ? { cuisine: r.cuisine } : {}),
    servings: r.servings ?? 1,
    tags: ['drink', 'zero-proof'],
    ingredients: r.ingredients,
    steps: r.steps,
    source: 'builtin',
    drink: { zeroProof: true, ...info },
  };
}

/** Worcestershire sauce has anchovies; outside the US it's often made with malt vinegar. */
const WORCESTERSHIRE: RecipeIngredient = { ...d('worcestershire sauce', '2 dashes'), contains: ['anchovy', 'malt vinegar'] };

export const BUILTIN_DRINKS: Recipe[] = [
  drink('lime-agave-cooler', 'Lime & agave cooler', { method: 'shake', glass: 'short', garnish: 'Lime wheel' }, {
    ingredients: [d('lime juice', '1 oz'), d('agave syrup', '¾ oz'), d('orange juice', '1 oz'), d('soda water', '3 oz'), d('salt', 'for the rim', true), d('ice')],
    steps: [
      'If you like a salted rim, run a lime wedge around the rim of a short glass and dip it in salt.',
      `Shake the lime juice, agave syrup and orange juice with ice ${SHAKE} for 10 seconds.`,
      'Strain into the glass over fresh ice, top with soda water and garnish with a lime wheel.',
    ],
  }),
  drink('salty-grapefruit-fizz', 'Salty grapefruit fizz', { method: 'build', glass: 'tall', garnish: 'Grapefruit wedge' }, {
    ingredients: [d('grapefruit juice', '3 oz'), d('lime juice', '½ oz'), d('agave syrup', '½ oz'), d('soda water', '3 oz'), d('salt', 'a pinch'), d('ice')],
    steps: [
      'Salt half the rim of a tall glass, if you like, and fill it with ice.',
      'Add the grapefruit juice, lime juice, agave syrup and a pinch of salt, and stir.',
      'Top with soda water and garnish with a grapefruit wedge.',
    ],
  }),
  drink('orange-sunrise', 'Orange sunrise', { method: 'build', glass: 'tall', garnish: 'Orange slice and a cherry' }, {
    ingredients: [d('orange juice', '5 oz'), d('lime juice', '¼ oz'), d('grenadine', '½ oz'), d('ice')],
    steps: [
      'Fill a tall glass with ice and pour in the orange juice and lime juice.',
      'Slowly pour the grenadine down the inside of the glass so it sinks to the bottom. Don’t stir: let it settle into a sunrise.',
      'Garnish with an orange slice and a cherry.',
    ],
  }),
  drink('spicy-tomato-cooler', 'Spicy tomato cooler', { method: 'build', glass: 'tall', garnish: 'Celery stalk and a lime wedge' }, {
    ingredients: [
      d('tomato juice', '5 oz'),
      d('lime juice', '½ oz'),
      WORCESTERSHIRE,
      d('hot sauce', '2 dashes'),
      d('celery salt', 'a pinch'),
      d('black pepper', 'a pinch'),
      d('ice'),
    ],
    steps: [
      'Fill a tall glass with ice.',
      'Add the tomato juice, lime juice, Worcestershire sauce, hot sauce, celery salt and pepper, and stir well.',
      'Taste, add more hot sauce if you like it hotter, and garnish with a celery stalk and a lime wedge.',
    ],
  }),
  drink('shaken-brown-sugar-espresso', 'Shaken brown sugar espresso', { method: 'shake', glass: 'coupe', garnish: 'A pinch of cinnamon' }, {
    ingredients: [d('espresso', '2 oz'), d('brown sugar syrup', '½ oz'), d('ground cinnamon', 'a pinch', true), d('ice')],
    steps: [
      'Make a double shot of espresso (or ¼ cup of very strong coffee) and let it cool for a minute.',
      'For brown sugar syrup, stir equal parts brown sugar and hot water until the sugar dissolves.',
      `Shake the espresso and brown sugar syrup hard with ice ${SHAKE} for 15 seconds, until foamy.`,
      'Strain into a chilled coupe (or over fresh ice in a short glass) and dust with cinnamon.',
    ],
  }),
  drink('lime-mint-fizz', 'Lime & mint fizz', { method: 'build', glass: 'tall', garnish: 'Mint sprig and a lime wheel' }, {
    ingredients: [d('mint', '8 leaves'), d('lime juice', '1 oz'), d('simple syrup', '¾ oz'), d('soda water', '4 oz'), d('crushed ice')],
    steps: [
      'In a tall glass, gently press the mint leaves into the lime juice and simple syrup with the back of a spoon (or a muddler), just to release their oils.',
      'Fill the glass with crushed ice and top with soda water.',
      'Stir from the bottom to bring up the mint, and garnish with a mint sprig and a lime wheel.',
    ],
  }),
  drink('pineapple-coconut-slush', 'Pineapple coconut slush', { method: 'blend', glass: 'tall', garnish: 'Pineapple wedge' }, {
    ingredients: [
      d('pineapple juice', '3 oz'),
      d('cream of coconut', '2 oz'),
      d('lime juice', '½ oz'),
      d('frozen pineapple', '½ cup', true),
      d('ice', '1 cup'),
    ],
    steps: [
      'Blend the pineapple juice, cream of coconut, lime juice, frozen pineapple and ice until smooth and thick.',
      'Pour into a tall glass and garnish with a pineapple wedge.',
    ],
  }),
  drink('brazilian-lemonade', 'Brazilian lemonade', { method: 'blend', glass: 'tall', garnish: 'Lime wheel' }, {
    servings: 2,
    cuisine: 'brazilian',
    ingredients: [d('lime', '2'), d('sugar', '¼ cup'), d('water', '2 cups, cold'), d('sweetened condensed milk', '3 tbsp'), d('ice')],
    steps: [
      'Scrub the limes well, trim off the ends and cut each one into 8 wedges.',
      'Blend the limes, sugar and cold water for 5 to 10 seconds only: any longer and the peel turns it bitter.',
      'Strain into a pitcher, pressing on the pulp, then whisk in the sweetened condensed milk.',
      'Serve right away over ice.',
    ],
  }),
  drink('fresh-lemon-soda', 'Fresh lemon soda', { method: 'shake', glass: 'tall', garnish: 'Lemon wheel and a cherry' }, {
    ingredients: [d('lemon juice', '1 oz'), d('simple syrup', '¾ oz'), d('soda water', '4 oz'), d('ice')],
    steps: [
      `Shake the lemon juice and simple syrup with ice ${SHAKE} for 10 seconds.`,
      'Strain into a tall glass over fresh ice and top with soda water.',
      'Garnish with a lemon wheel and a cherry.',
    ],
  }),
  drink('mint-sweet-tea', 'Mint sweet tea', { method: 'build', glass: 'short', garnish: 'A big mint sprig' }, {
    ingredients: [d('black tea', '5 oz, brewed strong and cooled'), d('simple syrup', '½ oz'), d('mint', '8 leaves'), d('crushed ice')],
    steps: [
      'In a short glass, gently press the mint leaves into the simple syrup with the back of a spoon.',
      'Fill the glass with crushed ice and pour over the cold tea.',
      'Stir until the outside of the glass frosts, add more crushed ice and top with a big mint sprig.',
    ],
  }),
  drink('honey-lemonade', 'Honey lemonade', { method: 'shake', glass: 'short', garnish: 'Lemon twist' }, {
    ingredients: [d('lemon juice', '1 oz'), d('honey syrup', '¾ oz'), d('water', '3 oz, cold'), d('ice')],
    steps: [
      'For honey syrup, stir equal parts honey and warm water until smooth, then let it cool.',
      `Shake the lemon juice, honey syrup and water with ice ${SHAKE} for 10 seconds.`,
      'Strain into a short glass over fresh ice and garnish with a lemon twist.',
    ],
  }),
  drink('honey-ginger-lemon-fizz', 'Honey ginger lemon fizz', { method: 'shake', glass: 'short', garnish: 'Candied ginger' }, {
    ingredients: [
      d('lemon juice', '¾ oz'),
      d('honey-ginger syrup', '¾ oz'),
      d('lapsang souchong tea', '2 oz, brewed and cooled', true),
      d('soda water', '2 oz'),
      d('ice'),
    ],
    steps: [
      'For honey-ginger syrup, simmer ¼ cup honey, ¼ cup water and a thumb of sliced ginger for 5 minutes, then strain and cool.',
      `Shake the lemon juice, syrup and tea (it adds a smoky note) with ice ${SHAKE} for 10 seconds.`,
      'Strain into a short glass over fresh ice, top with soda water and garnish with candied ginger.',
    ],
  }),
  drink('cream-topped-coffee', 'Cream-topped coffee', { method: 'hot', glass: 'mug', garnish: 'A grating of nutmeg' }, {
    ingredients: [d('coffee', '5 oz, hot'), d('brown sugar', '2 tsp'), d('heavy cream', '1 oz')],
    steps: [
      'Warm a heatproof glass or mug with hot water, then pour the water out.',
      'Stir the brown sugar into the hot coffee in the glass until it dissolves.',
      'Shake or whisk the cream until it’s just thick but still pourable.',
      'Pour the cream slowly over the back of a spoon so it floats on top. Don’t stir: drink the coffee through the cream.',
    ],
  }),
  drink('hot-honey-lemon-ginger', 'Hot honey, lemon & ginger', { method: 'hot', glass: 'mug', garnish: 'Lemon wheel studded with cloves' }, {
    minutes: 8,
    ingredients: [
      d('fresh ginger', '3 slices'),
      d('water', '6 oz, just boiled'),
      d('honey', '1 tbsp'),
      d('lemon juice', '½ oz'),
      d('cinnamon stick', '1', true),
      d('whole cloves', '3', true),
    ],
    steps: [
      'Put the ginger slices (and the cinnamon stick, if using) in a mug, pour over the just-boiled water and steep for 3 to 5 minutes.',
      'Stir in the honey and lemon juice.',
      'Garnish with a lemon wheel studded with a few cloves.',
    ],
  }),
  drink('cucumber-tonic', 'Cucumber tonic', { method: 'build', glass: 'stemmed', garnish: 'Cucumber ribbon and a lime wheel' }, {
    ingredients: [d('cucumber', '3 thin ribbons'), d('lime juice', '¼ oz'), d('juniper berries', '4', true), d('tonic water', '5 oz'), d('ice')],
    steps: [
      'Shave a few long cucumber ribbons with a vegetable peeler and tuck them around the inside of a large stemmed glass.',
      'Fill the glass with ice, add the lime juice and a few lightly crushed juniper berries, if you have them.',
      'Top with tonic water and stir once, gently.',
    ],
  }),
  drink('elderflower-lemon-sparkler', 'Elderflower lemon sparkler', { method: 'build', glass: 'flute', garnish: 'Long lemon twist' }, {
    ingredients: [d('elderflower syrup', '¾ oz'), d('lemon juice', '½ oz'), d('sparkling water', '4 oz, chilled')],
    steps: [
      'Pour the elderflower syrup and lemon juice into a flute.',
      'Top slowly with the cold sparkling water and stir once.',
      'Garnish with a long lemon twist.',
    ],
  }),
  drink('raspberry-lime-rickey', 'Raspberry lime rickey', { method: 'build', glass: 'tall', garnish: 'Lime wheel and a few raspberries' }, {
    ingredients: [d('raspberries', '6'), d('lime juice', '1 oz'), d('simple syrup', '¾ oz'), d('soda water', '4 oz'), d('ice')],
    steps: [
      'In a tall glass, crush the raspberries into the simple syrup with the back of a spoon.',
      'Add the lime juice, fill the glass with ice and top with soda water.',
      'Stir gently and garnish with a lime wheel and a few raspberries.',
    ],
  }),
  drink('blackberry-sage-smash', 'Blackberry sage smash', { method: 'build', glass: 'short', garnish: 'A blackberry and a sage leaf' }, {
    ingredients: [d('blackberries', '5'), d('sage', '3 leaves'), d('lemon juice', '¾ oz'), d('simple syrup', '½ oz'), d('soda water', '3 oz'), d('crushed ice')],
    steps: [
      'In a short glass, crush the blackberries and sage into the simple syrup with the back of a spoon.',
      'Add the lemon juice, fill the glass with crushed ice and top with soda water.',
      'Stir and garnish with a blackberry and a sage leaf.',
    ],
  }),
  drink('strawberry-basil-lemonade', 'Strawberry basil lemonade', { method: 'shake', glass: 'tall', garnish: 'A basil leaf and a strawberry' }, {
    ingredients: [d('strawberries', '3'), d('basil', '4 leaves'), d('lemon juice', '1 oz'), d('simple syrup', '¾ oz'), d('water', '3 oz, cold'), d('ice')],
    steps: [
      `Crush the strawberries and basil into the simple syrup ${SHAKE}.`,
      'Add the lemon juice, cold water and ice, close it tight and shake hard for 10 seconds.',
      'Strain into a tall glass over fresh ice and garnish with a basil leaf and a strawberry.',
    ],
  }),
  drink('ginger-lime-cooler', 'Ginger lime cooler', { method: 'build', glass: 'copper-mug', garnish: 'Lime wheel and a mint sprig' }, {
    ingredients: [d('lime juice', '½ oz'), d('ginger beer', '5 oz'), d('ice')],
    steps: [
      'Fill a copper mug or a tall glass with ice.',
      'Add the lime juice and top with ginger beer.',
      'Stir once and garnish with a lime wheel and a mint sprig.',
    ],
  }),
  drink('cranberry-lime-sparkler', 'Cranberry lime sparkler', { method: 'shake', glass: 'coupe', garnish: 'Orange twist' }, {
    ingredients: [d('cranberry juice', '3 oz'), d('lime juice', '½ oz'), d('orange juice', '½ oz'), d('soda water', '1 oz'), d('ice')],
    steps: [
      `Shake the cranberry juice, lime juice and orange juice with ice ${SHAKE} for 10 seconds.`,
      'Strain into a chilled coupe and top with a splash of soda water.',
      'Garnish with an orange twist.',
    ],
  }),
  drink('orange-rosemary-tonic', 'Orange rosemary tonic', { method: 'build', glass: 'stemmed', garnish: 'Orange slice and a rosemary sprig' }, {
    ingredients: [d('orange juice', '2 oz'), d('grapefruit juice', '½ oz'), d('tonic water', '3 oz'), d('soda water', '1 oz'), d('rosemary', '1 sprig'), d('ice')],
    steps: [
      'Fill a large stemmed glass with ice and add the orange juice and grapefruit juice.',
      'Top with tonic water and soda water, and stir gently.',
      'Warm the rosemary sprig between your hands to wake up its scent, then add it with an orange slice.',
    ],
  }),
  drink('sparkling-orange', 'Sparkling orange', { method: 'build', glass: 'flute', garnish: 'Orange twist' }, {
    minutes: 2,
    ingredients: [d('orange juice', '3 oz, chilled'), d('sparkling white grape juice', '3 oz, chilled')],
    steps: [
      'Pour the orange juice into a flute.',
      'Top slowly with the sparkling grape juice (or sparkling water, for a less sweet drink) and garnish with an orange twist.',
    ],
  }),
  drink('peach-sparkler', 'Peach sparkler', { method: 'build', glass: 'flute', garnish: 'Peach slice' }, {
    minutes: 3,
    ingredients: [d('peach nectar', '2 oz, chilled'), d('lemon juice', '¼ oz'), d('sparkling white grape juice', '4 oz, chilled')],
    steps: [
      'Pour the peach nectar (or puréed ripe peach) and lemon juice into a flute.',
      'Top slowly with the sparkling grape juice, stir once and garnish with a peach slice.',
    ],
  }),
  drink('grape-citrus-punch', 'Grape & citrus punch', { method: 'build', glass: 'stemmed', garnish: 'Fruit from the pitcher' }, {
    servings: 6,
    minutes: 70,
    activeMinutes: 10,
    ingredients: [
      d('red grape juice', '3 cups'),
      d('orange juice', '1 cup'),
      d('lemon juice', '2 oz'),
      d('orange', '1, sliced'),
      d('lemon', '1, sliced'),
      d('apple', '1, diced'),
      d('cinnamon stick', '1', true),
      d('soda water', '2 cups'),
      d('ice'),
    ],
    steps: [
      'In a large pitcher, stir together the grape juice, orange juice and lemon juice. Add the sliced fruit and the cinnamon stick.',
      'Chill for at least an hour so the fruit flavors the punch.',
      'Just before serving, add the soda water. Pour over ice with some of the fruit in each glass.',
    ],
  }),
  drink('hot-spiced-cider', 'Hot spiced cider', { method: 'hot', glass: 'mug', garnish: 'Orange slice and a cinnamon stick' }, {
    servings: 6,
    minutes: 25,
    activeMinutes: 5,
    ingredients: [
      d('apple cider', '6 cups'),
      d('orange', '1, sliced'),
      d('cinnamon stick', '3'),
      d('whole cloves', '6'),
      d('star anise', '2', true),
      d('fresh ginger', '4 slices', true),
      d('maple syrup', '2 tbsp', true),
    ],
    steps: [
      'Put everything in a pot and warm it over medium-low heat until it just starts to steam.',
      'Keep it at a gentle simmer for 15 to 20 minutes, without letting it boil.',
      'Taste and sweeten with maple syrup if you like, then ladle into mugs and garnish with an orange slice and a cinnamon stick.',
    ],
  }),
  drink('shirley-temple', 'Shirley Temple', { method: 'build', glass: 'tall', garnish: 'Maraschino cherries and an orange slice' }, {
    minutes: 2,
    ingredients: [d('ginger ale', '6 oz'), d('grenadine', '½ oz'), d('maraschino cherry', '2'), d('ice')],
    steps: [
      'Fill a tall glass with ice and pour in the ginger ale (or lemon-lime soda).',
      'Slowly add the grenadine and let it sink, or stir gently if you want it all pink.',
      'Garnish with the cherries and an orange slice.',
    ],
  }),
  drink('agua-de-jamaica', 'Agua de jamaica', { method: 'build', glass: 'tall', garnish: 'Lime wheel' }, {
    servings: 6,
    minutes: 80,
    activeMinutes: 10,
    cuisine: 'mexican',
    ingredients: [
      d('dried hibiscus flowers', '1 cup'),
      d('water', '8 cups'),
      d('sugar', '½ cup'),
      d('cinnamon stick', '1', true),
      d('lime juice', '1 oz', true),
      d('ice'),
    ],
    steps: [
      'Bring 4 cups of the water to a boil, take it off the heat and add the hibiscus flowers (and the cinnamon stick, if using). Steep for 15 to 20 minutes.',
      'Strain into a pitcher, pressing on the flowers, and stir in the sugar until it dissolves.',
      'Add the other 4 cups of water, cold, and the lime juice, then chill for an hour.',
      'Taste for sweetness and serve over ice.',
    ],
  }),
  drink('watermelon-agua-fresca', 'Watermelon agua fresca', { method: 'blend', glass: 'tall', garnish: 'Mint sprig' }, {
    servings: 4,
    minutes: 10,
    cuisine: 'mexican',
    ingredients: [
      d('watermelon', '4 cups, cubed'),
      d('water', '1 cup, cold'),
      d('lime juice', '1 oz'),
      d('sugar', '1 tbsp', true),
      d('mint', 'a few sprigs', true),
      d('ice'),
    ],
    steps: [
      'Blend the watermelon and cold water until smooth.',
      'Pour through a sieve into a pitcher if you like it smooth.',
      'Stir in the lime juice, and sugar to taste. Serve over ice with a mint sprig.',
    ],
  }),
  drink('mangonada', 'Mangonada', { method: 'blend', glass: 'tall', garnish: 'Chamoy, chili-lime seasoning and a tamarind straw' }, {
    servings: 2,
    minutes: 8,
    cuisine: 'mexican',
    ingredients: [
      d('frozen mango', '2 cups'),
      d('mango nectar', '½ cup'),
      d('lime juice', '1 oz'),
      d('chamoy', '3 tbsp'),
      d('chili-lime seasoning', '1 tsp'),
      d('ice', '½ cup'),
      d('tamarind candy straw', '2', true),
    ],
    steps: [
      'Swirl some chamoy around the inside of two glasses and dip the rims in chili-lime seasoning (such as Tajín).',
      'Blend the frozen mango, mango nectar, lime juice and ice until thick and smooth.',
      'Pour into the glasses, top with more chamoy and seasoning, and add a tamarind straw if you have one.',
    ],
  }),
  drink('espresso-tonic', 'Espresso tonic', { method: 'build', glass: 'tall', garnish: 'Orange twist' }, {
    minutes: 3,
    ingredients: [d('tonic water', '4 oz'), d('espresso', '2 oz'), d('ice')],
    steps: [
      'Fill a tall glass with ice and pour in the tonic water.',
      'Slowly pour the espresso over the back of a spoon so it floats on top.',
      'Garnish with an orange twist and stir just before drinking.',
    ],
  }),
  drink('pomegranate-punch', 'Pomegranate punch', { method: 'build', glass: 'tall', garnish: 'Mint sprig' }, {
    servings: 6,
    minutes: 10,
    ingredients: [
      d('pomegranate juice', '2 cups'),
      d('orange juice', '1 cup'),
      d('lime juice', '2 oz'),
      d('ginger ale', '3 cups'),
      d('pomegranate seeds', '½ cup', true),
      d('mint', 'a few sprigs', true),
      d('ice'),
    ],
    steps: [
      'In a pitcher, stir together the pomegranate juice, orange juice and lime juice. Chill until you’re ready to serve.',
      'Just before serving, add the ginger ale and pomegranate seeds.',
      'Pour over ice and garnish each glass with a mint sprig.',
    ],
  }),
  drink('limonada-de-coco', 'Limonada de coco', { method: 'blend', glass: 'tall', garnish: 'Lime wheel' }, {
    servings: 2,
    minutes: 5,
    cuisine: 'colombian',
    ingredients: [d('coconut milk', '½ cup'), d('cream of coconut', '¼ cup'), d('lime juice', '2 oz'), d('sugar', '1 tbsp', true), d('ice', '2 cups')],
    steps: [
      'Blend the coconut milk, cream of coconut, lime juice and ice until smooth and frothy.',
      'Taste, add a little sugar if you like it sweeter, and blend again for a second.',
      'Pour into glasses and garnish with a lime wheel.',
    ],
  }),
  drink('iced-tea-lemonade', 'Iced tea lemonade', { method: 'build', glass: 'tall', garnish: 'Lemon wheel and a mint sprig' }, {
    minutes: 2,
    ingredients: [d('black tea', '4 oz, brewed and cooled'), d('lemonade', '4 oz'), d('ice')],
    steps: [
      'Fill a tall glass with ice.',
      'Pour in the cold tea, then the lemonade, and stir.',
      'Garnish with a lemon wheel and a mint sprig.',
    ],
  }),
];
