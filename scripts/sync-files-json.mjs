// Keep files.json (served at /api/files via the vercel.json rewrite) in
// sync with the course files actually in the repo.
//
// Why this exists: api/upload.js and api/delete.js update files.json, but
// files pushed straight to GitHub (web UI, connector, git) bypass them, so
// the materials list silently went stale (22 Dec 2026: 6 uploaded files
// missing from the list). The sync-files-json GitHub Action runs this on
// every push that touches "5th Semester/**" and commits files.json if it
// changed. It can also be run by hand: node scripts/sync-files-json.mjs
//
// Rules (matching api/upload.js semantics):
//   - existing entry, same size  -> untouched (dates preserved)
//   - existing entry, size changed (overwrite) -> size + updatedAt updated,
//     createdAt preserved
//   - new file -> appended, createdAt/updatedAt from git history
//   - entry whose file is gone -> removed
// Idempotent: running it twice in a row produces no second change.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = '5th Semester';
const LIST = 'files.json';

function walk(dir) {
    const out = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(path));
        else if (entry.isFile()) out.push(path.split('\\').join('/'));
    }
    return out;
}

function gitDate(args, path) {
    try {
        const out = execFileSync('git', ['log', ...args, '--format=%cI', '--', path], {
            encoding: 'utf8',
        }).trim().split('\n').filter(Boolean);
        return out.length ? out[out.length - 1] : null;
    } catch {
        return null;
    }
}

// First commit that added the file (following renames), else latest commit,
// else now. Only used for files not already in files.json.
function createdAtFor(path) {
    return (
        gitDate(['--diff-filter=A', '--follow'], path) ||
        gitDate(['-1'], path) ||
        new Date().toISOString()
    );
}

function updatedAtFor(path) {
    return gitDate(['-1'], path) || new Date().toISOString();
}

const onDisk = new Map(walk(ROOT).map((p) => [p, statSync(p).size]));

let list = [];
try {
    const parsed = JSON.parse(readFileSync(LIST, 'utf8'));
    if (Array.isArray(parsed)) list = parsed;
} catch {
    list = [];
}

const kept = [];
const seen = new Set();
for (const entry of list) {
    if (!entry || typeof entry.name !== 'string' || seen.has(entry.name)) continue;
    if (!onDisk.has(entry.name)) continue; // file deleted from repo
    seen.add(entry.name);
    if (entry.size !== onDisk.get(entry.name)) {
        entry.size = onDisk.get(entry.name);
        entry.updatedAt = updatedAtFor(entry.name);
    }
    if (!entry.createdAt) entry.createdAt = entry.updatedAt || createdAtFor(entry.name);
    if (!entry.updatedAt) entry.updatedAt = entry.createdAt;
    kept.push(entry);
}

const added = [...onDisk.keys()]
    .filter((p) => !seen.has(p))
    .map((p) => {
        const createdAt = createdAtFor(p);
        return { name: p, createdAt, updatedAt: updatedAtFor(p) || createdAt, size: onDisk.get(p) };
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name));

const next = [...kept, ...added];
const rendered = JSON.stringify(next, null, 2);

let current = '';
try {
    current = readFileSync(LIST, 'utf8');
} catch {
    current = '';
}

if (rendered === current) {
    console.log(`files.json already in sync (${next.length} files)`);
} else {
    writeFileSync(LIST, rendered);
    console.log(
        `files.json updated: ${list.length} -> ${next.length} files ` +
            `(${added.length} added, ${list.length - kept.length} removed)`
    );
}
