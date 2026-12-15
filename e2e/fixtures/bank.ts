// Recipes the fake Supabase serves from recipe_bank. They're chosen to test what
// the bank is for (suggestions, ready-made versions, retired rows, bad rows) and the
// allergy filter with other names for allergens and their sound-alikes.

export interface BankFixture {
  status?: 'published' | 'retired';
  recipe: {
    id: string;
    title: string;
    minutes: number;
    kind?: 'assembly' | 'recipe';
    cuisine?: string;
    tags?: string[];
    ingredients: { name: string; use: 'all' | 'half' | 'some'; optional?: boolean; amount?: string }[];
    steps: string[];
    servings?: number;
    nutrition?: { kcal: number; protein: number; carbs: number; fat: number };
    mainProtein?: string;
    variantOf?: string;
    variant?: 'quick' | 'high-protein';
    why?: string;
  };
}

const i = (name: string, amount?: string, use: 'all' | 'half' | 'some' = 'some', optional = false) => ({
  name,
  use,
  optional,
  ...(amount ? { amount } : {}),
});

export const BANK_SEED: BankFixture[] = [
  {
    recipe: {
      id: 'bank-prawn-orzo',
      title: 'Lemon prawn orzo',
      minutes: 25,
      cuisine: 'mediterranean',
      tags: ['dinner', 'seafood'],
      ingredients: [i('prawns', '1 lb'), i('orzo', '1 cup'), i('lemon', '1'), i('garlic', '2 cloves'), i('spinach', '2 cups')],
      steps: ['Cook the orzo.', 'Sear the prawns with garlic.', 'Toss with spinach and lemon.'],
      servings: 4,
      nutrition: { kcal: 420, protein: 31, carbs: 52, fat: 9 },
      mainProtein: 'shrimp',
    },
  },
  {
    recipe: {
      id: 'bank-prawn-orzo-hp',
      title: 'Lemon prawn orzo (high protein)',
      minutes: 25,
      cuisine: 'mediterranean',
      tags: ['dinner', 'seafood', 'high protein'],
      ingredients: [i('prawns', '1 1/2 lb'), i('orzo', '3/4 cup'), i('lemon', '1'), i('garlic', '2 cloves'), i('white beans', '1 can')],
      steps: ['Cook the orzo.', 'Sear the prawns with garlic.', 'Fold in the beans and lemon.'],
      servings: 4,
      nutrition: { kcal: 470, protein: 46, carbs: 50, fat: 8 },
      mainProtein: 'shrimp',
      variantOf: 'bank-prawn-orzo',
      variant: 'high-protein',
    },
  },
  {
    recipe: {
      id: 'bank-butternut-coconut-curry',
      title: 'Butternut squash coconut curry',
      minutes: 35,
      cuisine: 'thai',
      tags: ['dinner', 'vegan'],
      ingredients: [i('butternut squash', '1 small'), i('coconut milk', '1 can'), i('curry paste', '2 tbsp'), i('rice', '1 cup'), i('lime', '1')],
      steps: ['Simmer the squash in coconut milk and curry paste.', 'Serve over rice with lime.'],
      servings: 4,
      nutrition: { kcal: 510, protein: 8, carbs: 70, fat: 22 },
    },
  },
  {
    recipe: {
      id: 'bank-roast-eggplant',
      title: 'Roasted eggplant with garlic',
      minutes: 40,
      cuisine: 'mediterranean',
      tags: ['side', 'vegan'],
      ingredients: [i('eggplant', '2'), i('garlic', '4 cloves'), i('parsley', 'a handful')],
      steps: ['Roast the eggplant.', 'Top with garlic and parsley.'],
      servings: 2,
      nutrition: { kcal: 180, protein: 4, carbs: 20, fat: 10 },
    },
  },
  {
    recipe: {
      id: 'bank-buckwheat-bowl',
      title: 'Buckwheat tomato bowl',
      minutes: 20,
      tags: ['lunch', 'vegan'],
      ingredients: [i('buckwheat', '1 cup'), i('tomato', '2'), i('cucumber', '1'), i('lemon', '1')],
      steps: ['Cook the buckwheat.', 'Toss with chopped tomato, cucumber and lemon.'],
      servings: 2,
      nutrition: { kcal: 330, protein: 11, carbs: 64, fat: 4 },
    },
  },
  {
    recipe: {
      id: 'bank-ghee-rice',
      title: 'Cumin ghee rice',
      minutes: 20,
      cuisine: 'indian',
      tags: ['side'],
      ingredients: [i('rice', '1 cup'), i('ghee', '2 tbsp'), i('cumin seed', '1 tsp')],
      steps: ['Toast cumin in ghee.', 'Add rice and water and cook.'],
      servings: 3,
      nutrition: { kcal: 290, protein: 4, carbs: 50, fat: 8 },
    },
  },
  {
    recipe: {
      id: 'bank-miso-soup',
      title: 'Quick miso soup',
      minutes: 10,
      cuisine: 'japanese',
      tags: ['soup', 'quick'],
      ingredients: [i('miso', '3 tbsp'), i('scallion', '2'), i('spinach', '1 cup')],
      steps: ['Warm water, whisk in miso.', 'Add spinach and scallion.'],
      servings: 2,
      nutrition: { kcal: 80, protein: 5, carbs: 9, fat: 2 },
    },
  },
  {
    recipe: {
      id: 'bank-hummus-plate',
      title: 'Hummus veggie plate',
      minutes: 5,
      kind: 'assembly',
      tags: ['lunch', 'quick'],
      ingredients: [i('hummus', '1/2 cup'), i('cucumber', '1'), i('carrot', '2'), i('bell pepper', '1', 'some', true)],
      steps: ['Slice the vegetables and serve with hummus.'],
      servings: 1,
      nutrition: { kcal: 300, protein: 10, carbs: 30, fat: 16 },
    },
  },
  {
    recipe: {
      id: 'bank-chicken-rice',
      title: 'Garlic chicken and rice',
      minutes: 30,
      tags: ['dinner', 'high protein'],
      ingredients: [i('chicken breast', '1 lb'), i('rice', '1 cup'), i('garlic', '3 cloves'), i('broccoli', '1 head', 'some', true)],
      steps: ['Cook the rice.', 'Sear the chicken with garlic.', 'Steam the broccoli and serve.'],
      servings: 3,
      nutrition: { kcal: 480, protein: 42, carbs: 48, fat: 10 },
      mainProtein: 'chicken',
    },
  },
  {
    status: 'retired',
    recipe: {
      id: 'bank-retired-stew',
      title: 'Retired test stew',
      minutes: 60,
      tags: ['dinner'],
      ingredients: [i('beef', '1 lb'), i('potato', '3')],
      steps: ['Stew it.'],
    },
  },
  {
    // A row the app must skip: no steps.
    recipe: {
      id: 'bank-bad-row',
      title: 'Broken bank row',
      minutes: 10,
      ingredients: [i('water')],
      steps: [],
    },
  },
];
