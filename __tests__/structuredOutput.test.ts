// server/structuredOutput.ts: an answer that doesn't fit its schema (cut off at
// max_tokens, or the wrong shape) comes back from the real SDK's messages.parse()
// as parsed_output: null instead of throwing, so the call's tokens are still counted.
// The real client runs against a fake fetch: no network, no AI.

import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { outputFormat } from '../server/structuredOutput';

const Schema = z.object({ items: z.array(z.object({ name: z.string() })) });

function clientAnswering(text: string, stopReason = 'end_turn') {
  const message = {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    content: [{ type: 'text', text }],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 50 },
  };
  return new Anthropic({
    apiKey: 'test-key-not-real',
    maxRetries: 0,
    fetch: async () => new Response(JSON.stringify(message), { status: 200, headers: { 'content-type': 'application/json' } }),
  });
}

function ask(client: Anthropic, format: ReturnType<typeof outputFormat<typeof Schema>> | ReturnType<typeof betaZodOutputFormat<typeof Schema>>) {
  return client.beta.messages.parse({
    model: 'claude-haiku-5-5',
    max_tokens: 50,
    messages: [{ role: 'user', content: 'List the food.' }],
    output_config: { format },
  });
}

describe('outputFormat: structured output that never throws on a bad answer', () => {
  test('a complete answer is parsed', async () => {
    const res = await ask(clientAnswering('{"items":[{"name":"milk"}]}'), outputFormat(Schema));
    expect(res.parsed_output).toEqual({ items: [{ name: 'milk' }] });
  });

  test('an answer cut off at max_tokens comes back as null, with its usage', async () => {
    const res = await ask(clientAnswering('{"items":[{"na', 'max_tokens'), outputFormat(Schema));
    expect(res.parsed_output).toBeNull();
    expect(res.stop_reason).toBe('max_tokens');
    expect(res.usage.output_tokens).toBe(50);
  });

  test('an answer of the wrong shape comes back as null', async () => {
    const res = await ask(clientAnswering('{"items":"milk"}'), outputFormat(Schema));
    expect(res.parsed_output).toBeNull();
  });

  test("the SDK's own format throws on the same answer, and its usage is lost", async () => {
    await expect(ask(clientAnswering('{"items":[{"na', 'max_tokens'), betaZodOutputFormat(Schema))).rejects.toThrow(
      /Failed to parse structured output/,
    );
  });

  test('Claude is still sent the JSON schema', () => {
    const sent = JSON.parse(JSON.stringify(outputFormat(Schema)));
    expect(sent.type).toBe('json_schema');
    expect(sent.schema).toMatchObject({ type: 'object', properties: { items: { type: 'array' } }, required: ['items'] });
  });
});
