<script lang="ts">
  import { getStorage } from 'monoidentity';
  import { untrack } from 'svelte';
  import type { Message } from '../types';

  type Conversation = { title: string; messages: Message[] };

  let { messages = $bindable(), generating }: { messages: Message[]; generating: boolean } =
    $props();

  const userdata = getStorage('userdata');
  const newId = () => Date.now().toString(36);
  let chatId = $state(newId());

  const MAX_SIZE = 1024 * 1024;
  /** Over 1MB of chats: drop big old ones first */
  const prune = () => {
    const entries = Object.entries(userdata)
      .filter(([k]) => k.startsWith('chats/'))
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([k, v]) => ({ k, size: JSON.stringify(v).length }));
    let size = entries.reduce((sum, e) => sum + e.size, 0);
    for (let i = entries.length - 1; i >= 0 && size > MAX_SIZE; i--) {
      if (entries[i].size > (MAX_SIZE / 8) * 0.95 ** i) {
        delete userdata[entries[i].k];
        size -= entries[i].size;
      }
    }
  };

  const save = (snapshot: Message[]) => {
    // Images aren't kept (too big); half-loaded attachments aren't either
    const kept = snapshot
      .filter((m) => !('image' in m) && !('attachment' in m && m.attachment.text == '[loading]'))
      .map((m) => (m.role == 'assistant' ? { ...m, pending: undefined } : m));
    if (!kept.length) return;
    const first = kept.find((m) => m.role == 'user' && !('attachment' in m));
    const title = (first?.role == 'user' && first.content?.slice(0, 50)) || 'Conversation';
    userdata[`chats/${chatId}`] = { title, messages: kept } satisfies Conversation;
    prune();
  };

  $effect(() => {
    const snapshot = $state.snapshot(messages) as Message[];
    untrack(() => save(snapshot));
  });
  $effect(() => {
    if (!generating) untrack(() => userdata.sync?.(`chats/${chatId}`));
  });

  let chats = $derived(
    Object.entries(userdata)
      .filter(([k]) => k.startsWith('chats/'))
      .map(([k, v]) => [k.slice('chats/'.length), v as Conversation] as const)
      .sort((a, b) => b[0].localeCompare(a[0])),
  );
</script>

<div class="chats">
  <span>Chats</span>
  <div class="menu">
    <button
      class="m3-layer"
      onclick={() => {
        chatId = newId();
        messages = [];
      }}
    >
      New chat
    </button>
    {#each chats as [id, chat] (id)}
      <button
        class="m3-layer"
        class:current={id == chatId}
        onclick={() => {
          chatId = id;
          messages = chat.messages;
        }}
      >
        {chat.title}
      </button>
    {/each}
  </div>
</div>

<style>
  .chats {
    position: fixed;
    top: 0;
    left: 0;
    padding: 0.5rem;
    z-index: 1;
  }
  .chats > span {
    display: flex;
    align-items: center;
    user-select: none;
    height: 3rem;
    padding-inline: 1rem;
    border-radius: var(--m3-shape-full);
    background-color: var(--m3c-secondary-container);
    color: var(--m3c-on-secondary-container);
    transition: var(--m3-easing-fast);
  }
  .chats:hover > span {
    background-color: transparent;
    color: transparent;
  }
  .menu {
    display: flex;
    flex-direction: column;
    position: absolute;
    top: 0.5rem;
    left: 0.5rem;
    max-height: calc(100dvh - 4.5rem);
    max-width: min(24rem, calc(100dvw - 1rem));
    overflow: auto;
    gap: 0.25rem;
    white-space: nowrap;
    transition: opacity 200ms;
  }
  .chats:not(:hover) > .menu {
    opacity: 0;
    visibility: hidden;
  }
  button {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    height: 3rem;
    padding-inline: 0.5rem;
    border-radius: 0.5rem;
    overflow: hidden;
    text-overflow: ellipsis;
    background-color: var(--m3c-surface-container-high);
    color: var(--m3c-on-surface);
    &.current {
      background-color: var(--m3c-secondary-container);
      color: var(--m3c-on-secondary-container);
    }
  }
</style>
