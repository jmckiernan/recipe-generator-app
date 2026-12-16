// Online orders on the server (/receipt with kind 'order'): every screenshot goes to the
// AI in one request, with the order prompt and the person's date; a paper receipt is
// read as before; a request with too many screenshots, or none, is turned away.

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

import { handleApi, MAX_ORDER_SCREENSHOTS, OrderSchema, ReceiptSchema } from '../server/core';
import { featureFor } from '../server/features';

const shot = (n: number) => ({ imageBase64: `${n}`.padEnd(200, 'A'), mediaType: 'image/png' as const });
const ORDER_REPLY = {
  store: 'Safeway',
  service: 'Instacart',
  date: '2026-12-03',
  currency: 'USD',
  items: [{ name: 'banana', count: 6, price: 1.74, weightLb: 0, brand: '', size: '' }],
};

type Sent = { system: string; max_tokens: number; messages: { content: { type: string; text?: string; source?: { data: string } }[] }[] };
const sent = (): Sent => mockParse.mock.calls[0][0] as Sent;

describe('reading an online order', () => {
  const ENV = { ...process.env };
  beforeAll(() => {
    process.env.ANTHROPIC_API_KEY = 'test';
  });
  afterAll(() => {
    process.env = ENV;
  });
  beforeEach(() => mockParse.mockReset());

  test('every screenshot goes in one request, in order, with the order prompt and the date', async () => {
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: ORDER_REPLY });
    const out = await handleApi('receipt', { kind: 'order', images: [shot(1), shot(2), shot(3)], today: '2026-12-16' });
    expect(out).toEqual({ status: 200, body: ORDER_REPLY });
    expect(mockParse).toHaveBeenCalledTimes(1);
    const { system, messages } = sent();
    expect(system).toMatch(/^You read online grocery orders/);
    expect(system).toMatch(/List each item once/);
    expect(system).toMatch(/replacement/);
    const content = messages[0].content;
    expect(content.filter((c) => c.type === 'image').map((c) => c.source?.data[0])).toEqual(['1', '2', '3']);
    const ask = content.find((c) => c.type === 'text')?.text ?? '';
    expect(ask).toMatch(/These 3 screenshots show one online grocery order/);
    expect(ask).toMatch(/Today is 2026-12-16/);
  });

  test('one screenshot reads as one, and without a date the server uses its own', async () => {
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: ORDER_REPLY });
    await handleApi('receipt', { kind: 'order', images: [shot(1)] });
    const ask = sent().messages[0].content.find((c) => c.type === 'text')?.text ?? '';
    expect(ask).toMatch(/^This screenshot shows/);
    expect(ask).toMatch(/Today is \d{4}-\d{2}-\d{2}/);
  });

  test('a paper receipt is read as before', async () => {
    const reply = { store: 'Shop', date: '', currency: 'USD', items: [] };
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: reply });
    const out = await handleApi('receipt', { imageBase64: 'x'.repeat(200), mediaType: 'image/jpeg' });
    expect(out).toEqual({ status: 200, body: reply });
    expect(sent().system).toMatch(/^You read grocery receipts/);
    expect(sent().max_tokens).toBe(8000);
    expect(sent().messages[0].content.filter((c) => c.type === 'image')).toHaveLength(1);
  });

  test.each([
    ['too many screenshots', { kind: 'order', images: Array.from({ length: MAX_ORDER_SCREENSHOTS + 1 }, (_, i) => shot(i)) }],
    ['no screenshots', { kind: 'order', images: [] }],
    ['a receipt sent as an order', { kind: 'order', imageBase64: 'x'.repeat(200), mediaType: 'image/jpeg' }],
    ['a date that is not one', { kind: 'order', images: [shot(1)], today: 'Dec 16' }],
  ])('%s is turned away before the AI is asked', async (_, body) => {
    const out = await handleApi('receipt', body);
    expect(out.status).toBe(400);
    expect(mockParse).not.toHaveBeenCalled();
  });

  test('an unreadable answer says to try clearer screenshots, in both languages', async () => {
    mockParse.mockResolvedValue({ stop_reason: 'max_tokens', parsed_output: null });
    expect(await handleApi('receipt', { kind: 'order', images: [shot(1)] })).toEqual({
      status: 502,
      body: { error: 'Could not read the order. Try again with clearer screenshots of its list of items.' },
    });
    expect(await handleApi('receipt', { kind: 'order', images: [shot(1)], lang: 'es' })).toEqual({
      status: 502,
      body: { error: 'No se pudo leer el pedido. Intenta de nuevo con capturas de pantalla más nítidas de la lista de productos.' },
    });
  });

  test('an order is the receipt-scanning feature, and its answer has a store and an app', () => {
    expect(featureFor('receipt', { kind: 'order', images: [] })).toBe('receipt_scan');
    expect(OrderSchema.safeParse(ORDER_REPLY).success).toBe(true);
    expect(OrderSchema.safeParse({ ...ORDER_REPLY, service: undefined }).success).toBe(false);
    expect(ReceiptSchema.safeParse(ORDER_REPLY).success).toBe(true);
  });
});
