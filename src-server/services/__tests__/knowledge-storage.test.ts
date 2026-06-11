import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../telemetry/metrics.js', () => ({
  knowledgeStorageRecoveries: { add: vi.fn() },
}));

const { knowledgeStorageRecoveries } = await import(
  '../../telemetry/metrics.js'
);
const {
  deleteKnowledgeFile,
  KnowledgeFileReadError,
  loadKnowledgeMeta,
  readKnowledgeContentFile,
  saveKnowledgeMeta,
} = await import('../knowledge-storage.js');

const DOC = {
  id: 'doc-1',
  filename: 'guide.md',
  namespace: 'default',
  path: 'guide.md',
  source: 'upload' as const,
  chunkCount: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('knowledge-storage persistence hardening', () => {
  let dir: string;
  let storageDir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'knowledge-storage-'));
    storageDir = join(dir, 'projects', 'test', 'knowledge', 'default');
    vi.clearAllMocks();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  test('save/load round trip preserves metadata', () => {
    saveKnowledgeMeta(storageDir, [DOC]);
    const docs = loadKnowledgeMeta(storageDir, dir, 'test', 'default');
    expect(docs).toEqual([DOC]);
  });

  test('corrupt metadata.json degrades to empty metadata instead of throwing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mkdirSync(storageDir, { recursive: true });
    writeFileSync(
      join(storageDir, 'metadata.json'),
      '{ not valid json',
      'utf-8',
    );

    const docs = loadKnowledgeMeta(storageDir, dir, 'test', 'default');

    expect(docs).toEqual([]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(join(storageDir, 'metadata.json')),
      expect.anything(),
    );
    expect(knowledgeStorageRecoveries.add).toHaveBeenCalledWith(1, {
      kind: 'corrupt-metadata',
    });
  });

  test('corrupt legacy namespace metadata degrades without migrating', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const legacyDir = join(dir, 'projects', 'test', 'documents');
    mkdirSync(legacyDir, { recursive: true });
    writeFileSync(join(legacyDir, 'metadata-notes.json'), 'garbage', 'utf-8');
    const notesStorageDir = join(dir, 'projects', 'test', 'knowledge', 'notes');

    const docs = loadKnowledgeMeta(notesStorageDir, dir, 'test', 'notes');

    expect(docs).toEqual([]);
    expect(existsSync(join(notesStorageDir, 'metadata.json'))).toBe(false);
    expect(warn).toHaveBeenCalled();
    expect(knowledgeStorageRecoveries.add).toHaveBeenCalledTimes(1);
  });

  test('valid legacy namespace metadata still migrates to the new location', () => {
    const legacyDir = join(dir, 'projects', 'test', 'documents');
    mkdirSync(legacyDir, { recursive: true });
    writeFileSync(
      join(legacyDir, 'metadata-default.json'),
      JSON.stringify([DOC], null, 2),
      'utf-8',
    );

    const docs = loadKnowledgeMeta(storageDir, dir, 'test', 'default');

    expect(docs).toEqual([DOC]);
    expect(existsSync(join(storageDir, 'metadata.json'))).toBe(true);
    expect(knowledgeStorageRecoveries.add).not.toHaveBeenCalled();
  });

  test('deleteKnowledgeFile is a no-op for missing files', () => {
    expect(() =>
      deleteKnowledgeFile(storageDir, 'does/not/exist.md'),
    ).not.toThrow();
  });

  test('readKnowledgeContentFile throws a typed error including the path', () => {
    const missing = join(dir, 'nope', 'missing.md');
    expect(() => readKnowledgeContentFile(missing)).toThrow(
      KnowledgeFileReadError,
    );
    expect(() => readKnowledgeContentFile(missing)).toThrow(missing);
  });
});
