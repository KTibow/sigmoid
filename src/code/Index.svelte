<script lang="ts">
  import iconDashboard from '@ktibow/iconset-material-symbols/dashboard-rounded';
  import iconCode from '@ktibow/iconset-material-symbols/code-rounded';
  import iconSend from '@ktibow/iconset-material-symbols/send-rounded';
  import iconStop from '@ktibow/iconset-material-symbols/stop-rounded';
  import { Icon, snackbar } from 'm3-svelte';
  import Nav from '/lib/Nav.svelte';
  import ModelPicker from '/lib/ModelPicker.svelte';
  import TextLoader from '/lib/TextLoader.svelte';
  import { generate, type Turn } from '/lib/ai';
  import { catalog, currentModel, loadModels } from '/lib/ai/models.svelte';
  import { getApp, inject, newAppId, saveApp, userdata } from '/lib/apps';
  import { isHotkey } from '/lib/focus';
  import { systemPrompt } from './prompt';

  let id: string | undefined = $state();
  let html = $state('');
  let prompts: string[] = $state([]);
  let tab = $state<'placeholder' | 'output' | 'input'>('placeholder');
  let prompt = $state('');
  let aborter: AbortController | undefined = $state();
  let thoughts = $state('');
  let written = $state(0);

  const open = (appId: string) => {
    const app = getApp(appId);
    if (!app) {
      snackbar("That app isn't saved on this device");
      history.replaceState(null, '', '/code');
      return;
    }
    aborter?.abort();
    id = appId;
    html = app.html;
    prompts = app.prompts;
    tab = 'output';
  };
  const fromHash = () => {
    const hash = location.hash.slice(1);
    if (hash && hash != id) open(hash);
  };
  fromHash();

  const save = () => {
    if (!html.trim()) return;
    if (!id) {
      id = newAppId();
      history.replaceState(null, '', `/code#${id}`);
    }
    saveApp(id, { html, prompts });
  };
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const saveSoon = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 500);
  };

  /** Pull the HTML out of a reply, whether or not it's fenced */
  const clean = (text: string) => {
    let s = text.trim();
    const fence = /```[\w-]*\n([\s\S]*?)(?:\n?```|$)/.exec(s);
    if (fence) s = fence[1];
    return s.trim().replaceAll('via.placeholder.com', 'dummyimage.com');
  };

  const submit = async (text: string, isClick = false) => {
    if (aborter) return;
    const controller = (aborter = new AbortController());
    const appId = id;
    if (tab == 'placeholder') tab = 'output';
    const before = html;
    thoughts = '';
    written = 0;
    let full = '';
    let finished = false;
    try {
      await loadModels();
      const model = currentModel();
      if (!catalog.list || !model) throw new Error(catalog.error || 'No models are available');

      const messages: Turn[] = [];
      if (html) {
        messages.push({ role: 'user', content: '[Prompt omitted]' });
        messages.push({ role: 'assistant', content: html });
      }
      messages.push({
        role: 'user',
        content: isClick
          ? `Simulate the page "${text}".`
          : html
            ? `Follow up: ${text}`
            : `Generate this: ${text}`,
      });

      let lastUpdate = 0;
      for await (const chunk of generate({
        model,
        hackclub: catalog.list.hackclub,
        system: systemPrompt,
        messages,
        maxTokens: 32000,
        signal: controller.signal,
      })) {
        if (chunk.type == 'reasoning') {
          thoughts += chunk.delta;
          continue;
        }
        full += chunk.delta;
        written = full.length;
        // Show the app as it's written, but don't reload it more than once a second
        if (full.length > 100 && Date.now() - lastUpdate > 1000) {
          html = clean(full);
          lastUpdate = Date.now();
        }
      }
      html = clean(full);
      if (!html) throw new Error("The model didn't write any HTML");
      prompts = [...prompts, text];
      finished = true;
    } catch (e) {
      if (!controller.signal.aborted) snackbar(e instanceof Error ? e.message : String(e));
    } finally {
      aborter = undefined;
      thoughts = '';
      // Opening another app stops this one; leave the new one alone
      if (id == appId) {
        // An unfinished generation goes back to the last good version, if there was one
        if (!finished && before) html = before;
        if (html) {
          save();
          userdata.sync?.(`apps/${id}`);
        }
      }
    }
  };

  const handleSubmit = () => {
    const text = prompt.trim();
    if (text && !aborter) {
      prompt = '';
      submit(text);
    }
  };

  // Generated apps call this for sim:// links
  (window as any).sigmoidSim = (url: string) => {
    if (aborter) return;
    prompt = '';
    submit(url, true);
  };
  const BOOT = `<script>(()=>{const go=u=>parent.sigmoidSim(String(u).replace(/^sim:\\/\\//,''));window.gosim=go;addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href^="sim:"]');if(a){e.preventDefault();go(a.getAttribute('href'))}},true)})()<\/script>`;

  const show = (iframe: HTMLIFrameElement) => {
    $effect(() => {
      const url = URL.createObjectURL(new Blob([inject(html, BOOT)], { type: 'text/html' }));
      iframe.src = url;
      return () => URL.revokeObjectURL(url);
    });
  };

  const resize = (node: HTMLTextAreaElement) => {
    $effect(() => {
      void prompt;
      node.style.height = 'auto';
      node.style.paddingBlock = '8px';
      const height = node.scrollHeight;
      if (height >= 4 * 16) {
        node.style.height = height + 'px';
      } else {
        node.style.height = 4 * 16 + 'px';
        node.style.paddingBlock = (4 * 16 - (height - 16)) / 2 + 'px';
      }
    });
  };

  let progress = $derived(
    written > 0
      ? `Writing · ${(written / 1000).toFixed(1)}k characters`
      : thoughts
        ? (thoughts
            .match(/\*\*([^*\n]+)\*\*/g)
            ?.at(-1)
            ?.slice(2, -2) ?? 'Thinking')
        : 'Connecting',
  );
</script>

<svelte:window onhashchange={fromHash} />

<main>
  {#if tab == 'placeholder'}
    <p class="placeholder">
      Use AI to make an app, or <button onclick={() => (tab = 'input')}>write your own HTML</button>
    </p>
  {:else if tab == 'output'}
    {#if html}
      <!-- svelte-ignore a11y_missing_attribute -->
      <iframe
        {@attach show}
        allow="autoplay; camera; clipboard-read; clipboard-write; fullscreen; geolocation; microphone; display-capture"
      ></iframe>
    {:else}
      <div class="empty"></div>
    {/if}
  {:else}
    <textarea
      class="html"
      placeholder={thoughts || 'HTML'}
      spellcheck="false"
      bind:value={html}
      oninput={saveSoon}
      readonly={Boolean(aborter)}></textarea>
  {/if}
  {#if aborter}
    <div class="progress"><TextLoader text={progress} /></div>
  {/if}
</main>

<div class="bottom-bar">
  <Nav inline />
  <textarea
    class="input"
    placeholder={html ? 'Change something' : 'Describe an app'}
    rows="1"
    use:resize
    bind:value={prompt}
    onkeydown={(e) => {
      if (e.key == 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSubmit();
      }
    }}
    {@attach (node) => {
      const keydown = (e: KeyboardEvent) => {
        if (isHotkey(e)) node.focus();
      };
      window.addEventListener('keydown', keydown);
      return () => window.removeEventListener('keydown', keydown);
    }}></textarea>
  {#if tab != 'placeholder'}
    <div class="segments">
      <button
        class="m3-layer"
        title="App"
        disabled={tab == 'output'}
        onclick={() => (tab = 'output')}
      >
        <Icon icon={iconDashboard} />
      </button>
      <button
        class="m3-layer"
        title="HTML"
        disabled={tab == 'input'}
        onclick={() => (tab = 'input')}
      >
        <Icon icon={iconCode} />
      </button>
    </div>
  {/if}
  <ModelPicker inline />
  {#if aborter}
    <button class="send m3-layer" title="Stop" onclick={() => aborter?.abort()}>
      <Icon icon={iconStop} />
    </button>
  {:else}
    <button class="send m3-layer" title="Send" disabled={!prompt.trim()} onclick={handleSubmit}>
      <Icon icon={iconSend} />
    </button>
  {/if}
</div>

<style>
  :global(body) {
    height: 100dvh;
  }
  main {
    display: flex;
    flex-direction: column;
    flex: 1;
    position: relative;
  }
  .placeholder {
    margin: auto;
    color: var(--m3c-on-surface-variant);
    > button {
      color: var(--m3c-primary);
    }
  }
  iframe {
    flex: 1;
    border: none;
    background-color: white;
  }
  .empty {
    background-color: var(--m3c-surface-container-lowest);
    flex: 1;
  }
  .html {
    flex: 1;
    padding: 1.5rem;
    resize: none;
    font-family: ui-monospace, monospace;
    @apply --m3-focus-none;
  }
  .progress {
    position: absolute;
    top: 0.75rem;
    left: 50%;
    translate: -50% 0;
    display: flex;
    padding: 0.5rem 1rem;
    border-radius: var(--m3-shape-full);
    background-color: var(--m3c-surface-container-high);
    color: var(--m3c-on-surface-variant);
    box-shadow: var(--m3-elevation-1);
    pointer-events: none;
  }

  .bottom-bar {
    display: flex;
    align-items: center;
    background-color: var(--m3c-surface-container-low);
  }
  .input {
    flex: 1;
    align-self: stretch;
    padding-inline: 1rem;
    resize: none;
    @apply --m3-focus-none;
  }
  .segments {
    display: flex;
    height: 2.5rem;
    border: solid 1px var(--m3c-outline);
    border-radius: 1.25rem;
    > button {
      display: flex;
      align-items: center;
      padding: 0 0.5rem;
      border-radius: 1.25rem;
      &:disabled {
        background-color: var(--m3c-secondary-container);
        color: var(--m3c-on-secondary-container);
      }
    }
  }
  .send {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 3rem;
    height: 3rem;
    margin-inline-end: 0.5rem;
    border-radius: var(--m3-shape-full);
    color: var(--m3c-primary);
    &:disabled {
      opacity: 0.38;
      color: var(--m3c-on-surface);
    }
  }
</style>
