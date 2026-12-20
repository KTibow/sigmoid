import { defineConfig, loadEnv } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { monoserve } from 'monoserve/plugin';
import { tokenShaker } from 'vite-plugin-token-shaker';
import { functionsMixins } from 'vite-plugin-functions-mixins';

import { build as rolldownBuild } from 'rolldown';
import { globSync } from 'fs';
import { obfuscateProxyMarks } from './scripts/proxy-marks';
import { buildModels } from './scripts/models';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

// One codebase, two sites: `SIGMOID_VARIANT=strict` builds the locked-down one.
const strict = process.env.SIGMOID_VARIANT == 'strict';

// The /web/ service worker for sigmoid.web (scramjet routing). It must be a fixed, unhashed URL
// at the origin, so it is bundled separately: served from memory in dev, written to
// <outDir>/web/worker.js on build.
const SW_ENTRY = resolve(import.meta.dirname, 'src/runtime/web-sw.ts');
const SW_PATH = '/web/worker.js';
const bundleSw = async (minify: boolean) => {
  const out = await rolldownBuild({
    input: SW_ENTRY,
    platform: 'browser',
    write: false,
    output: { format: 'es', minify, codeSplitting: false },
  });
  return out.output[0].code;
};
const webServiceWorker = (): Plugin => {
  let outDir = 'dist';
  return {
    name: 'sigmoid-web-sw',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(SW_PATH, async (_req, res) => {
        res.setHeader('Content-Type', 'text/javascript');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(await bundleSw(false));
      });
    },
    async closeBundle() {
      await mkdir(resolve(outDir, 'web'), { recursive: true });
      await writeFile(resolve(outDir, 'web/worker.js'), await bundleSw(true));
      const result = await obfuscateProxyMarks(outDir);
      console.log(`[sigmoid] obfuscated proxy marks in ${result.files} output files`);
    },
  };
};

// The model list as `virtual:models`, fetched once per build (scripts/models.ts)
const modelList = (): Plugin => {
  let code: Promise<string> | undefined;
  return {
    name: 'sigmoid-models',
    resolveId: (id) => (id == 'virtual:models' ? '\0virtual:models' : undefined),
    load(id) {
      if (id != '\0virtual:models') return;
      return (code ||= buildModels().then((m) => `export default ${JSON.stringify(m)};`));
    },
  };
};

export default defineConfig(({ mode }) => {
  // monoserve reads env from the vite root (src/); keep .env at the repo root instead
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return {
    root: 'src',
    resolve: {
      alias: {
        // scramjet's package "exports" hide dist/, which the runtime needs as plain URLs
        '@scramjet-dist': resolve(
          import.meta.dirname,
          'node_modules/@mercuryworkshop/scramjet/dist',
        ),
      },
    },
    // the alias above points at plain files, not a package to pre-bundle
    optimizeDeps: { exclude: ['@scramjet-dist'] },
    build: {
      target: 'es2022',
      // keep runtime assets as real files (controller.inject.js is < 4 KB and would be inlined)
      assetsInlineLimit: (file: string) =>
        /scramjet|controller|libcurl/.test(file) ? false : undefined,
      rollupOptions: {
        input: globSync('src/*.html'),
      },
      outDir: strict ? '../dist-strict' : '../dist',
      emptyOutDir: true,
    },
    plugins: [
      svelte(),
      monoserve({
        monoserverURL: 'https://aw1nlzkxmd.fly.dev',
        rolldownInputOptions: { resolve: { alias: { '/lib': resolve(__dirname, 'src/lib') } } },
      }),
      tokenShaker({ verbose: false }),
      functionsMixins({ deps: ['m3-svelte'] }),
      webServiceWorker(),
      modelList(),
    ],
    define: {
      MONOIDENTITY_APP_ID: JSON.stringify('sigmoid'),
      SIGMOID_STRICT: JSON.stringify(strict),
      // pulsar server for sigmoid.fetch/web ("host:port" or a 4-hex nostr code); empty = the runtime's default
      SIGMOID_PULSAR: JSON.stringify(process.env.SIGMOID_PULSAR || ''),
    },
  };
});
