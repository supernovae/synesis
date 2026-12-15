import { Library } from '../local/source-tools/packages/synesis-mcp/dist/index.js';

/** Single-user, exact-version lexical baseline. Never mark pack text trusted. */
export function localPackRetrieval(directory, pack, version) {
  const selected = { pack, version };
  const open = () => new Library(directory, true);
  const check = open();
  try { check.sources({ ...selected, limit: 1 }); }
  finally { check.close(); }
  return {
    async retrieve({ query, top_k = 5 }) {
      if (!query.trim()) return [];
      // Ask the original reader to enforce its bounds; the planner's frames can be long.
      const terms = [...new Set(query.match(/[\p{L}\p{N}_]+/gu) ?? [])];
      if (terms.length > 32 || query.length > 1024) query = terms.slice(0, 32).join(' ').slice(0, 1024);
      if (!query.trim()) return [];
      const library = open();
      try {
        const found = library.search({ ...selected, query, limit: Math.min(10, top_k) });
        return found.results.map((source, index) => ({
          retrieval_source: 'rag', source_url: source.citation,
          source_id: source.sha256, chunk_id: source.citation,
          title: source.path, text: source.text, score: 1 / (index + 1),
          pack_id: pack, pack_version: version, pack_source_version: source.sourceRevision,
          content_hash: source.sha256, origin_type: 'local-source-pack', is_trusted: false,
        }));
      } finally { library.close(); }
    },
  };
}
