<script lang="ts">
  import iconDashboard from '@ktibow/iconset-material-symbols/dashboard-rounded';
  import iconCode from '@ktibow/iconset-material-symbols/code-rounded';
  import iconSend from '@ktibow/iconset-material-symbols/send-rounded';
  import iconStop from '@ktibow/iconset-material-symbols/stop-rounded';
  import iconLive from '@ktibow/iconset-material-symbols/sensors-rounded';
  import iconClose from '@ktibow/iconset-material-symbols/close-rounded';
  import iconHide from '@ktibow/iconset-material-symbols/tab-inactive-rounded';
  import { Icon, snackbar } from 'm3-svelte';
  import Nav from '/lib/Nav.svelte';
  import Apps from '/lib/Apps.svelte';
  import { cloak, cloaked } from '/lib/cloak';
  import ModelPicker from '/lib/ModelPicker.svelte';
  import TextLoader from '/lib/TextLoader.svelte';
  import { generate, type Turn } from '/lib/ai';
  import { catalog, currentModel, loadModels } from '/lib/ai/models.svelte';
  import { getApp, inject, newAppId, saveApp } from '/lib/apps';
  import { isHotkey } from '/lib/focus';
  import { HOST, host, join, type Room } from '/lib/mp/sigmoid.js';
  import { bindRoom, installRuntime, withRuntime } from '../runtime';
  import { systemPrompt } from './prompt';

  let id: string | undefined = $state();
  let html = $state('');
  let prompts: string[] = $state([]);
  let tab = $state<'placeholder' | 'output' | 'input'>('placeholder');
  let prompt = $state('');
  let aborter: AbortController | undefined = $state();
  let thoughts = $state('');
  let written = $state(0);

  /** Back to the start screen, with nothing open */
  const reset = () => {
    aborter?.abort();
    leave();
    id = undefined;
    html = '';
    prompts = [];
    tab = 'placeholder';
  };
  const open = (appId: string) => {
    const app = getApp(appId);
    if (!app) {
      snackbar('App not found');
      history.replaceState(null, '', id ? `/code#${id}` : '/code');
      return;
    }
    flush();
    aborter?.abort();
    leave();
    id = appId;
    html = app.html;
    prompts = app.prompts;
    tab = 'output';
  };
  const fromHash = () => {
    const hash = location.hash.slice(1);
    if (hash) {
      if (hash != id) open(hash);
    } else if (!viewing) {
      flush();
      reset();
    }
  };

  // Live sharing: the owner hosts a room and sends the app to whoever joins (and again when it
  // changes). The app's own multiplayer runs in the same room, so one code does both.
  const SHARE = 'sigmoid-share';
  let room: Room | undefined = $state.raw();
  /** The share being started, if any */
  let starting: object | undefined = $state.raw();
  let viewers = $state(0);
  /** The code of someone else's app being viewed */
  let viewing: string | undefined = $state();
  let joining = $state(false);

  // Each share or join belongs to what was open when it started: leave() (or another app,
  // or a timeout) moves `link` on, and a room arriving after that is closed, not shown.
  let link = 0;
  const leave = () => {
    link++;
    room?.close();
    room = undefined;
    viewing = undefined;
    joining = false;
    starting = undefined;
  };
  const connect = (pending: Promise<Room>, ms = 30000) => {
    const mine = link;
    return new Promise<Room | undefined>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (mine != link) return resolve(undefined);
        link++;
        reject(new Error("Couldn't connect"));
      }, ms);
      pending.then(
        (r) => {
          clearTimeout(timer);
          if (mine == link) return resolve(r);
          r.close();
          resolve(undefined);
        },
        (e) => {
          clearTimeout(timer);
          if (mine == link) reject(e);
          else resolve(undefined);
        },
      );
    });
  };
  const share = async () => {
    if (starting || room) return;
    const me = (starting = {});
    try {
      const r = await connect(host({ app: SHARE }));
      if (!r) return;
      bindRoom(r, () => {});
      r.on('join', (peer) => {
        viewers = r.peers.length;
        r.send({ page: { html, prompts: $state.snapshot(prompts) } }, peer.id);
      });
      r.on('leave', () => (viewers = r.peers.length));
      r.on('close', () => {
        if (room == r) room = undefined;
        viewers = 0;
      });
      room = r;
    } catch (e) {
      snackbar(`Couldn't share: ${errorMessage(e)}`);
    } finally {
      if (starting == me) starting = undefined;
    }
  };
  $effect(() => {
    if (!room?.isHost) return;
    const r = room;
    const message = { page: { html, prompts: $state.snapshot(prompts) } };
    const timer = setTimeout(() => r.peers.length && r.send(message), 300);
    return () => clearTimeout(timer);
  });
  // Apps get this room as sigmoid.room (or null without one); show() restarts them when it changes
  installRuntime({
    ...(SIGMOID_PULSAR ? { pulsar: SIGMOID_PULSAR } : {}),
    room: () => room,
  });

  const errorMessage = (e: unknown) =>
    (e instanceof Error ? e.message : String(e)).replace(/^sigmoid: /, '').replace(/\.$/, '');
  const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  const view = async (code: string) => {
    flush();
    reset();
    viewing = code;
    joining = true;
    tab = 'output';
    try {
      const r = await connect(join(code, { app: SHARE }));
      if (!r) return;
      bindRoom(r, (m: any, from) => {
        if (from == HOST && viewing && typeof m?.html == 'string') {
          html = m.html;
          prompts = Array.isArray(m.prompts) ? m.prompts : [];
          joining = false;
        }
      });
      r.on('close', () => {
        if (room != r) return;
        room = undefined;
        joining = false;
      });
      room = r;
    } catch (e) {
      snackbar(capitalize(errorMessage(e)));
      reset();
      history.replaceState(null, '', '/code');
    }
  };
  /** Viewing someone else's app, then changing it, makes it your own copy */
  const own = () => {
    if (!viewing) return;
    leave();
    save();
  };
  const stopViewing = () => {
    reset();
    history.replaceState(null, '', '/code');
  };

  // The code box joins as soon as it has 4 digits; anything else typed there is a prompt
  let code = $state('');
  let promptInput: HTMLTextAreaElement | undefined = $state();
  const typeCode = () => {
    code = code.replace(/\D/g, '');
    if (code.length < 4) return;
    history.replaceState(null, '', `/code?join=${code}`);
    view(code);
    code = '';
  };
  const codeKey = (e: KeyboardEvent) => {
    if (e.key.length != 1 || /\d/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    prompt += code;
    code = '';
    promptInput?.focus();
  };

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
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      save();
    }, 500);
  };
  /** Save an edit that's still waiting, before something else is opened */
  const flush = () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    save();
  };

  const joinCode = new URLSearchParams(location.search).get('join');
  if (joinCode && /^\d{4}$/.test(joinCode)) view(joinCode);
  else {
    if (joinCode != null) history.replaceState(null, '', '/code' + location.hash);
    fromHash();
  }

  /** Pull the HTML out of a reply, whether or not it's fenced */
  const clean = (text: string) => {
    let s = text.trim();
    const fence = /```[\w-]*\n([\s\S]*?)(?:\n?```|$)/.exec(s);
    if (fence) s = fence[1];
    return s.trim().replaceAll('via.placeholder.com', 'dummyimage.com');
  };

  const submit = async (text: string, isClick = false) => {
    if (aborter) return;
    own();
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
      if (!catalog.list || !model) throw new Error(catalog.error || 'No models');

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
      if (!html) throw new Error('No HTML');
      prompts = [...prompts, text];
      finished = true;
    } catch (e) {
      if (!controller.signal.aborted) snackbar(e instanceof Error ? e.message : String(e));
    } finally {
      aborter = undefined;
      thoughts = '';
      // Opening another app stops this one; leave the new one alone
      if (id == appId && !viewing) {
        // An unfinished generation goes back to the last good version, if there was one
        if (!finished && before) html = before;
        if (html) save();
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
      // The app reads sigmoid.room once, so a link starting or ending starts it over
      void room;
      const url = URL.createObjectURL(
        new Blob([withRuntime(inject(html, BOOT))], { type: 'text/html' }),
      );
      iframe.src = url;
      return () => URL.revokeObjectURL(url);
    });
  };

  // Grow with the text; while it fits in the bar, center it vertically
  const BAR = 4 * 16;
  const resize = (node: HTMLTextAreaElement) => {
    $effect(() => {
      void prompt;
      node.style.height = '0';
      node.style.paddingBlock = '0';
      const content = node.scrollHeight;
      const pad = Math.max(8, (BAR - content) / 2);
      node.style.paddingBlock = pad + 'px';
      node.style.height = content + 2 * pad + 'px';
    });
  };

  let progress = $derived(
    joining
      ? `Loading ${viewing}`
      : written > 0
        ? `Writing · ${(written / 1000).toFixed(1)}k characters`
        : thoughts
          ? (thoughts
              .match(/\*\*([^*\n]+)\*\*/g)
              ?.at(-1)
              ?.slice(2, -2) ?? `Thinking · ${(thoughts.length / 1000).toFixed(1)}k characters`)
          : 'Connecting',
  );
</script>

<svelte:window onhashchange={fromHash} />

<main>
  {#if tab == 'placeholder'}
    <div class="start">
      <div class="join">
        <input
          class="code"
          aria-label="Room code"
          placeholder="Room code"
          inputmode="numeric"
          autocomplete="off"
          maxlength="4"
          bind:value={code}
          oninput={typeCode}
          onkeydown={codeKey}
          {@attach (node) => node.focus()}
        />
        {#if SIGMOID_STRICT && !cloaked}
          <button class="icon cloak m3-layer" title="Open in about:blank" onclick={cloak}>
            <Icon icon={iconHide} />
          </button>
        {/if}
      </div>
      <Apps />
    </div>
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
      oninput={() => (own(), saveSoon())}
      readonly={Boolean(aborter)}></textarea>
  {/if}
  {#if aborter || joining}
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
    bind:this={promptInput}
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
  <div class="controls">
    {#if viewing}
      <span class="live" class:ended={!joining && !room}>
        {#if joining}
          Joining {viewing}
        {:else if room}
          <Icon icon={iconLive} />
          <b>{viewing}</b>
        {:else}
          Sharing ended
        {/if}
      </span>
      <button class="pill m3-layer" disabled={!html} onclick={own}>Save</button>
      <button class="icon m3-layer" title="Close" onclick={stopViewing}>
        <Icon icon={iconClose} />
      </button>
    {:else if room}
      <span class="live" title="Others can load this with the code">
        <Icon icon={iconLive} />
        <b>{room.code}</b> · {viewers} joined
      </span>
      <button class="icon m3-layer" title="Stop sharing" onclick={leave}>
        <Icon icon={iconClose} />
      </button>
    {:else if html && tab != 'placeholder'}
      <button class="pill m3-layer" disabled={Boolean(starting || aborter)} onclick={share}>
        <Icon icon={iconLive} />
        {starting ? 'Starting' : 'Share'}
      </button>
    {/if}
    <div class="segments">
      <button
        class="m3-layer"
        title="App"
        disabled={tab != 'input'}
        onclick={() => (tab = html || viewing || id || aborter ? 'output' : 'placeholder')}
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
  .start {
    flex: 1 1 0;
    display: flex;
    flex-direction: column;
    gap: 2rem;
    padding: 2rem 1rem;
    overflow-y: auto;
    > :first-child {
      margin-top: auto;
    }
    > :global(:last-child) {
      margin-bottom: auto;
    }
  }
  .join {
    position: relative;
    display: flex;
    align-self: center;
    align-items: center;
    > .cloak {
      position: absolute;
      left: calc(100% + 0.5rem);
    }
  }
  .code {
    @apply --m3-headline-small;
    width: 9rem;
    height: 3.5rem;
    border-radius: var(--m3-shape-full);
    background-color: var(--m3c-surface-container-highest);
    text-align: center;
    letter-spacing: 0.15em;
    font-variant-numeric: tabular-nums;
    &::placeholder {
      @apply --m3-title-medium;
      letter-spacing: normal;
      color: var(--m3c-on-surface-variant);
    }
    &:focus {
      outline: solid 2px var(--m3c-primary);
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
    white-space: nowrap;
    pointer-events: none;
  }

  .bottom-bar {
    display: flex;
    /* On a phone the controls drop to a second row rather than squeezing the prompt */
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    background-color: var(--m3c-surface-container-low);
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
  }
  .input {
    flex: 1 1 12rem;
    align-self: flex-end;
    /* Wins over the inline height set while typing; past it, the text scrolls */
    max-height: 50dvh;
    padding-inline: 1rem;
    resize: none;
    @apply --m3-focus-none;
  }
  .pill {
    @apply --m3-label-large;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    height: 2.5rem;
    padding-inline: 0.75rem;
    margin-inline-end: 0.5rem;
    border-radius: var(--m3-shape-full);
    color: var(--m3c-primary);
    &:disabled {
      opacity: 0.38;
      color: var(--m3c-on-surface);
    }
  }
  .live {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    height: 2.5rem;
    padding-inline: 0.75rem;
    margin-inline-end: 0.25rem;
    border-radius: var(--m3-shape-full);
    background-color: var(--m3c-primary-container);
    color: var(--m3c-on-primary-container);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    &.ended {
      background-color: var(--m3c-surface-container-highest);
      color: var(--m3c-on-surface-variant);
    }
  }
  .icon {
    display: flex;
    padding: 0.5rem;
    margin-inline-end: 0.5rem;
    border-radius: var(--m3-shape-full);
    color: var(--m3c-on-surface-variant);
  }
  .segments {
    display: flex;
    align-self: stretch;
    border: solid 1px var(--m3c-outline);
    border-radius: 1rem;
    margin-block: 0.5rem;
    margin-right: 0.5rem;

    > button {
      display: flex;
      align-items: center;
      padding: 0 0.5rem;
      border-radius: 1rem;
      transition: var(--m3-easing);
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
