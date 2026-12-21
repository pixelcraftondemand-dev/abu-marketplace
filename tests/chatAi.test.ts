import assert from 'node:assert/strict';
import test from 'node:test';
import { askOpenAiCompatible, completionsUrl, openAiConfigured } from '../server/chatAi.ts';

test('the chat address works with or without /v1 and slashes', () => {
  assert.equal(completionsUrl(undefined), 'https://api.openai.com/v1/chat/completions');
  assert.equal(completionsUrl('https://example.test/v1/'), 'https://example.test/v1/chat/completions');
  assert.equal(completionsUrl('https://example.test/v1/chat/completions'), 'https://example.test/v1/chat/completions');
});

test('only a key that is set turns it on', () => {
  assert.equal(openAiConfigured({ OPENAI_API_KEY: '  ' } as NodeJS.ProcessEnv), false);
  assert.equal(openAiConfigured({ OPENAI_API_KEY: 'k' } as NodeJS.ProcessEnv), true);
});

test('sends the instructions first, then the turns, and returns the reply', async () => {
  let sent: any = null;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent = { url, body: JSON.parse(String(init.body)), auth: (init.headers as Record<string, string>).Authorization };
    return new Response(JSON.stringify({ choices: [{ message: { content: ' Hello from Kasi ' } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const env = { OPENAI_API_KEY: 'test-key', OPENAI_MODEL: 'small-model' } as NodeJS.ProcessEnv;
  const reply = await askOpenAiCompatible('Be Kasi', [{ role: 'user', text: 'hi' }], { env, fetchImpl });
  assert.equal(reply, 'Hello from Kasi');
  assert.equal(sent.body.model, 'small-model');
  assert.deepEqual(sent.body.messages.map((m: any) => m.role), ['system', 'user']);
  assert.equal(sent.auth, 'Bearer test-key');
});

test('an error from the AI service is thrown, so the built-in answers take over', async () => {
  const fetchImpl = (async () => new Response('no', { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(askOpenAiCompatible('x', [], { env: { OPENAI_API_KEY: 'k' } as NodeJS.ProcessEnv, fetchImpl }));
});

test('a busy AI (503) is asked once more; a second refusal falls back', async () => {
  const env = { OPENAI_API_KEY: 'k' } as NodeJS.ProcessEnv;
  let calls = 0;
  const busyThenOk = (async () => {
    calls += 1;
    return calls === 1
      ? new Response('busy', { status: 503 })
      : new Response(JSON.stringify({ choices: [{ message: { content: 'Kusheh!' } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.equal(await askOpenAiCompatible('x', [], { env, fetchImpl: busyThenOk, retryDelayMs: 0 }), 'Kusheh!');
  assert.equal(calls, 2);
  calls = 0;
  const alwaysBusy = (async () => { calls += 1; return new Response('busy', { status: 503 }); }) as unknown as typeof fetch;
  await assert.rejects(askOpenAiCompatible('x', [], { env, fetchImpl: alwaysBusy, retryDelayMs: 0 }));
  assert.equal(calls, 2, 'only one retry');
});
