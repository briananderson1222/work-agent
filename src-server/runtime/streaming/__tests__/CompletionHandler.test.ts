import { describe, expect, test } from 'vitest';
import { CompletionHandler } from '../handlers/CompletionHandler.js';
import type { StreamChunk } from '../types.js';
import { collect, toStream } from './helpers.js';

describe('CompletionHandler', () => {
  test('passes all chunks through unchanged', async () => {
    const handler = new CompletionHandler();
    const chunks = [
      { type: 'text-start', id: '0' },
      { type: 'text-delta', id: '0', text: 'hi' },
      { type: 'tool-call', toolCallId: '1', toolName: 'srv_tool' },
      { type: 'finish', finishReason: 'stop' },
    ] as unknown as StreamChunk[];

    const result = await collect(handler.process(toStream(chunks)));
    expect(result).toEqual(chunks);
  });

  test('finalize defaults when no chunks were processed', async () => {
    const handler = new CompletionHandler();
    await collect(handler.process(toStream([])));

    expect(handler.finalize()).toEqual({
      hasOutput: false,
      completionReason: 'completed',
      accumulatedText: '',
    });
  });

  test('accumulates text from text-delta and reasoning-delta chunks', async () => {
    const handler = new CompletionHandler();
    const chunks = [
      { type: 'reasoning-delta', id: 'r', text: 'think ' },
      { type: 'text-delta', id: '0', text: 'Hello ' },
      { type: 'text-delta', id: '0', text: 'world' },
    ] as unknown as StreamChunk[];

    await collect(handler.process(toStream(chunks)));

    expect(handler.finalize()).toEqual({
      hasOutput: true,
      completionReason: 'completed',
      accumulatedText: 'think Hello world',
    });
  });

  test('tolerates text-delta chunks missing the text field', async () => {
    const handler = new CompletionHandler();
    const chunks = [
      { type: 'text-delta', id: '0' },
      { type: 'text-delta', id: '0', text: 'ok' },
    ] as unknown as StreamChunk[];

    await collect(handler.process(toStream(chunks)));

    expect(handler.finalize()).toEqual({
      hasOutput: true,
      completionReason: 'completed',
      accumulatedText: 'ok',
    });
  });

  test('non-output chunks do not mark hasOutput', async () => {
    const handler = new CompletionHandler();
    const chunks = [
      { type: 'text-start', id: '0' },
      { type: 'tool-call', toolCallId: '1', toolName: 'srv_tool' },
      { type: 'text-end', id: '0' },
    ] as unknown as StreamChunk[];

    await collect(handler.process(toStream(chunks)));

    expect(handler.finalize().hasOutput).toBe(false);
  });

  test('records the finish reason from the finish chunk', async () => {
    const handler = new CompletionHandler();
    const chunks = [
      { type: 'text-delta', id: '0', text: 'out' },
      { type: 'finish', finishReason: 'max_tokens' },
    ] as unknown as StreamChunk[];

    await collect(handler.process(toStream(chunks)));

    expect(handler.finalize().completionReason).toBe('max_tokens');
  });

  test('finish without a reason falls back to completed', async () => {
    const handler = new CompletionHandler();
    await collect(
      handler.process(toStream([{ type: 'finish' } as unknown as StreamChunk])),
    );

    expect(handler.finalize().completionReason).toBe('completed');
  });

  test('repeated finish chunks: the last one with a reason wins', async () => {
    const handler = new CompletionHandler();
    const chunks = [
      { type: 'finish', finishReason: 'stop' },
      { type: 'finish', finishReason: 'max_tokens' },
    ] as unknown as StreamChunk[];

    await collect(handler.process(toStream(chunks)));

    expect(handler.finalize().completionReason).toBe('max_tokens');

    // A trailing finish with no reason preserves the captured reason instead
    // of resetting it to the default
    const handler2 = new CompletionHandler();
    await collect(
      handler2.process(
        toStream([
          { type: 'finish', finishReason: 'max_tokens' },
          { type: 'finish' },
        ] as unknown as StreamChunk[]),
      ),
    );
    expect(handler2.finalize().completionReason).toBe('max_tokens');
  });
});
