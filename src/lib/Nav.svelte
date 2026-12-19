<script lang="ts">
  import { Icon, snackbar } from 'm3-svelte';
  import iconMore from '@ktibow/iconset-material-symbols/more-horiz';
  import iconClose from '@ktibow/iconset-material-symbols/close-rounded';
  import iconHide from '@ktibow/iconset-material-symbols/tab-inactive-rounded';
  import { listApps, deleteApp, saveApp, getApp } from './apps';
  import { cloak, cloaked } from './cloak';

  let { inline = false }: { inline?: boolean } = $props();

  const pathname = window.location.pathname;

  // Opens while hovered, or stays open after a click (for touch)
  let hovering = $state(false);
  let pinned = $state(false);
  let focused = $state(false);
  let open = $derived(hovering || pinned || focused);
  let root: HTMLElement | undefined = $state();
  let leaveTimer: ReturnType<typeof setTimeout> | undefined;

  let apps = $derived(open ? listApps() : []);
  let code = $state('');

  const enter = () => {
    clearTimeout(leaveTimer);
    hovering = true;
  };
  const leave = () => {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => (hovering = false), 250);
  };

  const remove = (id: string) => {
    const app = getApp(id);
    if (!app) return;
    deleteApp(id);
    snackbar(`Deleted "${app.title}"`, { Undo: () => saveApp(id, app) });
  };

  // One box: empty makes a new app, four digits load someone else's
  let digits = $derived(code.trim());
  const go = () => {
    if (!digits) location.href = '/code';
    else if (/^\d{4}$/.test(digits)) location.href = `/code?join=${digits}`;
  };
</script>

<svelte:window
  onpointerdown={(e) => pinned && !root?.contains(e.target as Node) && (pinned = false)}
  onkeydown={(e) => {
    if (e.key == 'Escape') {
      pinned = hovering = focused = false;
    }
  }}
/>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="nav-root"
  class:inline
  bind:this={root}
  onpointerenter={(e) => e.pointerType == 'mouse' && enter()}
  onpointerleave={(e) => e.pointerType == 'mouse' && leave()}
  onfocusin={() => (focused = true)}
  onfocusout={(e) => !root?.contains(e.relatedTarget as Node) && (focused = false)}
>
  {#snippet logo()}
    <a href="/" class="logo" class:active={pathname == '/'} title="Chat">
      <svg width="1rem" height="1rem" viewBox="0 0 24 24">
        <path
          d="M2.5 19.5h2.5C11 19.5 13 4.5 19 4.5h2.5"
          fill="none"
          stroke="currentColor"
          stroke-width="3"
          stroke-linecap="round"
        />
      </svg>
    </a>
  {/snippet}
  <nav class="nav">
    {@render logo()}
    <button title="Apps" aria-expanded={open} onclick={() => (pinned = !pinned)}>
      <Icon icon={iconMore} size={20} />
    </button>
  </nav>
  {#if open}
    <!-- Grows out of the trigger and covers it; the bottom row sits where the trigger was -->
    <div class="panel">
      {#if apps.length}
        <div class="gallery">
          {#each apps as app (app.id)}
            <div class="tile">
              <a href="/code#{app.id}" title="Edit {app.title}">
                <div class="thumb">
                  <iframe
                    srcdoc={app.html}
                    sandbox=""
                    loading="lazy"
                    tabindex="-1"
                    title={app.title}
                  ></iframe>
                </div>
                <span class="title">{app.title}</span>
              </a>
              <button class="m3-layer delete" title="Delete" onclick={() => remove(app.id)}>
                <Icon icon={iconClose} size={18} />
              </button>
            </div>
          {/each}
        </div>
      {:else}
        <p class="empty">No apps yet</p>
      {/if}
      <form
        class="row"
        onsubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        {@render logo()}
        <input
          id="nav-code"
          aria-label="Code to load"
          bind:value={code}
          inputmode="numeric"
          autocomplete="off"
          maxlength="4"
          placeholder="Code"
        />
        <button class="m3-layer go" disabled={Boolean(digits) && !/^\d{4}$/.test(digits)}>
          {digits ? 'Load' : 'New'}
        </button>
        {#if SIGMOID_STRICT && !cloaked}
          <button type="button" class="m3-layer hide" title="Open in about:blank" onclick={cloak}>
            <Icon icon={iconHide} size={20} />
          </button>
        {/if}
      </form>
    </div>
  {/if}
</div>

<style>
  .nav-root {
    position: fixed;
    bottom: 0.5rem;
    left: 0.5rem;
    z-index: 3;
    &.inline {
      position: relative;
      bottom: auto;
      left: auto;
      align-self: center;
      margin-inline: 0.5rem;
    }
  }
  .nav {
    display: flex;
    height: 3rem;
    padding-inline: 0.75rem 0.5rem;
    gap: 0.25rem;
    background-color: --translucent(var(--m3c-surface-container-lowest), 0.5);
    border-radius: var(--m3-shape-full);
    color: var(--m3c-on-surface-variant);
    > button {
      display: flex;
      align-items: center;
    }
  }
  .logo {
    display: flex;
    align-items: center;
    color: var(--m3c-on-surface-variant);
    transition: color var(--m3-easing-fast);
    &:hover,
    &.active {
      color: var(--m3c-primary);
    }
  }

  .panel {
    position: absolute;
    bottom: 0;
    left: 0;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: min(25rem, calc(100dvw - 1rem));
    box-sizing: border-box;
    max-height: min(36rem, calc(100dvh - 1rem));
    padding: 1rem 0.5rem 0 0.75rem;
    background-color: var(--m3c-surface-container);
    border-radius: 1.5rem;
    box-shadow: var(--m3-elevation-2);
    color: var(--m3c-on-surface);
    animation: grow var(--m3-easing-spatial);
  }
  /* From the trigger's pill to the whole panel */
  @keyframes grow {
    from {
      clip-path: inset(calc(100% - 3rem) calc(100% - 4.5rem) 0 0 round 1.5rem);
    }
    to {
      clip-path: inset(0 round 1.5rem);
    }
  }
  .gallery {
    display: grid;
    grid-template-columns: repeat(auto-fill, 11.25rem);
    justify-content: space-between;
    gap: 0.75rem;
    padding-inline-end: 0.25rem;
    overflow-y: auto;
    min-height: 0;
  }
  .tile {
    position: relative;
    > a {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    &:not(:hover) .delete {
      opacity: 0;
    }
  }
  .thumb {
    /* A 1000x625 page shown at 18% */
    width: 11.25rem;
    height: 7rem;
    overflow: hidden;
    border-radius: var(--m3-shape-medium);
    background-color: var(--m3c-surface-container-lowest);
    outline: solid 1px var(--m3c-outline-variant);
    > iframe {
      width: 1000px;
      height: 625px;
      border: none;
      transform-origin: 0 0;
      transform: scale(0.18);
      pointer-events: none;
    }
  }
  .tile:hover .thumb {
    outline-color: var(--m3c-primary);
  }
  .title {
    @apply --m3-body-small;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .delete {
    position: absolute;
    top: 0.25rem;
    right: 0.25rem;
    display: flex;
    padding: 0.25rem;
    border-radius: var(--m3-shape-full);
    background-color: var(--m3c-surface-container-high);
    color: var(--m3c-on-surface-variant);
    transition: opacity var(--m3-easing-fast);
  }
  .empty {
    color: var(--m3c-on-surface-variant);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    height: 3rem;
    flex-shrink: 0;
    > .logo {
      margin-inline-end: auto;
    }
    > input {
      width: 5rem;
      height: 2.25rem;
      padding-inline: 0.5rem;
      border-radius: var(--m3-shape-full);
      background-color: var(--m3c-surface-container-highest);
      text-align: center;
      letter-spacing: 0.1em;
      font-variant-numeric: tabular-nums;
    }
  }
  .go {
    @apply --m3-label-large;
    min-width: 4rem;
    height: 2.25rem;
    padding-inline: 0.75rem;
    border-radius: var(--m3-shape-full);
    background-color: var(--m3c-primary);
    color: var(--m3c-on-primary);
    &:disabled {
      background-color: --translucent(var(--m3c-on-surface), 0.12);
      color: --translucent(var(--m3c-on-surface), 0.38);
    }
  }
  .hide {
    display: flex;
    padding: 0.5rem;
    border-radius: var(--m3-shape-full);
    color: var(--m3c-on-surface-variant);
  }
</style>
