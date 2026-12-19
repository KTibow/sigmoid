import { getStorage } from 'monoidentity';

export type App = { title: string; html: string; prompts: string[]; updated: number };

export const userdata = getStorage('userdata');

export const newAppId = () => Date.now().toString(36);

/** Saved apps, newest first. Reactive when read inside an effect or derived. */
export const listApps = () =>
  Object.entries(userdata)
    .filter(([k]) => k.startsWith('apps/'))
    .map(([k, v]) => ({ id: k.slice('apps/'.length), ...(v as App) }))
    .sort((a, b) => b.updated - a.updated);

export const getApp = (id: string) => userdata[`apps/${id}`] as App | undefined;

export const saveApp = (id: string, app: Omit<App, 'updated' | 'title'>) => {
  userdata[`apps/${id}`] = { ...app, title: titleOf(app.html, app.prompts), updated: Date.now() };
};

export const deleteApp = (id: string) => {
  delete userdata[`apps/${id}`];
};

const decode = (s: string) => {
  const el = document.createElement('textarea');
  el.innerHTML = s;
  return el.value;
};

export const titleOf = (html: string, prompts: string[]) => {
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1].trim();
  return (title && decode(title)) || prompts[0]?.slice(0, 50) || 'Untitled app';
};

/** Put a script at the top of an app's HTML (inside <head> when there is one, so the doctype stays first). */
export const inject = (html: string, script: string) => {
  for (const re of [/<head\b[^>]*>/i, /<html\b[^>]*>/i, /<!doctype[^>]*>/i]) {
    const m = re.exec(html);
    if (m) return html.slice(0, m.index + m[0].length) + script + html.slice(m.index + m[0].length);
  }
  return script + html;
};
