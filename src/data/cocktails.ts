// The phone app's cocktails: none. The web build loads cocktails.web.ts in place of
// this file (Metro picks the .web.ts file for the web platform), so cocktails, and
// anything that names one, never ship in the iOS or Android app.
//
// ALCOHOL_ALLOWED = false makes the "All drinks" setting mean zero-proof only here,
// whatever a synced or older setting says (domain/drinks effectiveDrinks).

import type { Recipe } from '../domain/types';

export const ALCOHOL_ALLOWED = false;

export const COCKTAILS: Recipe[] = [];
