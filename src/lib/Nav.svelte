<script lang="ts">
  const pathname = window.location.pathname;
</script>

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
</nav>

<style>
  .nav {
    display: flex;
    height: 3rem;
    background-color: --translucent(var(--m3c-surface-container-lowest), 0.5);
    &:not(:hover) {
      color: var(--m3c-on-surface-variant);
    }
    border-radius: var(--m3-shape-full);
    position: fixed;
    bottom: 0.5rem;
    left: 0.5rem;
    z-index: 2;
    transition: color var(--m3-easing-fast);
  }
  a {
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
  }
  a:hover,
  a.active {
    color: var(--m3c-primary);
  }
</style>
