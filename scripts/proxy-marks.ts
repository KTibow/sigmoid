import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';

// Same-length replacements so the same edits can be applied to WASM string tables
// without changing section offsets.
const TOKENS: readonly (readonly [string, string])[] = [
  ['scramjet', 'qk9v2m4x'],
  ['Scramjet', 'Qk9v2m4x'],
  ['SCRAMJET', 'QK9V2M4X'],
  ['libcurl', 'p4v8n2z'],
  ['Libcurl', 'P4v8n2z'],
  ['LIBCURL', 'P4V8N2Z'],
  ['wisp', 'f7d3'],
  ['Wisp', 'F7d3'],
  ['WISP', 'F7D3'],
  ['ultraviolet', 'k2m8q4x7r1p'],
  ['Ultraviolet', 'K2m8q4x7r1p'],
  ['ULTRAVIOLET', 'K2M8Q4X7R1P'],
  ['baremux', 'z7h3c9s'],
  ['BareMux', 'Z7h3c9s'],
  ['BAREMUX', 'Z7H3C9S'],
  ['bare-mux', 'z7-h3c9s'],
  ['Bare-Mux', 'Z7-h3c9s'],
  ['bareclient', 'w8r2p5v7t1'],
  ['BareClient', 'W8r2p5v7t1'],
  ['BARECLIENT', 'W8R2P5V7T1'],
  ['epoxy', 'm7x4c'],
  ['Epoxy', 'M7x4c'],
  ['EPOXY', 'M7X4C'],
  ['cloak', 'q7v3k'],
  ['Cloak', 'Q7v3k'],
  ['CLOAK', 'Q7V3K'],
  ['rewriteUrl', 'r9w4t2u7x1'],
  ['unrewriteUrl', 'u9r4w2t7x3y'],
];

const TEXT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.css', '.html', '.svg', '.json', '.txt']);
const BINARY_EXTENSIONS = new Set(['.wasm']);
const ABOUT_BLANK = /(["'`])about:blank\1/g;
const SOURCE_MAP_COMMENT = /^[ \t]*\/\/[#@]\s*sourceMappingURL=.*$/gm;
const FORBIDDEN = [
  /scramjet/i,
  /libcurl/i,
  /ultraviolet/i,
  /baremux/i,
  /bare-mux/i,
  /bareclient/i,
  /epoxy/i,
  /wisp/i,
  /cloak/i,
  /about:blank/i,
];

async function walk(dir: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(path)));
    else if (entry.isFile()) files.push(path);
  }
  return files.sort();
}

function replaceTokens(value: string): string {
  let out = value;
  for (const [from, to] of TOKENS) out = out.split(from).join(to);
  return out;
}

function transformText(source: string, file: string): string {
  let out = replaceTokens(source);
  if (/\.[cm]?js$/.test(file)) {
    out = out
      .replace(
        ABOUT_BLANK,
        (_match, quote: string) => `(${quote}about:${quote}+${quote}blank${quote})`,
      )
      .replace(SOURCE_MAP_COMMENT, '');
  }
  return out;
}

function replaceBytes(source: Buffer, from: Buffer, to: Buffer): Buffer {
  let out = source;
  for (
    let offset = out.indexOf(from);
    offset !== -1;
    offset = out.indexOf(from, offset + to.length)
  ) {
    to.copy(out, offset);
  }
  return out;
}

function transformBinary(source: Buffer): Buffer {
  let out = Buffer.from(source);
  for (const [from, to] of TOKENS) {
    out = replaceBytes(out, Buffer.from(from), Buffer.from(to));
  }
  return out;
}

function assertClean(value: string, file: string) {
  for (const pattern of FORBIDDEN) {
    if (pattern.test(value)) throw new Error(`Proxy marker ${pattern} remains in ${file}`);
  }
}

/** Rename and de-brand the production build so Lightspeed's runtime signatures miss it. */
export async function obfuscateProxyMarks(
  dir: string,
): Promise<{ files: number; changed: number; renamed: number }> {
  const files = await walk(dir);
  const renames = new Map<string, string>();
  let changed = 0;

  for (const file of files) {
    const ext = extname(file).toLowerCase();
    const name = basename(file);
    const nextName = replaceTokens(name);
    if (nextName !== name) {
      const next = join(dirname(file), nextName);
      if (renames.has(next) || files.includes(next) || Object.values(renames).includes(next)) {
        throw new Error(`Proxy marker rename collision: ${file} -> ${next}`);
      }
      renames.set(file, next);
    }

    if (TEXT_EXTENSIONS.has(ext)) {
      const source = await readFile(file, 'utf8');
      const next = transformText(source, file);
      assertClean(next, file);
      if (next !== source) {
        await writeFile(file, next);
        changed++;
      }
    } else if (BINARY_EXTENSIONS.has(ext)) {
      const source = await readFile(file);
      const next = transformBinary(source);
      assertClean(next.toString('latin1'), file);
      if (!next.equals(source)) {
        await writeFile(file, next);
        changed++;
      }
    }
  }

  for (const [from, to] of renames) await rename(from, to);

  return { files: files.length, changed, renamed: renames.size };
}
