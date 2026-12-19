import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
await build({ entryPoints: ["src/sigmoid.ts"], bundle: true, format: "esm", minify: true, target: "es2022", outfile: "dist/sigmoid.js", legalComments: "none" });
const b = readFileSync("dist/sigmoid.js");
console.log(`dist/sigmoid.js ${b.length} B, gzip ${gzipSync(b, { level: 9 }).length} B`);
