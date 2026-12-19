<script lang="ts">
  import { Icon, snackbar } from 'm3-svelte';
  import iconAdd from '@ktibow/iconset-material-symbols/add-rounded';
  import iconApps from '@ktibow/iconset-material-symbols/apps';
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

  const load = () => {
    if (/^\d{4}$/.test(code)) location.href = `/code?join=${code}`;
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
  {#if open}
    <div class="panel-space">
      <div class="panel">
        <div class="head">
          <span class="label">Your apps</span>
          <a class="m3-layer new" href="/code"><Icon icon={iconAdd} />New app</a>
        </div>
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
          <p class="empty">Apps you make show up here.</p>
        {/if}
        <form
          class="load"
          onsubmit={(e) => {
            e.preventDefault();
            load();
          }}
        >
          <label for="nav-code">Load someone else's</label>
          <input
            id="nav-code"
            bind:value={code}
            inputmode="numeric"
            autocomplete="off"
            maxlength="4"
            placeholder="0000"
          />
          <button class="m3-layer go" disabled={!/^\d{4}$/.test(code)}>Load</button>
        </form>
      </div>
    </div>
  {/if}
  <nav class="nav">
    <a href="/" class:active={pathname == '/'} title="Chat">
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
    <a href="/code" class:active={pathname == '/code'} title="Make an app">
      <svg width="1rem" height="1rem" viewBox="0 0 24 24" fill="currentColor">
        <path d="M8.6 17.4 3.2 12l5.4-5.4L10 8l-4 4 4 4zm6.8 0L14 16l4-4-4-4 1.4-1.4 5.4 5.4z" />
      </svg>
    </a>
    <button title="Your apps" class:active={open} onclick={() => (pinned = !pinned)}>
      <Icon icon={iconApps} size={16} />
    </button>
    {#if SIGMOID_STRICT && !cloaked}
      <button title="Reopen in an about:blank tab" onclick={cloak}>
        <Icon icon={iconHide} size={16} />
      </button>
    {/if}
  </nav>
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
    background-color: --translucent(var(--m3c-surface-container-lowest), 0.5);
    border-radius: var(--m3-shape-full);
    color: var(--m3c-on-surface-variant);
  }
  .nav > :is(a, button) {
    display: flex;
    align-items: center;
    padding-inline: 0.25rem;
    &:first-child {
      padding-inline-start: 0.75rem;
    }
    &:last-child {
      padding-inline-end: 0.75rem;
    }
    transition: color var(--m3-easing-fast);
    &:hover,
    &.active {
      color: var(--m3c-primary);
    }
  }

  /* The space between the pill and the panel still counts as hovering */
  .panel-space {
    position: absolute;
    bottom: 100%;
    left: 0;
    padding-bottom: 0.5rem;
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: min(26rem, calc(100dvw - 1rem));
    box-sizing: border-box;
    max-height: min(36rem, calc(100dvh - 5rem));
    padding: 1rem;
    background-color: var(--m3c-surface-container);
    border-radius: var(--m3-shape-large);
    box-shadow: var(--m3-elevation-2);
  }
  .head {
    display: flex;
    align-items: center;
  }
  .label {
    @apply --m3-title-small;
    flex: 1;
  }
  .new {
    @apply --m3-label-large;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    height: 2.25rem;
    padding-inline: 0.5rem 0.75rem;
    border-radius: var(--m3-shape-full);
    color: var(--m3c-primary);
  }
  .gallery {
    display: grid;
    grid-template-columns: repeat(auto-fill, 11.25rem);
    justify-content: space-between;
    gap: 0.75rem;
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
  .load {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    > label {
      flex: 1;
      color: var(--m3c-on-surface-variant);
    }
    > input {
      width: 4.5rem;
      height: 2.25rem;
      padding-inline: 0.5rem;
      border-radius: var(--m3-shape-small);
      background-color: var(--m3c-surface-container-highest);
      text-align: center;
      letter-spacing: 0.2em;
      font-variant-numeric: tabular-nums;
    }
  }
  .go {
    @apply --m3-label-large;
    height: 2.25rem;
    padding-inline: 0.75rem;
    border-radius: var(--m3-shape-full);
    color: var(--m3c-primary);
    &:disabled {
      color: var(--m3c-on-surface-variant);
      opacity: 0.5;
    }
  }
</style>
