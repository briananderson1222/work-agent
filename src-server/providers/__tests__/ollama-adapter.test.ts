import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { OllamaAdapter } from '../adapters/ollama-adapter.js';

function streamFromLines(lines: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(encoder.encode(`${line}\n`));
      }
      controller.close();
    },
  });
}

describe('OllamaAdapter', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test('streams basic chat through Ollama and records multi-turn history', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      body: streamFromLines([
        JSON.stringify({ message: { content: 'hello' }, done: false }),
        JSON.stringify({ message: { content: ' there' }, done: false }),
        JSON.stringify({ done: true }),
      ]),
    }));
    global.fetch = fetchMock as any;

    const adapter = new OllamaAdapter('http://ollama.test');
    await adapter.startSession({
      provider: 'ollama',
      threadId: 'thread-1',
      modelId: 'llama3.2',
      modelOptions: { systemPrompt: 'You are concise.' },
    });
    const result = await adapter.sendTurn({
      threadId: 'thread-1',
      input: 'Say hi',
    });

    expect(result.threadId).toBe('thread-1');
    const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://ollama.test/api/chat');
    expect(requestBody).toMatchObject({
      model: 'llama3.2',
      stream: true,
      messages: [
        { role: 'system', content: 'You are concise.' },
        { role: 'user', content: 'Say hi' },
      ],
    });
    await adapter.sendTurn({
      threadId: 'thread-1',
      input: 'Again',
    });
    const secondRequestBody = JSON.parse(
      String(fetchMock.mock.calls[1]?.[1]?.body),
    );
    expect(secondRequestBody.messages).toEqual([
      { role: 'system', content: 'You are concise.' },
      { role: 'user', content: 'Say hi' },
      { role: 'assistant', content: 'hello there' },
      { role: 'user', content: 'Again' },
    ]);
  });
});
