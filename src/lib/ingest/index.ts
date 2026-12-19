import youtubeLoad from './youtube.remote';
import webLoad from './web.remote';

// What can be pasted or dropped onto the chat: links (web pages, YouTube, GitHub files/PRs),
// HTML, and plain text files. PDFs were dropped (cosine's loader was broken).

export const plainMimes = [
  'text/plain',
  'text/markdown',
  'text/css',
  'text/javascript',
  'text/csv',
  'application/json',
];
export const knownMimes = [...plainMimes, 'text/html'];

export const getYouTubeId = (url: string) =>
  url.match(/youtu(?:.+v=|.+shorts\/|.+embed\/|\.be\/)([A-Za-z0-9_-]{11})/)?.[1];

/** Rewrites links to something that loads cleanly as text. */
export const normalizeURL = (url: string) => {
  if (url.startsWith('https://www.google.com/url?')) {
    url = new URL(url).searchParams.get('url') || url;
  }
  url = url.replace(/^https:\/\/(www\.)?reddit\.com\//, 'https://old.reddit.com/');
  const file = url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/(.+)$/);
  if (file) url = `https://raw.githubusercontent.com/${file[1]}/${file[2]}`;
  const pr = url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)\/(changes|files)$/);
  if (pr) url = `https://patch-diff.githubusercontent.com/raw/${pr[1]}/pull/${pr[2]}.diff`;
  return url;
};

export type Ingested = { name: string; source: string; text: string };

export const ingest = async (
  content: string | Blob,
  name: string,
  source: string,
): Promise<Ingested> => {
  if (typeof content == 'string' && content.startsWith('https:')) {
    const url = normalizeURL(content.trim());
    const ytId = getYouTubeId(url);
    if (ytId) {
      const video = await youtubeLoad(ytId);
      return { name: video.name, source: video.source, text: video.content };
    }
    const parsed = new URL(url);
    name = parsed.pathname.split('/').at(-1) || name;
    source = parsed.hostname;
    content = await (await webLoad(url)).blob();
  }

  if (typeof content == 'string') return { name, source, text: content };

  if (content.type == 'text/html') {
    const html = await content.text();
    if (source == 'Drop') return { name, source, text: html };
    const { default: read } = await import('./read');
    const article = read(html, source);
    return { name: article.name, source, text: article.content };
  }
  if (plainMimes.includes(content.type)) return { name, source, text: await content.text() };
  throw new Error(`Can't read ${content.type || 'this file'}`);
};
