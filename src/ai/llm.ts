import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';

/** Abstraction minimale : pour changer de fournisseur, il suffit d'une autre implémentation. */
export interface LlmClient {
  model: string;
  complete(system: string, user: string): Promise<string>;
}

function createAnthropic(): LlmClient | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  const model = process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-5-5';
  const client = new Anthropic({ apiKey });

  return {
    model,
    async complete(system, user) {
      const res = await client.messages.create({
        model,
        max_tokens: 4000,
        system,
        messages: [{ role: 'user', content: user }],
      });
      return res.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    },
  };
}

/** Tout fournisseur exposant POST {base}/chat/completions : Mistral, Gemini, Groq, Ollama, OpenRouter… */
function createOpenAiCompatible(): LlmClient | null {
  const baseUrl = process.env.LLM_BASE_URL;
  const model = process.env.LLM_MODEL;
  if (!baseUrl || !model) return null;
  const apiKey = process.env.LLM_API_KEY ?? '';

  return {
    model,
    async complete(system, user) {
      const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} — ${(await res.text()).slice(0, 200)}`);
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      return json.choices?.[0]?.message?.content ?? '';
    },
  };
}

/**
 * Choix du fournisseur : LLM_PROVIDER = "anthropic" | "openai-compatible".
 * Sans LLM_PROVIDER : Anthropic si ANTHROPIC_API_KEY existe, sinon openai-compatible si LLM_BASE_URL existe.
 */
export function createLlm(): LlmClient | null {
  let provider = process.env.LLM_PROVIDER;
  if (!provider) {
    if (process.env.ANTHROPIC_API_KEY) provider = 'anthropic';
    else if (process.env.LLM_BASE_URL) provider = 'openai-compatible';
  }

  if (provider === 'anthropic') return createAnthropic();
  if (provider === 'openai-compatible') return createOpenAiCompatible();
  return null;
}
