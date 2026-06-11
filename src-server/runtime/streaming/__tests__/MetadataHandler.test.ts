import { describe, expect, test, vi } from 'vitest';
import { MetadataHandler } from '../handlers/MetadataHandler.js';
import type { StreamChunk } from '../types.js';
import { collect, toStream } from './helpers.js';

const context = {
  slug: 'agent-a',
  conversationId: 'conv-1',
  userId: 'user-1',
  traceId: 'trace-1',
  plugin: 'core',
};

function makeEmitter() {
  return {
    emitToolCall: vi.fn(),
    emitToolResult: vi.fn(),
    emitReasoning: vi.fn(),
  };
}

describe('MetadataHandler', () => {
  test('passes all chunks through unchanged', async () => {
    const handler = new MetadataHandler();
    const chunks = [
      { type: 'text-delta', id: '0', text: 'hi' },
      { type: 'tool-call', toolCallId: '1', toolName: 'srv_tool' },
      { type: 'finish' },
    ] as unknown as StreamChunk[];

    const result = await collect(handler.process(toStream(chunks)));
    expect(result).toEqual(chunks);
  });

  test('collects stats for text, reasoning, tool calls, and steps', async () => {
    const handler = new MetadataHandler();
    const chunks = [
      { type: 'start-step' },
      { type: 'text-delta', id: '0', text: 'a' },
      { type: 'text-delta', id: '0', text: 'b' },
      { type: 'reasoning-start', id: 'r' },
      { type: 'reasoning-delta', id: 'r', text: 'thought' },
      { type: 'reasoning-end', id: 'r' },
      { type: 'tool-call', toolCallId: '1', toolName: 'srv_tool' },
      { type: 'tool-result', toolCallId: '1', toolName: 'srv_tool' },
      { type: 'start-step' },
    ] as unknown as StreamChunk[];

    await collect(handler.process(toStream(chunks)));

    expect(handler.finalize()).toEqual({
      textChunks: 2,
      reasoningBlocks: 1,
      toolCalls: 1,
      steps: 2,
    });
  });

  test('finalize returns zeroed stats for an empty stream', async () => {
    const handler = new MetadataHandler();
    await collect(handler.process(toStream([])));

    expect(handler.finalize()).toEqual({
      textChunks: 0,
      reasoningBlocks: 0,
      toolCalls: 0,
      steps: 0,
    });
  });

  test('emits monitoring events with context for tool call/result and reasoning', async () => {
    const emitter = makeEmitter();
    const handler = new MetadataHandler(undefined, context, emitter as any);
    const chunks = [
      {
        type: 'tool-call',
        toolCallId: 'tc-1',
        toolName: 'srv_tool',
        input: { q: 1 },
      },
      {
        type: 'tool-result',
        toolCallId: 'tc-1',
        toolName: 'srv_tool',
        output: { ok: true },
      },
      { type: 'reasoning-end', id: 'r', text: 'final thought' },
    ] as unknown as StreamChunk[];

    await collect(handler.process(toStream(chunks)));

    expect(emitter.emitToolCall).toHaveBeenCalledWith({
      slug: 'agent-a',
      conversationId: 'conv-1',
      userId: 'user-1',
      traceId: 'trace-1',
      toolName: 'srv_tool',
      toolCallId: 'tc-1',
      input: { q: 1 },
      toolCallNumber: 1,
    });
    expect(emitter.emitToolResult).toHaveBeenCalledWith({
      slug: 'agent-a',
      conversationId: 'conv-1',
      userId: 'user-1',
      traceId: 'trace-1',
      toolName: 'srv_tool',
      toolCallId: 'tc-1',
      result: { ok: true },
    });
    expect(emitter.emitReasoning).toHaveBeenCalledWith({
      slug: 'agent-a',
      conversationId: 'conv-1',
      userId: 'user-1',
      traceId: 'trace-1',
      text: 'final thought',
    });
  });

  test('skips monitoring events when no emitter or context is provided', async () => {
    const handler = new MetadataHandler();
    const chunks = [
      { type: 'tool-call', toolCallId: '1', toolName: 'srv_tool' },
      { type: 'reasoning-end', id: 'r', text: 'thought' },
    ] as unknown as StreamChunk[];

    await expect(
      collect(handler.process(toStream(chunks))),
    ).resolves.toHaveLength(2);
  });

  test('defaults missing tool fields without crashing', async () => {
    const emitter = makeEmitter();
    const handler = new MetadataHandler(undefined, context, emitter as any);
    const chunks = [
      // tool-call without toolName or toolCallId
      { type: 'tool-call' },
      // tool-result for an id that never started
      { type: 'tool-result', toolCallId: 'unknown-id' },
    ] as unknown as StreamChunk[];

    await collect(handler.process(toStream(chunks)));

    expect(emitter.emitToolCall).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'unknown', toolCallId: '' }),
    );
    expect(emitter.emitToolResult).toHaveBeenCalledWith(
      expect.objectContaining({
        toolName: 'unknown',
        toolCallId: 'unknown-id',
      }),
    );
    expect(handler.finalize().toolCalls).toBe(1);
  });

  test('numbers tool calls sequentially in monitoring events', async () => {
    const emitter = makeEmitter();
    const handler = new MetadataHandler(undefined, context, emitter as any);
    const chunks = [
      { type: 'tool-call', toolCallId: 'tc-1', toolName: 'srv_a' },
      { type: 'tool-call', toolCallId: 'tc-2', toolName: 'srv_b' },
    ] as unknown as StreamChunk[];

    await collect(handler.process(toStream(chunks)));

    expect(emitter.emitToolCall).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ toolCallId: 'tc-1', toolCallNumber: 1 }),
    );
    expect(emitter.emitToolCall).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ toolCallId: 'tc-2', toolCallNumber: 2 }),
    );
  });

  test('reasoning-end without text does not emit a reasoning event', async () => {
    const emitter = makeEmitter();
    const handler = new MetadataHandler(undefined, context, emitter as any);

    await collect(
      handler.process(
        toStream([
          { type: 'reasoning-end', id: 'r' } as unknown as StreamChunk,
        ]),
      ),
    );

    expect(emitter.emitReasoning).not.toHaveBeenCalled();
  });

  test('uses context fallbacks for missing optional ids', async () => {
    const emitter = makeEmitter();
    const handler = new MetadataHandler(
      undefined,
      { slug: 'agent-a' },
      emitter as any,
    );

    await collect(
      handler.process(
        toStream([
          {
            type: 'tool-call',
            toolCallId: 'tc-1',
            toolName: 'srv_tool',
          } as unknown as StreamChunk,
        ]),
      ),
    );

    expect(emitter.emitToolCall).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: 'agent-a',
        conversationId: '',
        userId: '',
        traceId: '',
      }),
    );
  });
});
