<script lang="ts">
  import { Button, Snackbar } from 'm3-svelte';
  import type { Component } from 'svelte';
  import { cloak, cloaked } from './lib/cloak';
  import './lib/tob64-polyfill';
  let { page: Page }: { page: Component } = $props();
</script>

<!-- First, so pages can show a snackbar while they set up -->
<Snackbar />
{#if SIGMOID_STRICT && !cloaked}
  <!-- Strict: nothing runs until it's inside an about:blank tab -->
  <div class="gate">
    <Button onclick={cloak}>Open in about:blank</Button>
  </div>
{:else}
  <Page />
{/if}

<style>
  .gate {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
  }
</style>
