import { defineConfig, loadEnv } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { monoserve } from 'monoserve/plugin';
import { tokenShaker } from 'vite-plugin-token-shaker';
import { functionsMixins } from 'vite-plugin-functions-mixins';

import { globSync } from 'fs';
import { resolve } from 'node:path';

// One codebase, two sites: `SIGMOID_VARIANT=strict` builds the locked-down one.
const strict = process.env.SIGMOID_VARIANT == 'strict';

export default defineConfig(({ mode }) => {
  // monoserve reads env from the vite root (src/); keep .env at the repo root instead
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return {
    root: 'src',
    build: {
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
    ],
    define: {
      MONOIDENTITY_APP_ID: JSON.stringify('sigmoid'),
      SIGMOID_STRICT: JSON.stringify(strict),
    },
  };
});
