// Core domain types shared by the app, the matcher, and the AI layer.

export type Location = 'fridge' | 'freezer' | 'pantry';

/** Rough amount left. We deliberately avoid grams. Nobody weighs half an onion. */
export type QtyLevel = 'full' | 'half' | 'little';

export type Category =
  | 'meat'
  | 'poultry'
  | 'seafood'
  | 'deli'
  | 'dairy'
  | 'cheese'
  | 'eggs'
  | 'leafy'
  | 'produce'
  | 'hardy_produce'
  | 'fruit'
  | 'herbs'
  | 'bread'
  | 'grain'
  | 'condiment'
  | 'leftovers'
  | 'other';

export interface InventoryItem {
  id: number;
  name: string; // normalized singular, lowercase ("onion")
  category: Category;
  location: Location;
  count: number; // how many units (e.g. 3 onions); qtyLevel applies to the last open one
  qtyLevel: QtyLevel;
  purchasedAt: string; // ISO date
  expiresAt: string; // ISO date
  expiryEstimated: boolean;
  /** Food group from the taxonomy ("cheese", "berries"); derived from the name when missing. */
  group?: string;
  brand?: string;
  /** Package size as written ("8 oz", "4-pack"). */
  size?: string;
  /** true = opened, false = sealed, undefined = not stated. */
  opened?: boolean;
  /** What the date means: printed best-by / use-by / sell-by / packed-on, or our estimate. */
  dateKind?: 'best-by' | 'use-by' | 'sell-by' | 'packed' | 'estimated';
  notes?: string;
  /** User said to use it soon (e.g. "frostbite"). Counts as expiring. */
  useSoon?: boolean;
  /** The receipt line it came off (domain/prices), so tossing it counts what you paid. */
  priceId?: string;
}

/** How much of an ingredient a recipe uses. */
export type UseAmount = 'all' | 'half' | 'some';

export interface RecipeIngredient {
  name: string;
  use: UseAmount;
  optional?: boolean;
  /** How much for the recipe's servings, as people say it ("2 cups", "1 medium"). */
  amount?: string;
  /** Store meals: the exact product to look for, e.g. "Thai Red Curry Sauce". Missing = buy it anywhere. */
  product?: string;
  /** Store meals: where the product is in the store. */
  aisle?: Aisle;
  /** Allergens a packaged product contains that its name doesn't show ("pesto" → pine nuts, dairy). */
  contains?: string[];
  /** A brand to look for, as a tip ("Boursin" for garlic and herb cheese spread). Any brand of the product works. */
  brand?: string;
}

/** Grocery chains with built-in store meals. */
export type StoreId = 'trader-joes' | 'costco' | 'aldi' | 'target' | 'walmart' | 'sprouts';

export type Aisle = 'frozen' | 'refrigerated' | 'pantry' | 'meat' | 'seafood' | 'produce' | 'bakery' | 'dairy' | 'deli';

export interface Recipe {
  id: string;
  title: string;
  minutes: number;
  /** "assembly" = no real recipe needed (sandwich, salad). */
  kind: 'assembly' | 'recipe';
  cuisine?: string;
  tags: string[];
  ingredients: RecipeIngredient[];
  steps: string[];
  /** "bank" = from the shared recipe bank (supabase/migrations/0007_recipe_bank.sql). */
  source?: 'builtin' | 'ai' | 'user' | 'bank';
  sourceUrl?: string;
  /** AI-provided explanation of why this suits the user. */
  why?: string;
  /** Servings it makes. Defaults to 2. Used for leftovers and meal prep. */
  servings?: number;
  /** Cheaper homemade take on a restaurant dish. */
  copycat?: { restaurant: string; dish: string; savingsPerServing: number };
  /** Hands-on minutes (chopping, stirring). The rest of `minutes` is oven or simmer time. */
  activeMinutes?: number;
  /** Per-serving nutrition worked out when the recipe was written (not the rough estimate). */
  nutrition?: { kcal: number; protein: number; carbs: number; fat: number };
  /** The main protein ingredient: the one a high-protein version adds more of. */
  mainProtein?: string;
  /** This is a ready-made version of another recipe: its id. */
  variantOf?: string;
  /** Which version it is. */
  variant?: BankVariant;
  /** A meal built from a few products at one store (e.g. Trader Joe's curry sauce + stir-fry vegetables + chicken). */
  store?: StoreId;
  /** Optional extras, e.g. "Add frozen shrimp for more protein". */
  addOns?: { name: string; product?: string; note: string }[];
  /** Your own notes on a recipe you added, e.g. "Had it at the café on 5th". */
  notes?: string;
  /**
   * Bank recipes: the one-time review of whether it suits babies (scripts/recipe-bank/baby.ts).
   * The rules in domain/baby.ts still decide; a "no" here wins over them.
   */
  baby?: BabyReview;
  /** The YouTube video or Instagram post this recipe came from. We always link out to it. */
  video?: {
    platform: VideoPlatform;
    url: string;
    creator?: string;
    thumbnail?: string;
    /**
     * Where the written recipe came from: the description/caption, the creator's site, or AI
     * reading the text. 'inspired': there was none, so AI wrote a recipe for the dish (not the creator's).
     */
    recipeFrom: 'caption' | 'site' | 'ai' | 'inspired';
  };
  /** This is a drink, not food (domain/drinks): it's kept out of Tonight, the week plan and other food features. */
  drink?: DrinkInfo;
}

/** How a drink is mixed. "hot": served hot, no ice. */
export type DrinkMethod = 'shake' | 'stir' | 'build' | 'blend' | 'hot';

/** The glass a drink is served in. Labels: drinks.glass.* */
export type GlassId = 'short' | 'tall' | 'coupe' | 'stemmed' | 'flute' | 'mug' | 'copper-mug';

/** What makes a recipe a drink (domain/drinks). */
export interface DrinkInfo {
  /**
   * No alcohol at all: no spirits, wine or beer, no bitters, and no "non-alcoholic"
   * beer, wine or spirits either. Checked again by hiddenAlcohol() before it counts.
   */
  zeroProof: boolean;
  method: DrinkMethod;
  glass?: GlassId;
  /** "Lime wheel", "Mint sprig". */
  garnish?: string;
  /** Cocktails (web only): the id of the zero-proof drink closest to it. */
  zeroProofVersion?: string;
}

/**
 * The Drinks setting. Missing = off. "all" adds cocktails: the web only, after you
 * confirm you're of legal drinking age. The phone app treats "all" as "zero-proof".
 */
export type DrinksSetting = 'off' | 'zero-proof' | 'all';

export type VideoPlatform = 'youtube' | 'instagram';

/** The bank review's verdict on a recipe for babies 6 months and up (see domain/baby.ts). */
export interface BabyReview {
  ok: boolean;
  /** Tips for the baby's portion of this dish, in English, beyond the ones the rules add. */
  tips?: string[];
  /** The same tips in Spanish. */
  tipsEs?: string[];
}

/** A favorite YouTube channel or Instagram account. */
export interface Creator {
  platform: VideoPlatform;
  /** YouTube channel id (UC…) or Instagram handle. */
  id: string;
  name: string;
  handle?: string;
  thumbnail?: string;
}

/**
 * Your personal marks on a recipe (kept on this device, like ratings).
 * Bookmarked = "want to cook". Liked = "I like this", which feeds your taste profile.
 * Tags and ingredients are copied at the time, so a like still counts if the recipe goes away.
 */
export interface RecipeMark {
  recipeId: string;
  bookmarked: boolean;
  liked: boolean;
  tags: string[];
  ingredients: string[];
  markedAt: string;
}

/** Ready-made versions a bank recipe can have. */
export type BankVariant = 'quick' | 'high-protein';

/** Your eating goal. Sets the default recipe version. */
export type Goal = 'cut' | 'maintain' | 'bulk';

/** Recipe "style": lighter (cut), classic, or hearty (bulk / full-flavor). */
export type Style = 'lighter' | 'classic' | 'hearty' | 'high-protein';

export interface ShoppingItem {
  id: number;
  name: string;
  /** Why it's on the list, e.g. "for Chicken stir-fry" or "unlocks 3 recipes". */
  reason: string;
  checked: boolean;
  addedAt: string;
  /** Which store to buy it at. Missing = anywhere. */
  store?: StoreId;
}

export interface Profile {
  likes: string[]; // ingredients or cuisines
  dislikes: string[];
  allergies: string[]; // hard filter
  staples: string[]; // always-on-hand items, not counted
  favoriteRestaurants: string[];
  /** Recipe sites you like, e.g. "seriouseats.com". */
  favoriteSites: string[];
  /** Grocery stores you shop at. Their store meals show up in suggestions. */
  myStores: StoreId[];
  /** YouTube channels and Instagram accounts you get recipes from. */
  favoriteCreators: Creator[];
  goal: Goal;
  /** Optional daily protein target in grams. */
  proteinTarget?: number;
  /** Protein first: high-protein dishes rank higher and recipes open on their high-protein version (domain/protein). Missing = off. */
  proteinFirst?: boolean;
  /** What a takeout meal costs you, per serving, for "money saved". Missing = domain/cost DEFAULT_TAKEOUT. */
  takeoutPerServing?: number;
  /** Your name as other household members see it. */
  displayName?: string;
  /** Whose allergies suggestions avoid: everyone in the household (default), just me, or chosen members' user ids. */
  cookingFor?: 'everyone' | 'me' | string[];
  /** Your portion size, for working out servings when cooking for others. Missing = adult. */
  portion?: import('./household').PortionSize;
  /** You prefer mild food: spicy recipes rank lower. */
  mild?: boolean;
  /** Only on planningProfile, never saved: dislikes and spice preferences of whoever you're cooking for. */
  cookingForPrefs?: import('./household').TablePrefs;
  /** Only on planningProfile, never saved: adult-sized servings needed for whoever you're cooking for (you included). */
  cookingForServings?: number;
  /** What you share with your household. Missing keys use the defaults in domain/sharing. */
  share?: Partial<import('./sharing').ShareSettings>;
  expiryWarnDays: number; // the user's "X"
  notifyHour: number;
  notifyMinute: number;
  /** Units for recipe amounts and oven temperatures. Missing = from the device's region (domain/units). */
  units?: import('./units').UnitSystem;
  /** Bake by weight: bakes and desserts show flour, sugar, butter, nuts, chocolate and any weight in grams (domain/units). Missing = off. */
  bakeByWeight?: boolean;
  /** App language. Missing = Automatic (the phone's or browser's language, src/i18n). */
  language?: import('../i18n/core').Lang;
  /** Light or dark colors. Kept on this device only. Missing = follow the device (domain/theme). */
  theme?: import('./theme').ThemePref;
  /** Weekly "plan next week" reminder. Kept on this device only. Missing = off (domain/planReminder). */
  planReminder?: import('./planReminder').PlanReminderSettings;
  /** "You're cooking … tomorrow" reminder time. Kept on this device only. Missing = on at 6 pm (domain/mealCooks). */
  cookReminder?: import('./mealCooks').CookReminderSettings;
  /** Who takes turns when you tap "Rotate cooks". Kept on this device only. Missing = everyone but young children (domain/mealCooks). */
  cookRotation?: import('./mealCooks').RotationPicks;
  /** "My kitchen gear": ids from domain/equipment. Kept on this device only. Missing = not set (no gear filter). */
  gear?: string[];
  /** Gear wishlist ("Save for later"): tools you want, shown on the List tab. Kept on this device only (domain/gearWishlist). */
  gearWishlist?: import('./gearWishlist').GearWish[];
  /** Budget mode and an optional weekly grocery budget. Kept on this device only. Missing = off (domain/budget). */
  budget?: import('./budget').BudgetSettings;
  /** Drinks (zero-proof, or on the web all drinks). Kept on this device only. Missing = off (domain/drinks). */
  drinks?: DrinksSetting;
}

export interface Rating {
  recipeId: string;
  stars: number; // 1-5
  tags: string[];
  ingredients: string[];
}

export interface Filters {
  maxMinutes?: number;
  /** Max number of non-staple ingredients (2, 3, ...). Undefined = any. */
  maxIngredients?: number;
  /** How many missing ingredients the user is willing to buy (0-3). */
  canBuy: number;
  /** Need exactly canBuy extra ingredients (Tonight's +1/+2/+3), rather than up to that many. */
  exactBuy?: boolean;
  /** Kinds of recipe wanted (breakfast, high protein, soup...). Empty = anything. */
  types?: import('./recipeTypes').RecipeTypeId[];
  /** Only recipes that suit this meal (Tonight's Breakfast / Lunch / Dinner). Undefined = any meal. */
  meal?: import('./recipeTypes').MealId;
}

export interface Suggestion {
  recipe: Recipe;
  have: string[];
  missing: string[];
  /** Inventory items this recipe uses that expire within the warning window. */
  usesExpiring: string[];
  score: number;
  reasons: string[];
}
