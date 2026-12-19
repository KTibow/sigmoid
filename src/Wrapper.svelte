<script lang="ts">
  import { Snackbar } from 'm3-svelte';
  import type { Component } from 'svelte';
  import './lib/tob64-polyfill';
  let { page: Page }: { page: Component } = $props();
</script>

<Page />
<Snackbar />
