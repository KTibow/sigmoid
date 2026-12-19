<script lang="ts">
  import { snackbar } from 'm3-svelte';
  import { ingest, knownMimes } from './ingest/index';
  import { attachmentContent, type Message } from './types';

  let {
    addMessage,
    removeMessage,
  }: { addMessage: (message: Message) => Message; removeMessage: (message: Message) => void } =
    $props();

  // Hold shift to paste a link as plain text
  let shift = $state(false);

  const process = async (transfer: DataTransfer, preventDefault: () => void, source: string) => {
    let name = 'Text';
    let content: string | Blob | undefined;
    for (const type of knownMimes) {
      content ||= transfer.getData(type) || undefined;
    }
    for (const item of transfer.items) {
      if (content) break;
      if (!knownMimes.includes(item.type)) continue;
      const file = item.getAsFile();
      if (!file) continue;
      name = file.name;
      content = file;
    }
    if (!content) return;
    if (typeof content == 'string') {
      if (content.startsWith('<img')) return;
      // Ordinary text goes where it was pasted; links and text pasted onto the page get attached
      if (!content.trim().startsWith('https:') && document.activeElement != document.body) return;
    }

    preventDefault();
    const loading = { name, source, text: '[loading]' };
    const message = addMessage({ role: 'user', content: '', attachment: loading });
    try {
      const attachment = await ingest(content, name, source);
      Object.assign(message, { content: attachmentContent(attachment), attachment });
    } catch (e) {
      console.error(e);
      snackbar(`Couldn't load that: ${e instanceof Error ? e.message : String(e)}`);
      removeMessage(message);
    }
  };
</script>

<svelte:window
  onpaste={(e) =>
    !shift && e.clipboardData && process(e.clipboardData, () => e.preventDefault(), 'Paste')}
  ondrop={(e) =>
    e.dataTransfer &&
    e.dataTransfer.effectAllowed != 'copy' &&
    process(e.dataTransfer, () => e.preventDefault(), 'Drop')}
  onkeydown={(e) => e.key == 'Shift' && (shift = true)}
  onkeyup={(e) => e.key == 'Shift' && (shift = false)}
  onblur={() => (shift = false)}
/>
