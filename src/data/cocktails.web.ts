// Cocktails with alcohol: the web app only. Metro loads this file for the web build
// and cocktails.ts (empty) for iOS and Android, so none of this ships in the phone
// app. Shown only when Drinks are set to "All drinks", which asks for the legal
// drinking age first (Taste & settings → Drinks).
//
// zeroProofVersion: the built-in zero-proof drink (src/data/drinks.ts) closest to
// each cocktail. The link between the two lives only here, on the web.
//
// Classic specs, in US ounces (the Drinks screen shows millilitres in metric).
// Shaking and stirring never need special tools: a jar with a tight lid shakes,
// any large glass stirs, the back of a spoon presses mint.

import type { DrinkInfo, Recipe, RecipeIngredient } from '../domain/types';

/** This build may show drinks with alcohol (after the age question). */
export const ALCOHOL_ALLOWED = true;

const d = (name: string, amount?: string, optional = false): RecipeIngredient => ({
  name,
  use: 'some',
  ...(amount ? { amount } : {}),
  ...(optional ? { optional } : {}),
});

const SHAKE = 'in a shaker (or a jar with a tight lid)';
const STIR = 'in a mixing glass (or any large glass)';

/** Worcestershire sauce has anchovies; outside the US it's often made with malt vinegar. */
const worcestershire = (amount: string): RecipeIngredient => ({ ...d('worcestershire sauce', amount), contains: ['anchovy', 'malt vinegar'] });

function cocktail(
  id: string,
  title: string,
  base: string,
  info: Omit<DrinkInfo, 'zeroProof' | 'zeroProofVersion'> & { zeroProof?: string },
  r: Pick<Recipe, 'ingredients' | 'steps'> & Partial<Pick<Recipe, 'minutes' | 'activeMinutes' | 'servings' | 'cuisine'>>,
): Recipe {
  const { zeroProof, ...rest } = info;
  return {
    id: `cocktail-${id}`,
    title,
    kind: 'recipe',
    minutes: r.minutes ?? 5,
    ...(r.activeMinutes ? { activeMinutes: r.activeMinutes } : {}),
    ...(r.cuisine ? { cuisine: r.cuisine } : {}),
    servings: r.servings ?? 1,
    tags: ['cocktail', base],
    ingredients: r.ingredients,
    steps: r.steps,
    source: 'builtin',
    drink: { zeroProof: false, ...rest, ...(zeroProof ? { zeroProofVersion: `zp-${zeroProof}` } : {}) },
  };
}

export const COCKTAILS: Recipe[] = [
  // ---- Tequila ----
  cocktail('margarita', 'Margarita', 'tequila', { method: 'shake', glass: 'short', garnish: 'Lime wheel', zeroProof: 'lime-agave-cooler' }, {
    ingredients: [d('tequila blanco', '2 oz'), d('orange liqueur', '1 oz'), d('lime juice', '1 oz'), d('salt', 'for the rim', true), d('ice')],
    steps: [
      'If you like a salted rim, run a lime wedge around half the rim of a short glass and dip it in salt.',
      `Shake the tequila, orange liqueur and lime juice with ice ${SHAKE} for 12 seconds.`,
      'Strain into the glass over fresh ice and garnish with a lime wheel.',
    ],
  }),
  cocktail('tommys-margarita', 'Tommy’s margarita', 'tequila', { method: 'shake', glass: 'short', garnish: 'Lime wheel', zeroProof: 'lime-agave-cooler' }, {
    ingredients: [d('tequila blanco', '2 oz'), d('lime juice', '1 oz'), d('agave syrup', '½ oz'), d('ice')],
    steps: [`Shake the tequila, lime juice and agave syrup with ice ${SHAKE} for 12 seconds.`, 'Strain into a short glass over fresh ice and garnish with a lime wheel.'],
  }),
  cocktail('spicy-margarita', 'Spicy margarita', 'tequila', { method: 'shake', glass: 'short', garnish: 'Jalapeño slice', zeroProof: 'lime-agave-cooler' }, {
    ingredients: [
      d('tequila blanco', '2 oz'),
      d('lime juice', '1 oz'),
      d('orange liqueur', '½ oz'),
      d('agave syrup', '½ oz'),
      d('jalapeño', '3 slices'),
      d('chili-lime seasoning', 'for the rim', true),
      d('ice'),
    ],
    steps: [
      'Rim a short glass with chili-lime seasoning, if you like.',
      `Press the jalapeño slices into the agave syrup ${SHAKE} with the back of a spoon. For less heat, take out the seeds first.`,
      'Add the tequila, orange liqueur, lime juice and ice, and shake for 12 seconds.',
      'Strain into the glass over fresh ice and garnish with a jalapeño slice.',
    ],
  }),
  cocktail('ranch-water', 'Ranch water', 'tequila', { method: 'build', glass: 'tall', garnish: 'Lime wedge', zeroProof: 'lime-agave-cooler' }, {
    minutes: 2,
    ingredients: [d('tequila blanco', '2 oz'), d('lime juice', '¾ oz'), d('sparkling mineral water', '4 oz'), d('ice')],
    steps: ['Fill a tall glass with ice and add the tequila and lime juice.', 'Top with very fizzy sparkling mineral water, stir once and garnish with a lime wedge.'],
  }),
  cocktail('paloma', 'Paloma', 'tequila', { method: 'build', glass: 'tall', garnish: 'Grapefruit wedge', zeroProof: 'salty-grapefruit-fizz' }, {
    minutes: 3,
    cuisine: 'mexican',
    ingredients: [d('tequila blanco', '2 oz'), d('lime juice', '½ oz'), d('grapefruit soda', '4 oz'), d('salt', 'a pinch'), d('ice')],
    steps: [
      'Salt half the rim of a tall glass, if you like, and fill it with ice.',
      'Add the tequila, lime juice and a pinch of salt, top with grapefruit soda and stir gently.',
      'Garnish with a grapefruit wedge.',
    ],
  }),
  cocktail('cantarito', 'Cantarito', 'tequila', { method: 'build', glass: 'tall', garnish: 'Lime and grapefruit wedges', zeroProof: 'salty-grapefruit-fizz' }, {
    cuisine: 'mexican',
    ingredients: [
      d('tequila blanco', '2 oz'),
      d('orange juice', '1 oz'),
      d('grapefruit juice', '1 oz'),
      d('lime juice', '½ oz'),
      d('grapefruit soda', '3 oz'),
      d('salt', 'a pinch'),
      d('ice'),
    ],
    steps: [
      'Salt the rim of a clay cup or a tall glass and fill it with ice.',
      'Add the tequila, the three juices and a pinch of salt, and stir.',
      'Top with grapefruit soda and garnish with lime and grapefruit wedges.',
    ],
  }),
  cocktail('tequila-sunrise', 'Tequila sunrise', 'tequila', { method: 'build', glass: 'tall', garnish: 'Orange slice and a cherry', zeroProof: 'orange-sunrise' }, {
    minutes: 3,
    ingredients: [d('tequila blanco', '1½ oz'), d('orange juice', '4 oz'), d('grenadine', '½ oz'), d('ice')],
    steps: [
      'Fill a tall glass with ice and add the tequila and orange juice. Stir.',
      'Slowly pour the grenadine down the inside of the glass so it sinks. Don’t stir.',
      'Garnish with an orange slice and a cherry.',
    ],
  }),

  // ---- Beer and vodka, savory ----
  cocktail('michelada', 'Michelada', 'beer', { method: 'build', glass: 'tall', garnish: 'Chili-lime rim and a lime wedge', zeroProof: 'spicy-tomato-cooler' }, {
    minutes: 3,
    cuisine: 'mexican',
    ingredients: [
      d('mexican lager', '1 bottle (12 fl oz), cold'),
      d('lime juice', '1 oz'),
      d('hot sauce', '3 dashes'),
      worcestershire('2 dashes'),
      d('soy sauce', '1 dash'),
      d('tomato juice', '2 oz', true),
      d('chili-lime seasoning', 'for the rim'),
      d('ice', undefined, true),
    ],
    steps: [
      'Run a lime wedge around the rim of a tall glass and dip it in chili-lime seasoning.',
      'Add the lime juice, hot sauce, Worcestershire, soy sauce and tomato juice (if using), and stir.',
      'Add ice if you like, then slowly top with the cold beer.',
    ],
  }),
  cocktail('bloody-mary', 'Bloody Mary', 'vodka', { method: 'build', glass: 'tall', garnish: 'Celery stalk and a lemon wedge', zeroProof: 'spicy-tomato-cooler' }, {
    ingredients: [
      d('vodka', '1½ oz'),
      d('tomato juice', '4 oz'),
      d('lemon juice', '½ oz'),
      worcestershire('2 dashes'),
      d('hot sauce', '2 dashes'),
      d('prepared horseradish', '½ tsp'),
      d('celery salt', 'a pinch'),
      d('black pepper', 'a pinch'),
      d('ice'),
    ],
    steps: [
      'Fill a tall glass with ice.',
      'Add everything else and stir well, or pour it back and forth between two glasses a few times to mix it.',
      'Garnish with a celery stalk and a lemon wedge.',
    ],
  }),

  // ---- Coffee ----
  cocktail('carajillo', 'Carajillo', 'liqueur', { method: 'shake', glass: 'short', garnish: 'Coffee beans', zeroProof: 'shaken-brown-sugar-espresso' }, {
    ingredients: [d('licor 43', '1½ oz'), d('espresso', '2 oz, fresh'), d('ice')],
    steps: [
      `Shake the Licor 43 and fresh espresso hard with ice ${SHAKE} for 12 seconds, until foamy.`,
      'Strain into a short glass over fresh ice and garnish with a few coffee beans.',
    ],
  }),
  cocktail('espresso-martini', 'Espresso martini', 'vodka', { method: 'shake', glass: 'coupe', garnish: 'Three coffee beans', zeroProof: 'shaken-brown-sugar-espresso' }, {
    ingredients: [d('vodka', '1½ oz'), d('coffee liqueur', '¾ oz'), d('espresso', '1 oz, fresh'), d('simple syrup', '¼ oz'), d('ice')],
    steps: [
      `Shake everything hard with ice ${SHAKE} for 15 seconds: the foam comes from the fresh espresso.`,
      'Strain into a chilled coupe and float three coffee beans on top.',
    ],
  }),
  cocktail('irish-coffee', 'Irish coffee', 'whiskey', { method: 'hot', glass: 'mug', garnish: 'Lightly whipped cream', zeroProof: 'cream-topped-coffee' }, {
    ingredients: [d('irish whiskey', '1½ oz'), d('coffee', '4 oz, hot'), d('brown sugar', '2 tsp'), d('heavy cream', '1 oz')],
    steps: [
      'Warm a heatproof glass or mug with hot water, then pour the water out.',
      'Stir the brown sugar into the hot coffee until it dissolves, then add the whiskey.',
      'Shake or whisk the cream until just thick but still pourable, and pour it slowly over the back of a spoon so it floats. Don’t stir.',
    ],
  }),

  // ---- Rum and cachaça ----
  cocktail('daiquiri', 'Daiquiri', 'rum', { method: 'shake', glass: 'coupe', garnish: 'Lime wheel', zeroProof: 'lime-agave-cooler' }, {
    ingredients: [d('white rum', '2 oz'), d('lime juice', '1 oz'), d('simple syrup', '¾ oz'), d('ice')],
    steps: [`Shake the rum, lime juice and simple syrup hard with ice ${SHAKE} for 12 seconds.`, 'Strain into a chilled coupe and garnish with a lime wheel.'],
  }),
  cocktail('mojito', 'Mojito', 'rum', { method: 'build', glass: 'tall', garnish: 'Mint sprig and a lime wheel', zeroProof: 'lime-mint-fizz' }, {
    ingredients: [d('mint', '8 leaves'), d('lime juice', '¾ oz'), d('simple syrup', '½ oz'), d('white rum', '2 oz'), d('soda water', '2 oz'), d('crushed ice')],
    steps: [
      'In a tall glass, gently press the mint into the lime juice and simple syrup with a muddler or the back of a spoon.',
      'Add the rum, fill the glass with crushed ice and stir from the bottom.',
      'Top with soda water and garnish with a mint sprig and a lime wheel.',
    ],
  }),
  cocktail('pina-colada', 'Piña colada', 'rum', { method: 'blend', glass: 'tall', garnish: 'Pineapple wedge and a cherry', zeroProof: 'pineapple-coconut-slush' }, {
    ingredients: [d('white rum', '2 oz'), d('cream of coconut', '1½ oz'), d('pineapple juice', '3 oz'), d('lime juice', '½ oz'), d('ice', '1 cup')],
    steps: ['Blend everything until smooth and thick.', 'Pour into a tall glass and garnish with a pineapple wedge and a cherry.'],
  }),
  cocktail('caipirinha', 'Caipirinha', 'cachaça', { method: 'build', glass: 'short', garnish: 'Lime wedge', zeroProof: 'brazilian-lemonade' }, {
    cuisine: 'brazilian',
    ingredients: [d('lime', '½, cut into wedges'), d('sugar', '2 tsp'), d('cachaça', '2 oz'), d('crushed ice')],
    steps: [
      'In a short glass, press the lime wedges and sugar with a muddler or the back of a spoon until the sugar dissolves into the juice.',
      'Fill the glass with crushed ice, add the cachaça and stir well.',
    ],
  }),
  cocktail('mai-tai', 'Mai tai', 'rum', { method: 'shake', glass: 'short', garnish: 'Mint sprig and a lime shell' }, {
    ingredients: [
      d('aged rum', '2 oz'),
      d('lime juice', '1 oz'),
      d('orange curaçao', '½ oz'),
      d('orgeat', '½ oz'),
      d('simple syrup', '¼ oz'),
      d('crushed ice'),
    ],
    steps: [
      `Shake everything with a scoop of crushed ice ${SHAKE} for 10 seconds.`,
      'Pour it all, ice included, into a short glass and garnish with a mint sprig and a squeezed lime half.',
    ],
  }),
  cocktail('cuba-libre', 'Cuba libre', 'rum', { method: 'build', glass: 'tall', garnish: 'Lime wedge' }, {
    minutes: 2,
    ingredients: [d('white rum', '2 oz'), d('lime juice', '½ oz'), d('cola', '4 oz'), d('ice')],
    steps: ['Fill a tall glass with ice and add the rum and lime juice.', 'Top with cola, stir once and garnish with a lime wedge.'],
  }),

  // ---- Whiskey ----
  cocktail('whiskey-sour', 'Whiskey sour', 'whiskey', { method: 'shake', glass: 'short', garnish: 'Lemon wheel and a cherry', zeroProof: 'fresh-lemon-soda' }, {
    ingredients: [d('bourbon', '2 oz'), d('lemon juice', '¾ oz'), d('simple syrup', '¾ oz'), d('egg white', '1', true), d('angostura bitters', '2 dashes', true), d('ice')],
    steps: [
      `If you're using egg white, shake everything without ice ${SHAKE} for 10 seconds first: that makes the foam.`,
      'Add ice and shake for 12 seconds more.',
      'Strain into a short glass over fresh ice. Garnish with a lemon wheel and a cherry, or a few drops of bitters on the foam.',
    ],
  }),
  cocktail('mint-julep', 'Mint julep', 'whiskey', { method: 'build', glass: 'short', garnish: 'A big mint sprig', zeroProof: 'mint-sweet-tea' }, {
    ingredients: [d('mint', '8 leaves'), d('simple syrup', '½ oz'), d('bourbon', '2½ oz'), d('crushed ice')],
    steps: [
      'In a short glass or julep cup, gently press the mint into the simple syrup with the back of a spoon.',
      'Add the bourbon, pack the glass with crushed ice and stir until the outside frosts.',
      'Top with more crushed ice and a big mint sprig.',
    ],
  }),
  cocktail('gold-rush', 'Gold rush', 'whiskey', { method: 'shake', glass: 'short', garnish: 'Lemon twist', zeroProof: 'honey-lemonade' }, {
    ingredients: [d('bourbon', '2 oz'), d('lemon juice', '¾ oz'), d('honey syrup', '¾ oz'), d('ice')],
    steps: [
      'For honey syrup, stir equal parts honey and warm water until smooth, then let it cool.',
      `Shake the bourbon, lemon juice and honey syrup with ice ${SHAKE} for 12 seconds.`,
      'Strain into a short glass over fresh ice and garnish with a lemon twist.',
    ],
  }),
  cocktail('penicillin', 'Penicillin', 'whiskey', { method: 'shake', glass: 'short', garnish: 'Candied ginger', zeroProof: 'honey-ginger-lemon-fizz' }, {
    ingredients: [d('blended scotch', '2 oz'), d('lemon juice', '¾ oz'), d('honey-ginger syrup', '¾ oz'), d('islay scotch', '¼ oz'), d('ice')],
    steps: [
      'For honey-ginger syrup, simmer ¼ cup honey, ¼ cup water and a thumb of sliced ginger for 5 minutes, then strain and cool.',
      `Shake the blended scotch, lemon juice and syrup with ice ${SHAKE} for 12 seconds.`,
      'Strain into a short glass over fresh ice, float the smoky Islay scotch on top and garnish with candied ginger.',
    ],
  }),
  cocktail('hot-toddy', 'Hot toddy', 'whiskey', { method: 'hot', glass: 'mug', garnish: 'Lemon wheel studded with cloves', zeroProof: 'hot-honey-lemon-ginger' }, {
    ingredients: [
      d('bourbon', '1½ oz'),
      d('water', '4 oz, just boiled'),
      d('honey', '1 tbsp'),
      d('lemon juice', '½ oz'),
      d('cinnamon stick', '1', true),
      d('whole cloves', '3', true),
    ],
    steps: [
      'Stir the honey into the hot water in a mug until it dissolves.',
      'Add the bourbon and lemon juice (and the cinnamon stick, if using).',
      'Garnish with a lemon wheel studded with a few cloves.',
    ],
  }),
  cocktail('old-fashioned', 'Old fashioned', 'whiskey', { method: 'stir', glass: 'short', garnish: 'Orange peel' }, {
    ingredients: [d('bourbon', '2 oz'), d('simple syrup', '¼ oz'), d('angostura bitters', '2 dashes'), d('ice')],
    steps: [
      `Stir the bourbon (or rye), simple syrup and bitters with ice ${STIR} for 20 seconds.`,
      'Strain into a short glass over one large ice cube.',
      'Squeeze an orange peel over the top to release its oils, then drop it in.',
    ],
  }),
  cocktail('manhattan', 'Manhattan', 'whiskey', { method: 'stir', glass: 'coupe', garnish: 'Cherry' }, {
    ingredients: [d('rye whiskey', '2 oz'), d('sweet vermouth', '1 oz'), d('angostura bitters', '2 dashes'), d('ice')],
    steps: [`Stir the rye, vermouth and bitters with ice ${STIR} for 20 seconds.`, 'Strain into a chilled coupe and garnish with a cherry.'],
  }),
  cocktail('boulevardier', 'Boulevardier', 'whiskey', { method: 'stir', glass: 'short', garnish: 'Orange peel' }, {
    ingredients: [d('bourbon', '1½ oz'), d('campari', '1 oz'), d('sweet vermouth', '1 oz'), d('ice')],
    steps: [`Stir the bourbon, Campari and vermouth with ice ${STIR} for 20 seconds.`, 'Strain into a short glass over fresh ice and garnish with an orange peel.'],
  }),
  cocktail('sazerac', 'Sazerac', 'whiskey', { method: 'stir', glass: 'short', garnish: 'Lemon peel' }, {
    ingredients: [
      d('absinthe', 'a rinse'),
      d('rye whiskey', '2 oz'),
      d('simple syrup', '¼ oz'),
      d("peychaud's bitters", '3 dashes'),
      d('angostura bitters', '1 dash'),
      d('ice'),
    ],
    steps: [
      'Chill a short glass. Swirl a little absinthe around the inside to coat it, then pour out the rest.',
      `Stir the rye, simple syrup and both bitters with ice ${STIR} for 20 seconds.`,
      'Strain into the coated glass, with no ice, and squeeze a lemon peel over the top.',
    ],
  }),

  // ---- Gin ----
  cocktail('southside', 'Southside', 'gin', { method: 'shake', glass: 'coupe', garnish: 'Mint leaf', zeroProof: 'lime-mint-fizz' }, {
    ingredients: [d('gin', '2 oz'), d('lime juice', '¾ oz'), d('simple syrup', '¾ oz'), d('mint', '6 leaves'), d('ice')],
    steps: [
      `Shake the gin, lime juice, simple syrup and mint with ice ${SHAKE} for 12 seconds.`,
      'Strain through a small sieve into a chilled coupe, to catch the bits of mint, and float a mint leaf on top.',
    ],
  }),
  cocktail('tom-collins', 'Tom Collins', 'gin', { method: 'shake', glass: 'tall', garnish: 'Lemon wheel and a cherry', zeroProof: 'fresh-lemon-soda' }, {
    ingredients: [d('gin', '2 oz'), d('lemon juice', '1 oz'), d('simple syrup', '¾ oz'), d('soda water', '3 oz'), d('ice')],
    steps: [
      `Shake the gin, lemon juice and simple syrup with ice ${SHAKE} for 10 seconds.`,
      'Strain into a tall glass over fresh ice, top with soda water and garnish with a lemon wheel and a cherry.',
    ],
  }),
  cocktail('bees-knees', 'Bee’s knees', 'gin', { method: 'shake', glass: 'coupe', garnish: 'Lemon twist', zeroProof: 'honey-lemonade' }, {
    ingredients: [d('gin', '2 oz'), d('lemon juice', '¾ oz'), d('honey syrup', '¾ oz'), d('ice')],
    steps: [
      'For honey syrup, stir equal parts honey and warm water until smooth, then let it cool.',
      `Shake the gin, lemon juice and honey syrup with ice ${SHAKE} for 12 seconds.`,
      'Strain into a chilled coupe and garnish with a lemon twist.',
    ],
  }),
  cocktail('gin-and-tonic', 'Gin & tonic', 'gin', { method: 'build', glass: 'tall', garnish: 'Lime wedge', zeroProof: 'cucumber-tonic' }, {
    minutes: 2,
    ingredients: [d('gin', '2 oz'), d('tonic water', '4 oz'), d('ice')],
    steps: ['Fill a tall glass with ice and add the gin.', 'Top with cold tonic water, stir once, gently, and garnish with a lime wedge.'],
  }),
  cocktail('french-75', 'French 75', 'gin', { method: 'shake', glass: 'flute', garnish: 'Lemon twist', zeroProof: 'elderflower-lemon-sparkler' }, {
    ingredients: [d('gin', '1 oz'), d('lemon juice', '½ oz'), d('simple syrup', '½ oz'), d('sparkling wine', '3 oz, chilled'), d('ice')],
    steps: [
      `Shake the gin, lemon juice and simple syrup with ice ${SHAKE} for 10 seconds.`,
      'Strain into a flute and top slowly with the cold sparkling wine. Garnish with a lemon twist.',
    ],
  }),
  cocktail('clover-club', 'Clover Club', 'gin', { method: 'shake', glass: 'coupe', garnish: 'Raspberries', zeroProof: 'raspberry-lime-rickey' }, {
    ingredients: [d('gin', '1½ oz'), d('lemon juice', '½ oz'), d('raspberry syrup', '½ oz'), d('egg white', '1'), d('ice')],
    steps: [
      'For raspberry syrup, simmer equal parts raspberries, sugar and water for 5 minutes, then strain and cool.',
      `Shake everything without ice ${SHAKE} for 10 seconds, then add ice and shake for 12 seconds more.`,
      'Strain into a chilled coupe and garnish with raspberries.',
    ],
  }),
  cocktail('bramble', 'Bramble', 'gin', { method: 'shake', glass: 'short', garnish: 'A blackberry and a lemon slice', zeroProof: 'blackberry-sage-smash' }, {
    ingredients: [d('gin', '2 oz'), d('lemon juice', '1 oz'), d('simple syrup', '½ oz'), d('crème de mûre', '½ oz'), d('crushed ice')],
    steps: [
      `Shake the gin, lemon juice and simple syrup with ice ${SHAKE} for 10 seconds.`,
      'Strain into a short glass packed with crushed ice.',
      'Drizzle the crème de mûre over the top so it bleeds down through the ice, and garnish with a blackberry and a lemon slice.',
    ],
  }),
  cocktail('gin-basil-smash', 'Gin basil smash', 'gin', { method: 'shake', glass: 'short', garnish: 'Basil sprig', zeroProof: 'strawberry-basil-lemonade' }, {
    ingredients: [d('basil', '10 leaves'), d('gin', '2 oz'), d('lemon juice', '¾ oz'), d('simple syrup', '¾ oz'), d('ice')],
    steps: [
      `Press the basil into the lemon juice and simple syrup ${SHAKE} with the back of a spoon.`,
      'Add the gin and ice, and shake hard for 12 seconds.',
      'Strain through a small sieve into a short glass over fresh ice and garnish with a basil sprig.',
    ],
  }),
  cocktail('martini', 'Martini', 'gin', { method: 'stir', glass: 'stemmed', garnish: 'Lemon twist or an olive' }, {
    ingredients: [d('gin', '2½ oz'), d('dry vermouth', '½ oz'), d('orange bitters', '1 dash', true), d('ice')],
    steps: [`Stir the gin, vermouth and bitters with ice ${STIR} for 30 seconds, until very cold.`, 'Strain into a chilled stemmed glass and garnish with a lemon twist or an olive.'],
  }),
  cocktail('negroni', 'Negroni', 'gin', { method: 'stir', glass: 'short', garnish: 'Orange peel' }, {
    ingredients: [d('gin', '1 oz'), d('campari', '1 oz'), d('sweet vermouth', '1 oz'), d('ice')],
    steps: [`Stir the gin, Campari and vermouth with ice ${STIR} for 20 seconds.`, 'Strain into a short glass over fresh ice and garnish with an orange peel.'],
  }),
  cocktail('gimlet', 'Gimlet', 'gin', { method: 'shake', glass: 'coupe', garnish: 'Lime wheel' }, {
    ingredients: [d('gin', '2 oz'), d('lime juice', '¾ oz'), d('simple syrup', '¾ oz'), d('ice')],
    steps: [`Shake the gin, lime juice and simple syrup with ice ${SHAKE} for 12 seconds.`, 'Strain into a chilled coupe and garnish with a lime wheel.'],
  }),

  // ---- Vodka ----
  cocktail('moscow-mule', 'Moscow mule', 'vodka', { method: 'build', glass: 'copper-mug', garnish: 'Lime wheel', zeroProof: 'ginger-lime-cooler' }, {
    minutes: 2,
    ingredients: [d('vodka', '2 oz'), d('lime juice', '½ oz'), d('ginger beer', '4 oz'), d('ice')],
    steps: ['Fill a copper mug or a tall glass with ice and add the vodka and lime juice.', 'Top with ginger beer, stir once and garnish with a lime wheel.'],
  }),
  cocktail('cosmopolitan', 'Cosmopolitan', 'vodka', { method: 'shake', glass: 'coupe', garnish: 'Orange twist', zeroProof: 'cranberry-lime-sparkler' }, {
    ingredients: [d('citrus vodka', '1½ oz'), d('orange liqueur', '½ oz'), d('lime juice', '½ oz'), d('cranberry juice', '1 oz'), d('ice')],
    steps: [`Shake everything with ice ${SHAKE} for 12 seconds.`, 'Strain into a chilled coupe and garnish with an orange twist.'],
  }),
  cocktail('white-russian', 'White Russian', 'vodka', { method: 'build', glass: 'short' }, {
    minutes: 2,
    ingredients: [d('vodka', '2 oz'), d('coffee liqueur', '1 oz'), d('heavy cream', '1 oz'), d('ice')],
    steps: ['Fill a short glass with ice and add the vodka and coffee liqueur.', 'Float the cream on top and stir it in as you drink.'],
  }),
  cocktail('lemon-drop', 'Lemon drop', 'vodka', { method: 'shake', glass: 'coupe', garnish: 'Sugared rim and a lemon twist' }, {
    ingredients: [d('citrus vodka', '2 oz'), d('orange liqueur', '½ oz'), d('lemon juice', '1 oz'), d('simple syrup', '½ oz'), d('sugar', 'for the rim', true), d('ice')],
    steps: [
      'If you like a sugared rim, wet the rim of a coupe with lemon and dip it in sugar.',
      `Shake the vodka, orange liqueur, lemon juice and simple syrup with ice ${SHAKE} for 12 seconds.`,
      'Strain into the coupe and garnish with a lemon twist.',
    ],
  }),

  // ---- Brandy, pisco and liqueurs ----
  cocktail('sidecar', 'Sidecar', 'brandy', { method: 'shake', glass: 'coupe', garnish: 'Orange twist' }, {
    ingredients: [d('cognac', '2 oz'), d('orange liqueur', '¾ oz'), d('lemon juice', '¾ oz'), d('sugar', 'for the rim', true), d('ice')],
    steps: [
      'If you like a sugared rim, wet half the rim of a coupe with lemon and dip it in sugar.',
      `Shake the cognac, orange liqueur and lemon juice with ice ${SHAKE} for 12 seconds.`,
      'Strain into the coupe and garnish with an orange twist.',
    ],
  }),
  cocktail('pisco-sour', 'Pisco sour', 'pisco', { method: 'shake', glass: 'coupe', garnish: 'Three drops of bitters' }, {
    cuisine: 'peruvian',
    ingredients: [d('pisco', '2 oz'), d('lime juice', '1 oz'), d('simple syrup', '¾ oz'), d('egg white', '1'), d('angostura bitters', '3 drops'), d('ice')],
    steps: [
      `Shake the pisco, lime juice, simple syrup and egg white without ice ${SHAKE} for 10 seconds.`,
      'Add ice and shake for 12 seconds more.',
      'Strain into a chilled coupe and dot three drops of bitters on the foam.',
    ],
  }),
  cocktail('amaretto-sour', 'Amaretto sour', 'liqueur', { method: 'shake', glass: 'short', garnish: 'Lemon twist and a cherry' }, {
    ingredients: [
      d('amaretto', '1½ oz'),
      d('bourbon', '¾ oz'),
      d('lemon juice', '1 oz'),
      d('simple syrup', '1 tsp'),
      d('egg white', '½ oz', true),
      d('ice'),
    ],
    steps: [
      `Shake everything without ice ${SHAKE} for 10 seconds, then add ice and shake for 12 seconds more.`,
      'Strain into a short glass over fresh ice and garnish with a lemon twist and a cherry.',
    ],
  }),

  // ---- Wine and aperitifs ----
  cocktail('aperol-spritz', 'Aperol spritz', 'aperitif', { method: 'build', glass: 'stemmed', garnish: 'Orange slice', zeroProof: 'orange-rosemary-tonic' }, {
    minutes: 2,
    ingredients: [d('prosecco', '3 oz'), d('aperol', '2 oz'), d('soda water', '1 oz'), d('ice')],
    steps: ['Fill a large stemmed glass with ice and add the prosecco, then the Aperol.', 'Top with a splash of soda water, stir gently and garnish with an orange slice.'],
  }),
  cocktail('americano', 'Americano', 'aperitif', { method: 'build', glass: 'tall', garnish: 'Orange slice', zeroProof: 'orange-rosemary-tonic' }, {
    minutes: 2,
    ingredients: [d('campari', '1½ oz'), d('sweet vermouth', '1½ oz'), d('soda water', '3 oz'), d('ice')],
    steps: ['Fill a tall glass with ice and add the Campari and vermouth.', 'Top with soda water, stir gently and garnish with an orange slice.'],
  }),
  cocktail('hugo-spritz', 'Hugo spritz', 'wine', { method: 'build', glass: 'stemmed', garnish: 'Mint sprig and a lime wheel', zeroProof: 'elderflower-lemon-sparkler' }, {
    minutes: 3,
    ingredients: [d('mint', '6 leaves'), d('elderflower liqueur', '¾ oz'), d('prosecco', '4 oz'), d('soda water', '1 oz'), d('lime juice', '¼ oz'), d('ice')],
    steps: [
      'Clap the mint leaves between your hands and drop them into a large stemmed glass with the elderflower liqueur and lime juice.',
      'Fill with ice, add the prosecco and soda water, and stir gently.',
      'Garnish with a mint sprig and a lime wheel.',
    ],
  }),
  cocktail('mimosa', 'Mimosa', 'wine', { method: 'build', glass: 'flute', garnish: 'Orange twist', zeroProof: 'sparkling-orange' }, {
    minutes: 2,
    ingredients: [d('orange juice', '3 oz, chilled'), d('sparkling wine', '3 oz, chilled')],
    steps: ['Pour the orange juice into a flute.', 'Top slowly with the sparkling wine and garnish with an orange twist.'],
  }),
  cocktail('bellini', 'Bellini', 'wine', { method: 'build', glass: 'flute', garnish: 'Peach slice', zeroProof: 'peach-sparkler' }, {
    minutes: 3,
    ingredients: [d('white peach purée', '2 oz, chilled'), d('prosecco', '4 oz, chilled')],
    steps: ['Pour the peach purée into a flute.', 'Top slowly with the prosecco, stirring gently as you pour, and garnish with a peach slice.'],
  }),
  cocktail('kir-royale', 'Kir royale', 'wine', { method: 'build', glass: 'flute', garnish: 'A blackberry' }, {
    minutes: 2,
    ingredients: [d('crème de cassis', '½ oz'), d('champagne', '4 oz, chilled')],
    steps: ['Pour the crème de cassis into a flute.', 'Top slowly with the Champagne and garnish with a blackberry.'],
  }),
  cocktail('sangria', 'Sangria', 'wine', { method: 'build', glass: 'stemmed', garnish: 'Fruit from the pitcher', zeroProof: 'grape-citrus-punch' }, {
    servings: 6,
    minutes: 130,
    activeMinutes: 10,
    cuisine: 'spanish',
    ingredients: [
      d('dry red wine', '1 bottle'),
      d('brandy', '½ cup'),
      d('orange liqueur', '¼ cup'),
      d('orange juice', '1 cup'),
      d('simple syrup', '¼ cup'),
      d('orange', '1, sliced'),
      d('lemon', '1, sliced'),
      d('apple', '1, diced'),
      d('soda water', '1 cup'),
      d('ice'),
    ],
    steps: [
      'In a large pitcher, stir together the wine, brandy, orange liqueur, orange juice and simple syrup. Add the fruit.',
      'Chill for at least 2 hours so the fruit flavors the sangria.',
      'Just before serving, add the soda water. Pour over ice with some of the fruit in each glass.',
    ],
  }),
  cocktail('mulled-wine', 'Mulled wine', 'wine', { method: 'hot', glass: 'mug', garnish: 'Orange slice and a cinnamon stick', zeroProof: 'hot-spiced-cider' }, {
    servings: 6,
    minutes: 25,
    activeMinutes: 5,
    ingredients: [
      d('dry red wine', '1 bottle'),
      d('orange', '1, sliced'),
      d('honey', '¼ cup'),
      d('cinnamon stick', '3'),
      d('whole cloves', '6'),
      d('star anise', '2'),
      d('brandy', '¼ cup', true),
    ],
    steps: [
      'Put everything except the brandy in a pot over medium-low heat.',
      'Warm it gently for 15 to 20 minutes, until steaming. Don’t let it boil: that turns it bitter.',
      'Stir in the brandy, if using, then ladle into mugs and garnish with an orange slice and a cinnamon stick.',
    ],
  }),
];
