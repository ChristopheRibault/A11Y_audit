import { z } from 'zod';
import { ANTHROPIC_EFFORTS, createAnthropicClient } from './anthropic-client.ts';
import { LlmConfigError } from './errors.ts';
import { createOpenAiCompatibleClient } from './openai-compatible-client.ts';
import type { LlmClient } from './types.ts';

const nonEmpty = z.string().min(1);
const httpUrl = z.url({ protocol: /^https?$/ });

const LlmClientConfigSchema = z.discriminatedUnion('provider', [
  z.strictObject({
    provider: z.literal('anthropic'),
    model: nonEmpty.optional(),
    apiKey: nonEmpty.optional(),
    baseUrl: httpUrl.optional(),
    effort: z.enum(ANTHROPIC_EFFORTS).optional(),
  }),
  z.strictObject({
    provider: z.literal('openai-compatible'),
    baseUrl: httpUrl,
    model: nonEmpty,
    apiKey: nonEmpty.optional(),
  }),
]);

export type LlmClientConfig = z.input<typeof LlmClientConfigSchema>;

/** Client du fournisseur décrit ; configuration refusée : `LlmConfigError` (jamais la clé citée). */
export function createLlmClient(config: LlmClientConfig): LlmClient {
  const parsed = LlmClientConfigSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(racine)'} : ${issue.message}`)
      .join(' ; ');
    throw new LlmConfigError(`Configuration LLM invalide : ${issues}`);
  }
  const options = parsed.data;
  return options.provider === 'anthropic'
    ? createAnthropicClient(options)
    : createOpenAiCompatibleClient(options);
}
