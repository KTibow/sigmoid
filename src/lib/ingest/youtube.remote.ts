import { fn } from 'monoserve';
import { string } from 'valibot';

type Track = { languageCode: string; baseUrl: string; kind?: string };
type Player = {
  playabilityStatus?: { status?: string; reason?: string };
  videoDetails?: { title: string; author: string };
  captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Track[] } };
};

const fail = (message: string): never => {
  throw new Response(message, { status: 500 });
};

const decode = (text: string) =>
  text
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');

export default fn(string(), async (id) => {
  if (!/^[\w-]{11}$/.test(id)) fail('Invalid YouTube id');

  // The WEB client now gets UNPLAYABLE; the ANDROID client still gets captions, no key needed.
  const r1 = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'ANDROID',
          clientVersion: '20.10.38',
          androidSdkVersion: 34,
          osName: 'Android',
          osVersion: '14',
          hl: 'en',
        },
      },
      videoId: id,
    }),
  });
  if (!r1.ok) fail(`YouTube error ${r1.status}`);
  const player: Player = await r1.json();

  const status = player.playabilityStatus?.status;
  if (status == 'LOGIN_REQUIRED' || /sign in/i.test(player.playabilityStatus?.reason || '')) {
    fail('YouTube is blocking this server');
  }
  if (status && status != 'OK') {
    fail(`YouTube: ${(player.playabilityStatus?.reason || status).replace(/\.$/, '')}`);
  }
  if (!player.videoDetails) fail('No video details');

  const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  const english = tracks.filter((t) => t.languageCode == 'en' || t.languageCode.startsWith('en-'));
  const track = english.find((t) => t.kind != 'asr') || english[0];
  if (!track) fail('No English captions');

  const r2 = await fetch(track!.baseUrl);
  if (!r2.ok) fail(`Captions error ${r2.status}`);
  const xml = await r2.text();

  const lines = [...xml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)]
    .map((m) => decode(m[1]).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (!lines.length) fail('Empty captions');

  return {
    name: player.videoDetails!.title,
    source: `${player.videoDetails!.author} (YouTube)`,
    content: lines.join('\n'),
  };
});
