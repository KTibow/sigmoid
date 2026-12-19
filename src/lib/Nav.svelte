<script lang="ts">
  // Home and Code, as in cosine: a pill in the corner, or bare inside a bottom bar
  let { inline = false }: { inline?: boolean } = $props();

  const pathname = window.location.pathname;
</script>

<nav class:inline>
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
  <a href="/code" class:active={pathname == '/code'} title="Code">
    <svg width="1rem" height="1rem" viewBox="0 0 24 24" fill="currentColor">
      <path
        d="M3.2 20c-.6 0-1.1-.6-1.2-1.1 0-.6.3-1 .4-1.6.7-2.9 1.1-5.9 2-8.8.2-.5.3-1.2.8-1.5.5-.2 1-.2 1.4 0 .5.4.4 1 .2 1.6-.5 1.7-1 3.5-1.3 5.2l-1 4c2.6 0 5.2.3 7.8.4l2.5-.1c.5 0 1 .1 1.1.7 0 .6-.4 1.1-1 1.3-1 .5-2.3.4-3.5.4L4 20zM20.8 4c.6 0 1.1.5 1.2 1.1 0 .5-.3 1-.4 1.6-.6 2.6-1 5.2-1.7 7.8-.2.7-.4 1.5-.8 2.2-.3.5-.9.5-1.3.4-.6-.1-.8-.7-.7-1.2.1-.9.4-1.7.6-2.5l1.8-7.1c-2.8 0-5.6-.4-8.4-.5-.8 0-1.6.2-2.4 0-.6 0-.8-.7-.5-1.2.3-.6 1-.9 1.7-1 1.2-.2 2.4 0 3.6 0 2 0 4 .3 6 .4z"
      />
    </svg>
  </a>
</nav>

<style>
  nav {
    display: flex;
    height: 3rem;
    flex-shrink: 0;
    &:not(:hover) {
      color: var(--m3c-on-surface-variant);
    }
    transition: color var(--m3-easing-fast);
    &:not(.inline) {
      position: fixed;
      bottom: 0.5rem;
      left: 0.5rem;
      z-index: 3;
      background-color: --translucent(var(--m3c-surface-container-lowest), 0.5);
      border-radius: var(--m3-shape-full);
    }
    &.inline {
      height: 4rem;
      align-self: flex-end;
    }
  }
  a {
    display: flex;
    align-items: center;
    padding-inline: 0.25rem;
    transition: color var(--m3-easing-fast);
    &:first-child {
      padding-inline-start: 0.75rem;
    }
    &:last-child {
      padding-inline-end: 0.75rem;
    }
    &:hover,
    &.active {
      color: var(--m3c-primary);
    }
  }
</style>
