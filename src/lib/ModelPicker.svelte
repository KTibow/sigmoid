<script lang="ts">
  import { Icon, Switch } from 'm3-svelte';
  import iconInfo from '@ktibow/iconset-material-symbols/info-outline-rounded';
  import { catalog, loadModels, prefs, allowed, shortList, currentModel } from './ai/models.svelte';
  import { EXPENSIVE, priceTier, type Model } from './ai/catalog';

  let { needsVision = false, inline = false }: { needsVision?: boolean; inline?: boolean } =
    $props();

  loadModels();

  let open = $state(false);
  let showAll = $state(false);
  let showInfo = $state(false);
  let root: HTMLElement | undefined = $state();

  let model = $derived(catalog.list && currentModel());
  let models = $derived(
    catalog.list ? allowed(catalog.list.models, prefs.expensive) : ([] as Model[]),
  );
  let short = $derived(shortList(models));
  let listed = $derived.by(() => {
    if (showAll) return [...models].sort((a, b) => a.name.localeCompare(b.name));
    // Keep the chosen model visible even if it isn't on the short list
    return model && !short.includes(model) ? [model, ...short] : short;
  });

  const choose = (m: Model) => {
    prefs.model = m.id;
    open = false;
  };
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

<svelte:window
  onpointerdown={(e) => open && !root?.contains(e.target as Node) && (open = false)}
  onkeydown={(e) => e.key == 'Escape' && (open = false)}
/>

<div class="picker" class:inline bind:this={root}>
  {#if open}
    <div class="panel">
      <div class="list">
        {#each listed as m (m.id)}
          <button class="m3-layer row" class:selected={m == model} onclick={() => choose(m)}>
            <span class="name">
              {m.name}
              {#if m.vendor}<span class="vendor">{m.vendor}</span>{/if}
            </span>
            <span class="meta">
              {#if needsVision && !m.vision}<span title="Can't see images">no images</span>{/if}
              {#if m.speed}<span title="Typical output speed">
                  {Math.round(m.speed)} tok/s
                </span>{/if}
              {#if priceTier(m)}<span class="tier" title="Price">{priceTier(m)}</span>{/if}
            </span>
          </button>
        {/each}
        {#if models.length > short.length}
          <button class="m3-layer show-all" onclick={() => (showAll = !showAll)}>
            {showAll ? 'Show fewer' : `Show all ${models.length}`}
          </button>
        {/if}
      </div>
      <div class="footer">
        {#if SIGMOID_STRICT}
          <span class="note">GLM models only on this site</span>
        {:else}
          <label class="expensive">
            <Switch bind:checked={() => prefs.expensive, (v) => (prefs.expensive = v)} />
            Expensive
          </label>
        {/if}
        <button
          class="m3-layer info-button"
          title="About these models"
          aria-expanded={showInfo}
          onclick={() => (showInfo = !showInfo)}
        >
          <Icon icon={iconInfo} />
        </button>
      </div>
      {#if showInfo}
        <div class="info">
          <p>
            {#if SIGMOID_STRICT}
              Free access via Hack Club. This site only offers the low-cost GLM models.
            {:else}
              Free access via Hack Club. When Hack Club is down, Claude models fall back to
              Anthropic. "Expensive" shows models over ${EXPENSIVE} per 1M output tokens.
            {/if}
          </p>
          <p>
            To protect sigmoid, your messages and the model you picked are logged to the owner's
            Discord. You can verify this by looking at its source.
          </p>
        </div>
      {/if}
    </div>
  {/if}
  <button class="chooser" onclick={() => (open = !open)} aria-expanded={open}>
    <span>{label(model)}</span>
  </button>
</div>

<style>
  .picker {
    position: fixed;
    bottom: 0;
    right: 0;
    z-index: 2;
    &.inline {
      position: relative;
    }
  }
  .chooser {
    padding: 0.5rem;
    > span {
      display: flex;
      padding: 0.5rem;
      border-radius: 0.5rem;
      outline: solid 1px var(--m3c-outline-variant);
      color: var(--m3c-on-surface-variant);
      white-space: nowrap;
      transition: var(--m3-easing-fast);
    }
    &:hover > span {
      outline-color: var(--m3c-outline);
    }
  }
  .panel {
    position: absolute;
    bottom: 100%;
    right: 0.5rem;
    display: flex;
    flex-direction: column;
    width: min(24rem, calc(100dvw - 1rem));
    max-height: min(32rem, calc(100dvh - 5rem));
    background-color: var(--m3c-surface-container);
    border-radius: var(--m3-shape-large);
    box-shadow: var(--m3-elevation-2);
    overflow: hidden;
  }
  .list {
    display: flex;
    flex-direction: column;
    overflow: auto;
    padding: 0.25rem;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.75rem;
    padding-inline: 0.75rem;
    border-radius: var(--m3-shape-medium);
    text-align: start;
    &.selected {
      background-color: var(--m3c-secondary-container);
      color: var(--m3c-on-secondary-container);
    }
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .vendor,
  .meta {
    @apply --m3-label-medium;
    color: var(--m3c-on-surface-variant);
  }
  .vendor {
    margin-inline-start: 0.25rem;
  }
  .meta {
    display: flex;
    gap: 0.5rem;
    white-space: nowrap;
  }
  .tier {
    color: var(--m3c-primary);
    min-width: 2.25rem;
    text-align: end;
  }
  .show-all {
    @apply --m3-label-large;
    min-height: 2.5rem;
    border-radius: var(--m3-shape-medium);
    color: var(--m3c-primary);
  }
  .footer {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.5rem 0.5rem 1rem;
    border-top: solid 1px var(--m3c-outline-variant);
  }
  .expensive {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex: 1;
  }
  .note {
    flex: 1;
    color: var(--m3c-on-surface-variant);
  }
  .info-button {
    display: flex;
    padding: 0.5rem;
    border-radius: var(--m3-shape-full);
    color: var(--m3c-on-surface-variant);
    margin-inline-start: auto;
  }
  .info {
    @apply --m3-body-medium;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0 1rem 1rem;
    color: var(--m3c-on-surface-variant);
  }
</style>
