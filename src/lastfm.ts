import type { ScrobbleInput } from './db.js';

const LASTFM_API_BASE = 'https://ws.audioscrobbler.com/2.0/';
const USER_AGENT = 'lastfm-analysis/1.0.0 (local personal analytics)';

export interface RecentTracksPage {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
  scrobbles: ScrobbleInput[];
}

export interface FetchPageOptions {
  apiKey: string;
  username: string;
  page: number;
  limit?: number;
  from?: number;
  to?: number;
}

interface RawTrack {
  name?: string;
  url?: string;
  mbid?: string;
  loved?: string;
  '@attr'?: {
    nowplaying?: string;
  };
  artist?: {
    name?: string;
    '#text'?: string;
    mbid?: string;
  };
  album?: {
    '#text'?: string;
    mbid?: string;
  };
  date?: {
    uts?: string;
    '#text'?: string;
  };
}

interface RawRecentTracksResponse {
  error?: number;
  message?: string;
  recenttracks?: {
    '@attr'?: {
      page?: string;
      perPage?: string;
      total?: string;
      totalPages?: string;
    };
    track?: RawTrack | RawTrack[];
  };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseRawTracks(rawTracks: RawTrack | RawTrack[] | undefined): ScrobbleInput[] {
  if (!rawTracks) return [];
  const list = Array.isArray(rawTracks) ? rawTracks : [rawTracks];
  const parsed: ScrobbleInput[] = [];

  for (const item of list) {
    if (item['@attr']?.nowplaying === 'true') {
      continue;
    }
    const utsRaw = item.date?.uts;
    if (!utsRaw) {
      continue;
    }
    const uts = Number.parseInt(utsRaw, 10);
    if (!Number.isFinite(uts) || uts <= 0) {
      continue;
    }

    const artist = (item.artist?.name ?? item.artist?.['#text'] ?? '').trim();
    const track = (item.name ?? '').trim();
    if (!artist || !track) {
      continue;
    }

    parsed.push({
      uts,
      artist,
      track,
      album: (item.album?.['#text'] ?? '').trim(),
      loved: item.loved === '1',
      artistMbid: item.artist?.mbid ?? '',
      trackMbid: item.mbid ?? '',
      albumMbid: item.album?.mbid ?? '',
      url: item.url ?? '',
    });
  }

  return parsed;
}

export async function fetchRecentTracksPage(
  options: FetchPageOptions,
  maxRetries = 5
): Promise<RecentTracksPage> {
  const params = new URLSearchParams({
    method: 'user.getRecentTracks',
    user: options.username,
    api_key: options.apiKey,
    format: 'json',
    extended: '1',
    limit: String(options.limit ?? 200),
    page: String(options.page),
  });

  if (options.from !== undefined) {
    params.set('from', String(options.from));
  }
  if (options.to !== undefined) {
    params.set('to', String(options.to));
  }

  const url = `${LASTFM_API_BASE}?${params.toString()}`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
      });
    } catch (err) {
      if (attempt === maxRetries) {
        throw err;
      }
      await sleep(1000 * Math.pow(2, attempt));
      continue;
    }

    if (response.status === 429 || response.status >= 500) {
      if (attempt === maxRetries) {
        throw new Error(`Last.fm HTTP ${response.status}: ${response.statusText}`);
      }
      const delayMs = response.status === 429 ? 15000 : 1500 * Math.pow(2, attempt);
      await sleep(delayMs);
      continue;
    }

    const data = (await response.json()) as RawRecentTracksResponse;

    if (data.error !== undefined) {
      // 29 = Rate limit exceeded; 8/11/16 = Temporary backend errors
      if (data.error === 29 && attempt < maxRetries) {
        await sleep(30000);
        continue;
      }
      if ((data.error === 8 || data.error === 11 || data.error === 16) && attempt < maxRetries) {
        await sleep(2000 * Math.pow(2, attempt));
        continue;
      }
      throw new Error(`Last.fm API Error ${data.error}: ${data.message ?? 'Unknown error'}`);
    }

    const attr = data.recenttracks?.['@attr'];
    const page = Number.parseInt(attr?.page ?? String(options.page), 10);
    const perPage = Number.parseInt(attr?.perPage ?? String(options.limit ?? 200), 10);
    const total = Number.parseInt(attr?.total ?? '0', 10);
    const totalPages = Number.parseInt(attr?.totalPages ?? '0', 10);

    return {
      page,
      perPage,
      total,
      totalPages,
      scrobbles: parseRawTracks(data.recenttracks?.track),
    };
  }

  throw new Error('Exhausted retries fetching Last.fm recent tracks');
}
