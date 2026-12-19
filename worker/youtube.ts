/**
 * YouTube lookups for "listen together" (the music itself plays in each browser's
 * official YouTube player; nothing is streamed through us).
 *
 *   GET /api/yt/suggest?q=   search-as-you-type phrases (no key needed)
 *   GET /api/yt/search?q=    videos: [{v, t, c, th}] — needs YT_API_KEY (YouTube Data API v3);
 *                            without it → 501 {error:'nokey'} and the app asks for a link instead
 *   GET /api/yt/info?v=      title and channel of one video (oEmbed, no key) — for pasted links
 *
 * Search costs 100 quota units of the free 10 000/day, so results are cached for a day.
 */
export interface YtEnv { YT_API_KEY?: string }

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const DAY = 86400;

const json = (body: unknown, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store' },
  });

/** Cache a GET for `maxAge` seconds in the edge cache, keyed by the request URL. */
async function cached(req: Request, maxAge: number, make: () => Promise<Response>): Promise<Response> {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(new URL(req.url).href, { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await make();
  if (res.ok) await cache.put(key, res.clone());
  return res;
}

const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

export async function handleYouTube(req: Request, url: URL, env: YtEnv): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'method' }, 405);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 100);

  if (url.pathname === '/api/yt/suggest') {
    if (!q) return json([]);
    return cached(req, DAY, async () => {
      const r = await fetch('https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=vi&q=' + encodeURIComponent(q));
      if (!r.ok) return json([], 200, 60);
      const body = await r.json().catch(() => null) as [string, string[]] | null;
      return json((body?.[1] || []).slice(0, 8).map((s) => String(s).slice(0, 100)), 200, DAY);
    });
  }

  if (url.pathname === '/api/yt/search') {
    if (!env.YT_API_KEY) return json({ error: 'nokey' }, 501);
    if (!q) return json([]);
    return cached(req, DAY, async () => {
      const api = new URL('https://www.googleapis.com/youtube/v3/search');
      api.search = new URLSearchParams({
        part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '8', q, key: env.YT_API_KEY!, regionCode: 'VN', relevanceLanguage: 'vi',
      }).toString();
      const r = await fetch(api);
      if (!r.ok) return json({ error: r.status === 403 ? 'quota' : 'upstream' }, 502);
      const body = await r.json() as { items?: { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string; thumbnails?: { default?: { url?: string } } } }[] };
      const out = (body.items || [])
        .filter((x) => VIDEO_ID.test(x.id?.videoId || ''))
        .map((x) => ({ v: x.id!.videoId!, t: unescape(x.snippet?.title || '').slice(0, 200), c: unescape(x.snippet?.channelTitle || '').slice(0, 100), th: x.snippet?.thumbnails?.default?.url || '' }));
      return json(out, 200, DAY);
    });
  }

  if (url.pathname === '/api/yt/info') {
    const v = url.searchParams.get('v') || '';
    if (!VIDEO_ID.test(v)) return json({ error: 'id' }, 400);
    return cached(req, DAY, async () => {
      const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + v));
      if (r.status === 401 || r.status === 403) return json({ error: 'noembed' }, 200, 3600); // embedding disabled
      if (!r.ok) return json({ error: 'notfound' }, 404);
      const b = await r.json() as { title?: string; author_name?: string };
      return json({ v, t: String(b.title || '').slice(0, 200), c: String(b.author_name || '').slice(0, 100), th: `https://i.ytimg.com/vi/${v}/default.jpg` }, 200, DAY);
    });
  }
  return json({ error: 'not found' }, 404);
}
