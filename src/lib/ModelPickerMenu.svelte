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
    choosingSince = $bindable(),
    thinking = $bindable(),
    selectModel,
  }: {
    bottomRight?: boolean;
    modelsDisplayed: Array<{ model: Model; pareto: boolean }>;
    choosingSince: number | undefined;
    thinking: 'only' | 'exclude' | undefined;
    selectModel: (id: string) => void;
  } = $props();

  let showAll = $state(false);
  let showInfo = $state(false);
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
  <Button square label><input type="radio" value="only" bind:group={thinking} />Thinking</Button>
  <Button square label><input type="radio" value="exclude" bind:group={thinking} />Direct</Button>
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
          {model.thinking ? model.name.slice(0, -9) : model.name}
          {#if model.thinking}
            <span style:opacity="0.5">Thinking</span>
          {/if}
        </span>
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
    /* On a phone, whatever's left of the model list */
    max-width: calc(100dvw - 17rem);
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
  }
</style>
