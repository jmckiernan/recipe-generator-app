// Structured output for Claude calls that answer in a JSON shape (a Zod schema).

import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';

/**
 * Like betaZodOutputFormat, except that an answer that doesn't fit the schema (cut
 * off at max_tokens, or malformed) comes back as `parsed_output: null` instead of
 * making `messages.parse()` throw. The call then counts as answered, with its real
 * tokens and cost (server/aiCost.ts), and the caller's "could not read the answer"
 * branch handles it.
 */
export function outputFormat<S extends z.ZodType>(schema: S) {
  const strict = betaZodOutputFormat(schema);
  return {
    ...strict,
    parse(content: string): z.infer<S> | null {
      try {
        return strict.parse(content);
      } catch {
        return null;
      }
    },
  };
}
