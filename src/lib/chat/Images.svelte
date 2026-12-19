<script lang="ts">
  import type { Message } from '../types';

  let { addMessage }: { addMessage: (message: Message) => unknown } = $props();

  const types = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  const toDataURL = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const take = async (items: DataTransferItem[], preventDefault: () => void) => {
    const item = items.find((i) => i.kind == 'file' && types.includes(i.type));
    const file = item?.getAsFile();
    if (!file) return;
    preventDefault();
    addMessage({ role: 'user', image: await toDataURL(file) });
  };
</script>

<svelte:window
  ondragstart={(e) => e.dataTransfer && (e.dataTransfer.effectAllowed = 'copy')}
  ondragover={(e) => e.dataTransfer && e.dataTransfer.effectAllowed != 'copy' && e.preventDefault()}
  onpaste={(e) => e.clipboardData && take([...e.clipboardData.items], () => e.preventDefault())}
  ondrop={(e) =>
    e.dataTransfer &&
    e.dataTransfer.effectAllowed != 'copy' &&
    take([...e.dataTransfer.items], () => e.preventDefault())}
/>
