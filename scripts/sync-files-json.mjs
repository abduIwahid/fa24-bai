// Regenerate files.json (bundled /api/files fallback) from the GitHub tree.
// Usage: node scripts/sync-files-json.mjs
import { writeFileSync } from 'node:fs';
const url = 'https://api.github.com/repos/abduIwahid/fa24-bai/git/trees/main?recursive=1';
const headers = { 'User-Agent': 'study-hub-sync' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
if (!res.ok) { console.error('GitHub tree fetch failed:', res.status); process.exit(1); }
const data = await res.json();
const docs = data.tree
  .filter(t => t.type === 'blob' && /\.(pdf|pptx|ppt|doc|docx)$/i.test(t.path))
  .map(t => ({ name: t.path }));
writeFileSync(new URL('../files.json', import.meta.url), JSON.stringify(docs, null, 1));
console.log(`files.json: ${docs.length} documents`);
