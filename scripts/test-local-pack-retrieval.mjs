import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPack, Library } from '../local/source-tools/packages/synesis-mcp/dist/index.js';
import { localPackRetrieval } from './local-pack-retrieval.mjs';

const root = mkdtempSync(join(tmpdir(), 'synesis-local-pack-'));
try {
  const path = 'architecture.md';
  writeFileSync(join(root, path), 'Moraine: use the approved AWS-only architecture.');
  const pack = buildPack({
    id: 'cloud', version: '1', title: 'Cloud policy', sourceRevision: 'fixture-v1',
    attribution: 'Synthetic test source', license: 'Apache-2.0', files: [path],
  }, root);
  const dir = join(root, 'library');
  const writer = new Library(dir);
  try { writer.import(pack); } finally { writer.close(); }

  const reader = localPackRetrieval(dir, 'cloud', '1');
  const [evidence] = await reader.retrieve({ query: 'Moraine', top_k: 1 });
  assert.equal(evidence.source_url, 'synpack:cloud@1/architecture.md#L1');
  assert.equal(evidence.pack_source_version, 'fixture-v1');
  assert.equal(evidence.content_hash, pack.sources[0].sha256);
  assert.equal(evidence.is_trusted, false);
  assert.match(evidence.text, /AWS-only/);
  assert.deepEqual(await reader.retrieve({ query: 'unrelated' }), []);
  assert.throws(() => localPackRetrieval(dir, 'cloud', '2'), /pack|version/i);
  console.log('Local pack retrieval passed: exact version, citation, hash, trust and missing evidence.');
} finally { rmSync(root, { recursive: true, force: true }); }
