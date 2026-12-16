// All app text, by area. Each area file exports `en` and `es` with the same keys.
import * as common from './locales/common';
import * as nav from './locales/nav';
import * as tonight from './locales/tonight';
import * as food from './locales/food';
import * as plan from './locales/plan';
import * as account from './locales/account';
import * as library from './locales/library';
import * as guide from './locales/guide';
import * as lang from './locales/lang';
import * as groups from './locales/groups';
import * as drinks from './locales/drinks';
import * as trip from './locales/trip';

export const en = {
  common: common.en,
  nav: nav.en,
  tonight: tonight.en,
  food: food.en,
  plan: plan.en,
  account: account.en,
  library: library.en,
  guide: guide.en,
  lang: lang.en,
  groups: groups.en,
  drinks: drinks.en,
  trip: trip.en,
};

export type Dictionary = typeof en;

export const es: Dictionary = {
  common: common.es,
  nav: nav.es,
  tonight: tonight.es,
  food: food.es,
  plan: plan.es,
  account: account.es,
  library: library.es,
  guide: guide.es,
  lang: lang.es,
  groups: groups.es,
  drinks: drinks.es,
  trip: trip.es,
};
