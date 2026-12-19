<script lang="ts">
  import iconExpand from '@ktibow/iconset-material-symbols/expand-all-rounded';
  import iconCopy from '@ktibow/iconset-material-symbols/content-copy-outline-rounded';
  import { easeEmphasizedDecel, Icon } from 'm3-svelte';
  import { slide } from 'svelte/transition';
  import type { Message } from '../types';
  import MFormat from '../MFormat.svelte';
  import MFormatLightweight from '../MFormatLightweight.svelte';
  import TextLoader from '../TextLoader.svelte';

  let { message, autoScroll }: { message: Message; autoScroll: boolean } = $props();

  let expanded = $state(false);

  const copyRich = async (text: string, e: MouseEvent) => {
    const html =
      (e.currentTarget as HTMLElement).closest('.assistant')?.querySelector('.formatted')
        ?.innerHTML || '';
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ]);
    } catch {
      await navigator.clipboard.writeText(text);
    }
  };

  const scrollIn = (node: HTMLElement, enabled: boolean) => {
    if (enabled) node.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  /** The last bold phrase in the reasoning, shown as a status while thinking */
  const status = (reasoning: string) => [...reasoning.matchAll(/\*\*(.+?)\*\*/g)].at(-1)?.[1];
</script>

{#snippet copyButton(onclick: (e: MouseEvent) => void)}
  <button class="copy-button m3-layer" {onclick} title="Copy">
    <Icon icon={iconCopy} />
  </button>
{/snippet}

{#if message.role == 'user' && 'image' in message}
  <img
    class="user-image"
    src={message.image}
    alt="From you"
    in:slide|global={{ duration: 500, easing: easeEmphasizedDecel }}
  />
{:else if message.role == 'user' && 'attachment' in message}
  {@const { text, source } = message.attachment}
  {#if expanded}
    <div class="attachment-expanded">
      <p class="content">{text}</p>
      <button class="m3-layer" onclick={() => (expanded = false)}>Collapse</button>
    </div>
  {:else}
    <div
      class="attachment"
      class:loading={text == '[loading]'}
      in:slide|global={{ duration: 500, easing: easeEmphasizedDecel }}
    >
      <p class="title">
        <span class="source">{source.replace(/^www\./, '')}</span>
        <span>
          {text.length >= 4000
            ? `${Math.ceil(text.length / 4000)}k tokens`
            : `~${Math.ceil(text.length / 4)} tokens`}
        </span>
        {#if text.length >= 200}
          <button onclick={() => (expanded = true)} title="Expand">
            <Icon icon={iconExpand} />
          </button>
        {/if}
      </p>
      <p class="content">{text.replace(/\n+/g, '¶').slice(0, 400)}</p>
      {#if text != '[loading]'}
        {@render copyButton(() => navigator.clipboard.writeText(text))}
      {/if}
    </div>
  {/if}
{:else if message.role == 'user'}
  <div class="user" in:slide|global={{ duration: 200, easing: easeEmphasizedDecel }}>
    {message.content}
    {@render copyButton(() => navigator.clipboard.writeText(message.content))}
  </div>
{:else}
  <div class="assistant-container" use:scrollIn={autoScroll}>
    {#if message.reasoning}
      {@const s = status(message.reasoning)}
      <details>
        <summary>
          {#if message.pending && !message.text}
            <TextLoader text={s ? `Thinking - ${s}` : 'Thinking'} />
          {:else}
            Thinking
          {/if}
        </summary>
        <div><MFormatLightweight input={message.reasoning.trim()} /></div>
      </details>
    {/if}
    {#if message.text}
      <div class="assistant">
        <div class="formatted"><MFormat input={message.text} /></div>
        {#if !message.pending}
          {@render copyButton((e) => copyRich(message.text, e))}
        {/if}
      </div>
    {/if}
    {#if message.error}
      <p class="error">{message.error}</p>
    {/if}
  </div>
{/if}

<style>
  .copy-button {
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    position: absolute;
    inset-block: 0;
    inset-inline: 100% -1.5rem;
    &:is(.assistant > .copy-button) {
      align-items: start;
      padding-block-start: 0.5rem;
    }
    &:not(:hover > .copy-button) {
      opacity: 0;
    }
    transition: opacity var(--m3-easing-fast);
    color: var(--m3c-on-surface-variant);
  }

  .user-image {
    height: 8rem;
    border-radius: var(--m3-shape-large);
    align-self: end;
  }

  .attachment-expanded {
    display: flex;
    flex-direction: column;
    background-color: var(--m3c-secondary-container);
    color: var(--m3c-on-secondary-container);
    border-radius: 1.25rem;
    flex-shrink: 0;
    > .content {
      white-space: pre-wrap;
      margin: 1.5rem 0.5rem;
    }
    > button {
      height: 2.5rem;
      border-radius: 1.25rem;
      background-color: var(--m3c-secondary);
      color: var(--m3c-on-secondary);
    }
  }

  .attachment {
    display: grid;
    grid-template-rows: auto 1fr;
    gap: 0.5rem;
    background-color: var(--m3c-secondary-container-subtle);
    color: var(--m3c-on-secondary-container-subtle);
    width: 20rem;
    max-width: 100%;
    height: 10.25rem;
    padding: 1rem;
    border-radius: var(--m3-shape-extra-large);
    align-self: end;
    position: relative;

    &.loading {
      background-image: linear-gradient(
        in oklab to right,
        var(--m3c-secondary-container-subtle) 20%,
        var(--m3c-primary-container-subtle) 50%,
        var(--m3c-secondary-container-subtle) 80%
      );
      background-size: 200% 100%;
      color: transparent;
      pointer-events: none;
      animation: pulse 2s infinite linear;
    }
    > .title {
      display: grid;
      grid-template-columns: 1fr auto auto;
      white-space: nowrap;
      > .source {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      > button {
        display: flex;
        align-items: center;
        margin-left: 0.5rem;
      }
    }
    > .content {
      @apply --m3-body-medium;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 5;
      line-clamp: 5;
      overflow: hidden;
      opacity: 0.8;
    }
  }
  @keyframes pulse {
    from {
      background-position: 0% 0%;
    }
    to {
      background-position: 200% 0%;
    }
  }

  .user {
    background-color: var(--m3c-primary-container-subtle);
    padding: 0.625rem 0.5rem;
    border-radius: 1.25rem;
    white-space: pre-wrap;
    position: relative;
  }
  .assistant-container {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  details {
    padding: 0.4rem;
    border-radius: 0.4rem;
    transition: background-color var(--m3-easing-fast);
  }
  details[open] {
    background-color: --translucent(var(--m3c-secondary-container-subtle), 0.5);
  }
  summary {
    display: grid;
    color: var(--m3c-secondary);
    cursor: pointer;
    user-select: none;
    margin: -0.4rem;
    padding: 0.4rem;
  }
  details > div {
    padding-top: 0.4rem;
    color: --translucent(var(--m3c-on-secondary-container-subtle), 0.8);
  }
  details :global(strong) {
    background-color: var(--m3c-secondary);
    color: var(--m3c-on-secondary);
    padding-inline: calc(0.5lh - 0.5em);
    border-radius: 0.1rem;
    font-weight: 400;
  }
  .assistant {
    padding-inline: 0.4rem;
    position: relative;
  }
  .formatted {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .error {
    padding-inline: 0.4rem;
    color: var(--m3c-error);
  }
</style>
