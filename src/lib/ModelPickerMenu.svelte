<script lang="ts">
  // Ported from cosine's ModelPickerMenu: press the chooser, release on a model (or click twice)
  import { Button, Icon, easeEmphasized } from 'm3-svelte';
  import { slide } from 'svelte/transition';
  import iconInfo from '@ktibow/iconset-material-symbols/info-outline-rounded';
  import { prefs } from './ai/models.svelte';
  import type { Model } from './ai/catalog';

  let {
    bottomRight = false,
    modelsDisplayed,
    needsVision = false,
    choosingSince = $bindable(),
    selectModel,
  }: {
    bottomRight?: boolean;
    modelsDisplayed: Array<{ model: Model; pareto: boolean }>;
    needsVision?: boolean;
    choosingSince: number | undefined;
    selectModel: (id: string) => void;
  } = $props();

  let showAll = $state(false);
  let showInfo = $state(false);

  // Vendor names only where two models share a name
  let clashes = $derived.by(() => {
    const seen = new Set<string>();
    const twice = new Set<string>();
    for (const { model } of modelsDisplayed) (seen.has(model.name) ? twice : seen).add(model.name);
    return twice;
  });
</script>

<svelte:window
  onpointerup={(e) => {
    const delayIfSmall = (action: () => void) => {
      if (innerWidth < 40 * 16) {
        setTimeout(action, 10);
      } else {
        action();
      }
    };
    const target = e.target as HTMLElement;
    if (choosingSince && Date.now() - choosingSince > 333) {
      const label = target.closest('label');
      if (label?.classList.contains('m3-container')) return;
      const button = target.closest('button');
      const newModel = button?.dataset.model;
      if (newModel) {
        selectModel(newModel);
      }

      delayIfSmall(() => (choosingSince = undefined));
    }
  }}
  onkeydown={(e) => e.key == 'Escape' && (choosingSince = undefined)}
/>
<div
  class="popup popup-filters"
  class:bottomRight
  transition:slide={{ duration: 500, easing: easeEmphasized }}
>
  <Button square label><input type="checkbox" bind:checked={showAll} />Show all</Button>
  <div class="gap"></div>
  {#if !SIGMOID_STRICT}
    <Button square label>
      <input type="checkbox" bind:checked={() => prefs.expensive, (v) => (prefs.expensive = v)} />
      Expensive
    </Button>
  {/if}
  <Button square label iconType="full" title="About these models">
    <input type="checkbox" bind:checked={showInfo} />
    <Icon icon={iconInfo} />
  </Button>
  {#if showInfo}
    <p class="info">
      {#if SIGMOID_STRICT}
        Free via Hack Club, GLM only<br />Messages are logged
      {:else}
        Free via Hack Club, falls back to Anthropic<br />Messages are logged
      {/if}
    </p>
  {/if}
</div>
<div
  class="popup popup-models"
  class:bottomRight
  transition:slide={{ duration: 500, easing: easeEmphasized }}
>
  {#each modelsDisplayed as { model, pareto } (model.id)}
    {@const hidden = !showAll && !pareto}
    {#if !hidden}
      <button
        class="model m3-layer"
        class:non-pareto={!pareto}
        data-model={model.id}
        onclick={(e) => {
          // Keyboard
          if (e.detail == 0) {
            selectModel(model.id);
            choosingSince = undefined;
          }
        }}
        style:--score="{Math.min(100, Math.max(0, ((model.score ?? 0) - 135) * 2.5))}%"
      >
        <span>
          {model.name}
          {#if clashes.has(model.name)}
            <span style:opacity="0.5">{model.vendor}</span>
          {/if}
        </span>
        {#if needsVision && !model.vision}
          <span class="badge">No images</span>
        {/if}
      </button>
    {/if}
  {/each}
</div>

<style>
  .popup {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    z-index: 3;
  }
  .popup-filters {
    > input {
      position: absolute;
      pointer-events: none;
      opacity: 0;
    }
    > .gap {
      height: 2rem;
    }
    &.bottomRight {
      flex-direction: column-reverse;
      align-items: end;
      position: fixed;
      bottom: 0.5rem;
      right: 16rem;
    }
  }
  .info {
    @apply --m3-body-small;
    width: 11rem;
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
    background-color: var(--m3c-surface-container-high);
    color: var(--m3c-on-surface-variant);
  }
  .popup-models {
    width: 15rem;
    overflow: auto;
    /* so dimmed rows don't show what's behind */
    background-color: var(--m3c-surface);
    &.bottomRight {
      flex-direction: column-reverse;
      position: fixed;
      bottom: 0.5rem;
      right: 0.5rem;
      max-height: calc(100dvh - 1rem);
    }
  }
  .model {
    display: flex;
    align-items: center;
    text-align: start;
    min-height: 3rem;
    padding-inline: 0.5rem;
    border-radius: 0.5rem;

    overflow: hidden;

    background-color: color-mix(
      in oklab,
      var(--m3c-secondary-container) var(--score),
      var(--m3c-surface-container-low)
    );
    color: color-mix(
      in oklab,
      var(--m3c-on-secondary-container) var(--score),
      var(--m3c-on-surface-variant)
    );
    transition:
      background-color var(--m3-easing-slow),
      color var(--m3-easing-slow);

    &.non-pareto {
      opacity: 0.5;
      min-height: 2rem;
    }

    .badge {
      display: flex;
      height: 1.5rem;
      padding-inline: 0.25rem;
      align-items: center;
      margin-left: auto;
      flex-shrink: 0;
      @apply --m3-label-small;
      opacity: 0.7;
    }
  }
</style>
