/**
 * Canonical chat message contracts shared by the UI and server.
 *
 * `ChatMessage` is the full client-side message shape (rendered history,
 * streaming updates, persisted sessions). `ChatInputMessage` is the minimal
 * wire-format message accepted by the chat route (`POST /chat`), which uses
 * AI-SDK-style `parts` rather than the richer `contentParts`.
 */

import type { UIBlock } from './ui-block.js';

export type ChatRole = 'user' | 'assistant' | 'system';

export interface FileAttachment {
  id: string;
  name: string;
  type: string;
  size: number;
  data: string; // base64 or URL
  preview?: string; // For images
}

export interface ChatContentPart {
  type: 'text' | 'image' | 'file' | 'tool' | 'reasoning' | 'ui-block';
  content?: string;
  image?: string;
  mediaType?: string;
  url?: string;
  name?: string;
  tool?: any;
  uiBlock?: UIBlock;
  toolCallId?: string;
}

export interface ChatToolCall {
  toolCallId: string;
  toolName: string;
  args: any;
  result?: any;
  state?: string;
  error?: string;
}

export interface ChatMessage {
  role: ChatRole;
  content: string;
  model?: string;
  isEphemeral?: boolean;
  showContinue?: boolean;
  timestamp?: number;
  traceId?: string;
  contentParts?: ChatContentPart[];
  attachments?: FileAttachment[];
  toolCalls?: ChatToolCall[];
}

/**
 * Minimal message shape accepted as chat-route input. Role is intentionally
 * loose (string) because external runtimes may send roles beyond ChatRole,
 * and `parts` mirrors the AI SDK message format on the wire.
 */
export interface ChatInputMessage {
  role: string;
  parts?: Array<{ type: string; text?: string }>;
}
