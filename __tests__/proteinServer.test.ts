// "Protein first" reaches the AI: the request carries it, and the prompt asks for
// 30 g of protein a serving (25 g at breakfast), with the numbers in "nutrition".

const mockParse = jest.fn();
jest.mock('@anthropic-ai/sdk', () => {
  const actual = jest.requireActual('@anthropic-ai/sdk');
  class FakeAnthropic {
    static APIError = actual.APIError;
    static APIConnectionTimeoutError = actual.APIConnectionTimeoutError;
    static RateLimitError = actual.RateLimitError;
    static AuthenticationError = actual.AuthenticationError;
    static BadRequestError = actual.BadRequestError;
    beta = { messages: { parse: (...args: unknown[]) => mockParse(...args) } };
  }
  return { __esModule: true, ...actual, default: FakeAnthropic };
});

import { handleApi } from '../server/core';

const REQUEST = {
  inventory: [{ name: 'chicken breast', amount: '1 lb', daysLeft: 2 }],
  staples: [],
  likes: [],
  dislikes: [],
  allergies: [],
  favoriteRestaurants: [],
  topRated: [],
  lowRated: [],
  recentCooks: [],
  filters: { canBuy: 1 },
};
const REPLY = {
  recipes: [
    {
      title: 'Lemon chicken',
      minutes: 25,
      kind: 'recipe',
      cuisine: 'american',
      tags: ['dinner'],
      ingredients: [{ name: 'chicken breast', use: 'all', optional: false, amount: '1 lb' }],
      steps: ['Cook the chicken.'],
      why: '42 g of protein a serving, and it uses your chicken.',
      servings: 2,
      nutrition: { kcal: 380, protein: 42, carbs: 4, fat: 18 },
      copycat: null,
    },
  ],
  tryNext: [],
};

describe('Protein first in the AI prompt', () => {
  const ENV = { ...process.env };
  beforeAll(() => {
    process.env.ANTHROPIC_API_KEY = 'test';
    delete process.env.SUPABASE_URL; // no recipe bank writes
  });
  afterAll(() => {
    process.env = ENV;
  });
  beforeEach(() => {
    mockParse.mockReset();
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: REPLY });
  });
  const prompt = () => mockParse.mock.calls[0][0].messages[0].content as string;

  test('on: every recipe must reach 30 g a serving', async () => {
    const out = await handleApi('recipes', { ...REQUEST, proteinFirst: true });
    expect(out.status).toBe(200);
    expect(prompt()).toMatch(/at least 30 g of protein a serving/);
    expect((out.body as typeof REPLY).recipes[0].nutrition).toEqual({ kcal: 380, protein: 42, carbs: 4, fat: 18 });
  });

  test('at breakfast the bar is 25 g', async () => {
    await handleApi('recipes', { ...REQUEST, proteinFirst: true, meal: 'breakfast' });
    expect(prompt()).toMatch(/at least 25 g of protein a serving/);
  });

  test('off: no protein rule', async () => {
    await handleApi('recipes', REQUEST);
    expect(prompt()).not.toMatch(/Protein:/);
  });
});
