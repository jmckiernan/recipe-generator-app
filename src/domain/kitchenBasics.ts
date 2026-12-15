// Kitchen basics: a starter kit of the everyday things every kitchen needs, for someone
// setting up a first kitchen or buying a gift (and, later, a holiday gift guide).
//
// Each item is a kitchen basic from BASIC_GEAR (one hand-picked Amazon product each) or
// a special tool that's already in EQUIPMENT (sheet pan, Dutch oven), so nothing is listed
// twice. Basics are never read from recipes: no "Need a whisk?" prompts, no "needs" tags,
// no gear filter. See domain/equipment.

import { BASIC_GEAR, equipmentById, type Equipment } from './equipment';

export type BasicsGroupId = 'cookware' | 'knives' | 'prep' | 'utensils' | 'bakingStraining' | 'storage';

export interface BasicsGroup {
  /** i18n: tonight.basics.groups.<id> */
  id: BasicsGroupId;
  /** Tool ids, in the order they show. */
  items: string[];
}

export const KITCHEN_BASICS: BasicsGroup[] = [
  {
    id: 'cookware',
    items: ['nonstick-skillet', 'stainless-skillet', 'cast-iron-skillet', 'saucepan', 'stockpot', 'dutch-oven', 'cookware-set'],
  },
  {
    // The block set has a paring knife, shears and a honing steel; the rest are for a
    // kitchen that skips the set (or wants one great knife).
    id: 'knives',
    items: ['knife-block-set', 'chefs-knife', 'knife-sharpener', 'kitchen-shears'],
  },
  {
    id: 'prep',
    items: [
      'cutting-boards',
      'mixing-bowls',
      'measuring-cups-spoons',
      'kitchen-scale',
      'vegetable-peeler',
      'box-grater',
      'zester',
      'can-opener',
      'garlic-press',
      'salad-spinner',
    ],
  },
  {
    id: 'utensils',
    items: ['whisk', 'silicone-spatulas', 'fish-spatula', 'wooden-spoons', 'tongs', 'ladle', 'potato-masher', 'meat-thermometer'],
  },
  {
    id: 'bakingStraining',
    items: ['colander', 'fine-mesh-strainer', 'sheet-pan', 'baking-dish-9x13', 'cooling-rack', 'oven-mitts'],
  },
  {
    id: 'storage',
    items: ['glass-storage'],
  },
];

/** "Get it all at once": one set in place of the separate pots and pans. */
export const ALL_AT_ONCE: ReadonlySet<string> = new Set(['cookware-set', 'knife-block-set']);

/** Every tool id in the kit, once, in order. */
export function kitchenBasicsIds(): string[] {
  return KITCHEN_BASICS.flatMap((g) => g.items);
}

/** The kit's groups with their tools looked up (unknown ids dropped). */
export function kitchenBasicsGroups(): { id: BasicsGroupId; tools: Equipment[] }[] {
  return KITCHEN_BASICS.map((g) => ({
    id: g.id,
    tools: g.items.map((id) => equipmentById(id)).filter((e): e is Equipment => !!e),
  }));
}

/** Basics that aren't in the kit: should be none (a test checks). */
export function unlistedBasics(): string[] {
  const listed = new Set(kitchenBasicsIds());
  return BASIC_GEAR.filter((e) => !listed.has(e.id)).map((e) => e.id);
}
