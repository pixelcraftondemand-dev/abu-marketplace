/**
 * The assistant's AI call through any OpenAI-compatible chat endpoint (OPENAI_API_KEY,
 * optional OPENAI_BASE_URL and OPENAI_MODEL). Used when no Gemini key is set.
 */
export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export function openAiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.OPENAI_API_KEY?.trim());
}

/** The chat-completions address for a base URL, with or without a trailing /v1 or slash. */
export function completionsUrl(base: string | undefined): string {
  const root = (base?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
  return root.endsWith('/chat/completions') ? root : `${root}/chat/completions`;
}

/**
 * Asks the AI, trying once more after a short pause when it is only busy (429/503), as
 * Google's models briefly are at peak times. Anything else fails at once.
 */
export async function askOpenAiCompatible(
  system: string,
  turns: ChatTurn[],
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; timeoutMs?: number; retryDelayMs?: number } = {},
): Promise<string> {
  try {
    return await askOnce(system, turns, options);
  } catch (error) {
    if (!(error instanceof Error) || !/answered (429|503)$/.test(error.message)) throw error;
    await new Promise((resolve) => setTimeout(resolve, options.retryDelayMs ?? 1200));
    return askOnce(system, turns, options);
  }
}

async function askOnce(
  system: string,
  turns: ChatTurn[],
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<string> {
  const env = options.env ?? process.env;
  const doFetch = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 20000);
  try {
    const res = await doFetch(completionsUrl(env.OPENAI_BASE_URL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.OPENAI_API_KEY?.trim()}` },
      body: JSON.stringify({
        model: env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
        temperature: 0.6,
        max_tokens: 500,
        messages: [{ role: 'system', content: system }, ...turns.map((t) => ({ role: t.role, content: t.text }))],
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`AI service answered ${res.status}`);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return data.choices?.[0]?.message?.content?.trim() ?? '';
  } finally {
    clearTimeout(timer);
  }
}
