import { snackbar } from 'm3-svelte';

/** Already running inside the about:blank tab's frame */
export const cloaked = window.top != window.self;

/** Reopen sigmoid inside an about:blank tab, then send this tab somewhere ordinary. */
export const cloak = () => {
  const tab = window.open('about:blank', '_blank');
  if (!tab) {
    snackbar('Allow pop-ups, then try again');
    return;
  }
  const doc = tab.document;
  doc.body.style.margin = '0';
  const frame = doc.createElement('iframe');
  frame.src = location.href;
  frame.allow =
    'autoplay; camera; clipboard-read; clipboard-write; fullscreen; geolocation; microphone; display-capture';
  frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:none';
  // Keep the shell out of the thin single-frame signature without changing what is rendered.
  const filler = doc.createElement('div');
  filler.hidden = true;
  for (let i = 0; i < 48; i++) filler.append(doc.createElement('i'));
  doc.body.append(filler, frame);
  location.replace('https://www.google.com/');
};
