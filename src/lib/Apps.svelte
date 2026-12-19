<script lang="ts">
  import { Icon, snackbar } from 'm3-svelte';
  import iconClose from '@ktibow/iconset-material-symbols/close-rounded';
  import { listApps, deleteApp, getApp, userdata } from './apps';

  let apps = $derived(listApps());

  const remove = (id: string) => {
    const app = getApp(id);
    if (!app) return;
    deleteApp(id);
    // Undo puts it back as it was, in its old place
    snackbar(`Deleted "${app.title}"`, { Undo: () => (userdata[`apps/${id}`] = app) });
  };
</script>

{#if apps.length}
  <div class="gallery">
    {#each apps as app (app.id)}
      <div class="tile">
        <a href="/code#{app.id}" title={app.title}>
          <div class="thumb">
            <iframe srcdoc={app.html} sandbox="" loading="lazy" tabindex="-1" title={app.title}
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
{/if}

<style>
  .gallery {
    /* Thumbnails are a 1000x625 page scaled down */
    --w: 11.25rem;
    --scale: 0.18;
    @media (width < 30rem) {
      --w: 10rem;
      --scale: 0.16;
    }
    display: grid;
    grid-template-columns: repeat(auto-fit, var(--w));
    justify-content: center;
    gap: 1rem 0.75rem;
  }
  .tile {
    position: relative;
    > a {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    @media (hover: hover) {
      &:not(:hover, :focus-within) .delete {
        opacity: 0;
      }
    }
  }
  .thumb {
    width: var(--w);
    aspect-ratio: 1000 / 625;
    overflow: hidden;
    border-radius: var(--m3-shape-medium);
    background-color: var(--m3c-surface-container-lowest);
    outline: solid 1px var(--m3c-outline-variant);
    > iframe {
      width: 1000px;
      height: 625px;
      border: none;
      transform-origin: 0 0;
      transform: scale(var(--scale));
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
    color: var(--m3c-on-surface-variant);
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
</style>
