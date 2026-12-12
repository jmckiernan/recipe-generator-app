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
}

/** How much of an ingredient a recipe uses. */
export type UseAmount = 'all' | 'half' | 'some';

export interface RecipeIngredient {
  name: string;
  use: UseAmount;
  optional?: boolean;
  /** How much for the recipe's servings, as people say it ("2 cups", "1 medium"). */
  amount?: string;
}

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
  /** "bank" = from the shared recipe bank (supabase/migrations/0004_recipe_bank.sql). */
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
}

/** Ready-made versions a bank recipe can have. */
export type BankVariant = 'quick' | 'high-protein';

/** Your eating goal. Sets the default recipe version. */
export type Goal = 'cut' | 'maintain' | 'bulk';

/** Recipe "style": lighter (cut), classic, or hearty (bulk / full-flavor). */
export type Style = 'lighter' | 'classic' | 'hearty';

export interface ShoppingItem {
  id: number;
  name: string;
  /** Why it's on the list, e.g. "for Chicken stir-fry" or "unlocks 3 recipes". */
  reason: string;
  checked: boolean;
  addedAt: string;
}

export interface Profile {
  likes: string[]; // ingredients or cuisines
  dislikes: string[];
  allergies: string[]; // hard filter
  staples: string[]; // always-on-hand items, not counted
  favoriteRestaurants: string[];
  /** Recipe sites you like, e.g. "seriouseats.com". */
  favoriteSites: string[];
  goal: Goal;
  /** Optional daily protein target in grams. */
  proteinTarget?: number;
  /** Your name as other household members see it. */
  displayName?: string;
  /** Whose allergies suggestions avoid: everyone in the household (default), just me, or chosen members' user ids. */
  cookingFor?: 'everyone' | 'me' | string[];
  expiryWarnDays: number; // the user's "X"
  notifyHour: number;
  notifyMinute: number;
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
