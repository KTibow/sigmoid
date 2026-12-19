<script lang="ts">
  // Ported from cosine's ModelPicker, on sigmoid's Hack Club and Anthropic endpoints
  import {
    catalog,
    loadModels,
    prefs,
    allowed,
    rank,
    currentModel,
    type Needs,
  } from './ai/models.svelte';
  import type { Model } from './ai/catalog';
  import ModelPickerMenu from './ModelPickerMenu.svelte';

  let {
    minContext = 0,
    useImageInput = false,
    inline = false,
  }: Needs & { inline?: boolean } = $props();

  loadModels();

  let choosingSince: number | undefined = $state();
  let thinking: 'only' | 'exclude' | undefined = $state();

  let needs = $derived({ minContext, useImageInput });
  let model = $derived(catalog.list && currentModel(needs));
  let modelsDisplayed = $derived(
    rank(
      (catalog.list ? allowed(catalog.list.models, prefs.expensive, needs) : []).filter(
        (m) => thinking == undefined || m.thinking == (thinking == 'only'),
      ),
    ),
  );

  const label = (m?: Model) =>
    m
      ? m.name
      : catalog.error
        ? 'Models unavailable'
        : catalog.list
          ? catalog.list.hackclub
            ? 'No models'
            : 'Hack Club is down'
          : 'Loading';
</script>

<div class="controls picker" class:inline style:opacity={choosingSince ? 0 : undefined}>
  <button
    class="chooser"
    onpointerdown={() => {
      choosingSince = Date.now();
    }}
    onkeydown={(e) => {
      if (e.key == 'Enter' || e.key == ' ') choosingSince = Date.now() - 1000;
    }}
  >
    <span>{label(model)}</span>
  </button>
</div>
{#if choosingSince}
  <ModelPickerMenu
    bottomRight
    {modelsDisplayed}
    bind:thinking
    selectModel={(id) => (prefs.model = id)}
    bind:choosingSince
  />
{/if}

<style>
  .controls {
    position: fixed;
    bottom: 0;
    right: 0;
    display: flex;
    z-index: 2;
    &.inline {
      position: relative;
    }
  }
  .chooser {
    padding-block: 0.5rem;
    padding-inline: 0.5rem;
  }
  span {
    display: flex;
    padding-block: 0.5rem;
    padding-inline: 0.5rem;
    border-radius: 0.5rem;
    outline: solid 1px var(--m3c-outline-variant);
    color: var(--m3c-on-surface-variant);
    white-space: nowrap;
    transition: var(--m3-easing-fast);
  }
  .chooser:hover span {
    outline-color: var(--m3c-outline);
  }
</style>
