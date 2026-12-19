<script lang="ts">
  import { snackbar, Icon, easeEmphasized } from 'm3-svelte';
  import iconCheck from '@ktibow/iconset-material-symbols/check-rounded';
  import { slide } from 'svelte/transition';
  import Input, { omniContent } from '/lib/chat/Input.svelte';
  import M from '/lib/chat/M.svelte';
  import History from '/lib/chat/History.svelte';
  import Images from '/lib/chat/Images.svelte';
  import PromptPicker, { allPrompts } from '/lib/chat/PromptPicker.svelte';
  import Ingest from '/lib/Ingest.svelte';
  import Nav from '/lib/Nav.svelte';
  import ModelPicker from '/lib/ModelPicker.svelte';
  import { cloak, cloaked } from '/lib/cloak';
  import TextLoader from '/lib/TextLoader.svelte';
  import { generate, type Turn } from '/lib/ai';
  import { catalog, currentModel, loadModels } from '/lib/ai/models.svelte';
  import type { AssistantMessage, Message } from '/lib/types';

  let messages: Message[] = $state([]);
  let search = $state(false);
  let selectedPrompt = $state('None');
  let aborter: AbortController | undefined = $state();

  // Rough tokens: characters / 4, plus 10%, as cosine estimated
  let minContext = $derived(
    ((messages.reduce(
      (n, m) => n + (m.role == 'assistant' ? m.text.length : (m.content?.length ?? 0)),
      0,
    ) +
      $omniContent.length) /
      4) *
      1.1,
  );
  let useImageInput = $derived(messages.some((m) => 'image' in m));

  const addMessage = (m: Message) => {
    messages.push(m);
    return messages.at(-1)!;
  };

  const toTurns = (list: Message[]): Turn[] =>
    list.map((m) => {
      if (m.role == 'assistant') return { role: 'assistant', content: m.text };
      if ('image' in m) return { role: 'user', content: [{ type: 'image', url: m.image! }] };
      return { role: 'user', content: m.content };
    });

  const submit = async (text: string) => {
    if (aborter) return;
    messages.push({ role: 'user', content: text });
    const history = toTurns(
      messages.filter((m) => !(m.role == 'assistant' && (m.error || !m.text))),
    );
    aborter = new AbortController();
    const signal = aborter.signal;
    let reply: AssistantMessage | undefined;
    try {
      await loadModels();
      const model = currentModel({ minContext, useImageInput });
      if (!catalog.list || !model) throw new Error(catalog.error || 'No models');
      reply = addMessage({
        role: 'assistant',
        text: '',
        reasoning: '',
        pending: true,
      }) as AssistantMessage;
      const system = allPrompts[selectedPrompt] || undefined;
      for await (const chunk of generate({
        model,
        hackclub: catalog.list.hackclub,
        system,
        messages: history,
        search,
        signal,
      })) {
        if (chunk.type == 'text') reply.text += chunk.delta;
        else reply.reasoning += chunk.delta;
      }
    } catch (e) {
      if (!signal.aborted) {
        const message = e instanceof Error ? e.message : String(e);
        if (reply) reply.error = message;
        else snackbar(message);
      }
    } finally {
      if (reply) reply.pending = false;
      aborter = undefined;
    }
  };

  let waiting = $derived(
    aborter &&
      !messages.some(
        (m, i) => i == messages.length - 1 && m.role == 'assistant' && (m.text || m.reasoning),
      ),
  );
</script>

<Nav />
<div class="top-right-controls">
  <PromptPicker bind:selectedPrompt toolsEnabled={search} />
  <button class="chooser m3-layer" class:enabled={search} onclick={() => (search = !search)}>
    <span>Search</span>
    {#if search}
      <div class="check" transition:slide={{ axis: 'x', duration: 300, easing: easeEmphasized }}>
        <Icon icon={iconCheck} />
      </div>
    {/if}
  </button>
</div>
<ModelPicker {minContext} {useImageInput} />
<Images {addMessage} />
<Ingest {addMessage} removeMessage={(m) => (messages = messages.filter((x) => x != m))} />

{#if messages.length > 0}
  <div class="chat">
    {#each messages as message, i (message)}
      <M {message} autoScroll={i == messages.length - 1 && message.role == 'assistant'} />
    {/each}
    {#if waiting}
      <div class="assistant-spacer">
        <TextLoader text="Connecting" />
      </div>
    {:else if aborter}
      <div class="assistant-spacer"></div>
    {/if}
  </div>
{:else}
  <p class="hint">
    {#if SIGMOID_STRICT && !cloaked}
      <button onclick={cloak}>Open in about:blank</button>
    {/if}
  </p>
{/if}
<div class="input">
  <div class="row">
    <Input abort={aborter ? () => aborter?.abort() : undefined} {submit} />
  </div>
</div>
<History bind:messages />

<style>
  .chat {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 50rem;
    @media (width > 50rem) {
      max-width: min(calc(100dvw - 20rem), 50rem);
    }
    gap: 0.5rem;
    padding-block: 1.5rem;
    /* Narrow, the chat runs under the top right controls, and the copy buttons just past each
       message need a gutter to stay on screen */
    @media (width <= 50rem) {
      padding: 4rem 1.5rem 1.5rem 0.5rem;
    }
    align-self: center;
    flex-grow: 1;
  }
  .input {
    display: flex;
    position: sticky;
    width: 100%;
    max-width: 50rem;
    @media (width > 50rem) {
      max-width: min(calc(100dvw - 20rem), 50rem);
    }
    align-self: center;
    bottom: 0;
    background-color: var(--m3c-surface-container-low);
    /* Narrow, the corner controls get a row of the bar instead of covering the prompt */
    @media (width <= 50rem) {
      padding-bottom: 3.5rem;
    }
    border-start-start-radius: 1.5rem;
    border-start-end-radius: 1.5rem;
  }
  .row {
    display: flex;
    position: relative;
    flex: 1;
  }
  .assistant-spacer {
    padding: 0.4rem;
    height: calc(100dvh - 4rem - 1.5rem - 10rem);
    color: var(--m3c-on-surface-variant);
  }
  .hint {
    margin: auto;
    padding: 1rem;
    text-align: center;
    color: var(--m3c-on-surface-variant);
    > button {
      color: var(--m3c-primary);
    }
  }
  .top-right-controls {
    display: flex;
    position: fixed;
    top: 0.5rem;
    right: 0.5rem;
    gap: 0.25rem;
    z-index: 1;
    :global(.chooser) {
      @apply --m3-label-large;
      letter-spacing: 0;
      display: flex;
      align-items: center;
      border-radius: 0.5rem;
      padding: 0.625rem 0.5rem;
      background-color: var(--m3c-secondary-container);
      color: var(--m3c-on-secondary-container);
      transition: var(--m3-easing-fast);
      &.enabled {
        background-color: var(--m3c-primary);
        color: var(--m3c-on-primary);
      }
    }
  }
  .check {
    display: flex;
    margin-left: 0.5rem;
  }
</style>
