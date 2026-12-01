import { ScrobbleDatabase, type SyncState } from './db.js';

export type ForgottenSortBy = 'plays' | 'rediscovery' | 'last_played';

export interface ForgottenFavoritesOptions {
  minPlays?: number;
  inactiveDays?: number;
  maxRecentPlays?: number;
  sortBy?: ForgottenSortBy;
  search?: string;
  limit?: number;
  nowUts?: number;
}

export interface ForgottenTrack {
  artist: string;
  track: string;
  artistNorm: string;
  trackNorm: string;
  totalPlays: number;
  recentPlays: number;
  firstPlayedUts: number;
  lastPlayedUts: number;
  daysSinceLastPlay: number;
  rediscoveryScore: number;
  loved: boolean;
  variants: string[];
  url: string;
}

export interface OverviewStats {
  totalScrobbles: number;
  uniqueTracks: number;
  uniqueArtists: number;
  lovedTracks: number;
  firstScrobbleUts: number | null;
  lastScrobbleUts: number | null;
  syncState: SyncState | null;
  yearlyCounts: Array<{ year: string; count: number }>;
}

export interface TrackTimeline {
  artistNorm: string;
  trackNorm: string;
  monthly: Array<{ month: string; plays: number }>;
  variants: Array<{ track: string; album: string; plays: number }>;
}

export function getOverviewStats(db: ScrobbleDatabase): OverviewStats {
  const summary = db.db
    .prepare(
      `SELECT
         COUNT(*) AS total_scrobbles,
         MIN(uts) AS first_uts,
         MAX(uts) AS last_uts
       FROM scrobbles`
    )
    .get() as {
    total_scrobbles: number;
    first_uts: number | null;
    last_uts: number | null;
  };

  const uniqueCounts = db.db
    .prepare(
      `SELECT
         COUNT(DISTINCT artist_norm || char(0) || track_norm) AS unique_tracks,
         COUNT(DISTINCT artist_norm) AS unique_artists
       FROM scrobbles`
    )
    .get() as {
    unique_tracks: number;
    unique_artists: number;
  };

  const lovedRow = db.db
    .prepare(
      `SELECT COUNT(*) AS loved_tracks FROM (
         SELECT 1 FROM scrobbles
         GROUP BY artist_norm, track_norm
         HAVING MAX(loved) = 1
       )`
    )
    .get() as { loved_tracks: number };

  const yearlyRows = db.db
    .prepare(
      `SELECT
         strftime('%Y', uts, 'unixepoch') AS year,
         COUNT(*) AS count
       FROM scrobbles
       GROUP BY year
       ORDER BY year ASC`
    )
    .all() as Array<{ year: string; count: number }>;

  return {
    totalScrobbles: Number(summary.total_scrobbles),
    uniqueTracks: Number(uniqueCounts.unique_tracks),
    uniqueArtists: Number(uniqueCounts.unique_artists),
    lovedTracks: Number(lovedRow.loved_tracks),
    firstScrobbleUts: summary.first_uts,
    lastScrobbleUts: summary.last_uts,
    syncState: db.getLatestSyncState(),
    yearlyCounts: yearlyRows.map((r) => ({ year: r.year, count: Number(r.count) })),
  };
}

export function getForgottenFavorites(
  db: ScrobbleDatabase,
  options: ForgottenFavoritesOptions = {}
): ForgottenTrack[] {
  const minPlays = Math.max(1, Math.floor(options.minPlays ?? 10));
  const inactiveDays = Math.max(1, Math.floor(options.inactiveDays ?? 365));
  const maxRecentPlays = Math.max(0, Math.floor(options.maxRecentPlays ?? 0));
  const sortBy: ForgottenSortBy = options.sortBy ?? 'plays';
  const limit = Math.min(500, Math.max(1, Math.floor(options.limit ?? 100)));
  const nowUts = options.nowUts ?? Math.floor(Date.now() / 1000);
  const cutoffUts = nowUts - inactiveDays * 86400;
  const search = (options.search ?? '').trim().toLowerCase();

  const whereClauses: string[] = [];
  const params: Array<string | number> = [cutoffUts];

  if (search) {
    whereClauses.push('(artist_norm LIKE ? OR track_norm LIKE ?)');
    const pattern = `%${search}%`;
    params.push(pattern, pattern);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  params.push(minPlays, maxRecentPlays);

  let orderBySql = 'total_plays DESC, last_played_uts ASC';
  if (sortBy === 'last_played') {
    orderBySql = 'last_played_uts ASC, total_plays DESC';
  } else if (sortBy === 'rediscovery') {
    orderBySql = `(total_plays * ((? - last_played_uts) / 86400.0 / 365.0)) DESC, total_plays DESC`;
    params.push(nowUts);
  }

  params.push(limit);

  const sql = `
    SELECT
      artist_norm,
      track_norm,
      MIN(artist) AS display_artist,
      MIN(track) AS display_track,
      COUNT(*) AS total_plays,
      SUM(CASE WHEN uts >= ? THEN 1 ELSE 0 END) AS recent_plays,
      MIN(uts) AS first_played_uts,
      MAX(uts) AS last_played_uts,
      MAX(loved) AS is_loved,
      MAX(url) AS sample_url,
      GROUP_CONCAT(DISTINCT track) AS raw_variants
    FROM scrobbles
    ${whereSql}
    GROUP BY artist_norm, track_norm
    HAVING total_plays >= ? AND recent_plays <= ?
    ORDER BY ${orderBySql}
    LIMIT ?
  `;

  const rows = db.db.prepare(sql).all(...params) as Array<{
    artist_norm: string;
    track_norm: string;
    display_artist: string;
    display_track: string;
    total_plays: number;
    recent_plays: number;
    first_played_uts: number;
    last_played_uts: number;
    is_loved: number;
    sample_url: string;
    raw_variants: string | null;
  }>;

  return rows.map((row) => {
    const totalPlays = Number(row.total_plays);
    const lastPlayedUts = Number(row.last_played_uts);
    const daysSinceLastPlay = Math.max(0, Math.floor((nowUts - lastPlayedUts) / 86400));
    const rediscoveryScore = Number((totalPlays * (daysSinceLastPlay / 365)).toFixed(1));
    const variants = row.raw_variants
      ? row.raw_variants
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
      : [row.display_track];

    return {
      artist: row.display_artist,
      track: row.display_track,
      artistNorm: row.artist_norm,
      trackNorm: row.track_norm,
      totalPlays,
      recentPlays: Number(row.recent_plays),
      firstPlayedUts: Number(row.first_played_uts),
      lastPlayedUts,
      daysSinceLastPlay,
      rediscoveryScore,
      loved: Number(row.is_loved) === 1,
      variants,
      url: row.sample_url ?? '',
    };
  });
}

export function getTrackTimeline(
  db: ScrobbleDatabase,
  artistNorm: string,
  trackNorm: string
): TrackTimeline {
  const monthly = db.db
    .prepare(
      `SELECT
         strftime('%Y-%m', uts, 'unixepoch') AS month,
         COUNT(*) AS plays
       FROM scrobbles
       WHERE artist_norm = ? AND track_norm = ?
       GROUP BY month
       ORDER BY month ASC`
    )
    .all(artistNorm, trackNorm) as Array<{ month: string; plays: number }>;

  const variants = db.db
    .prepare(
      `SELECT
         track,
         album,
         COUNT(*) AS plays
       FROM scrobbles
       WHERE artist_norm = ? AND track_norm = ?
       GROUP BY track, album
       ORDER BY plays DESC`
    )
    .all(artistNorm, trackNorm) as Array<{ track: string; album: string; plays: number }>;

  return {
    artistNorm,
    trackNorm,
    monthly: monthly.map((m) => ({ month: m.month, plays: Number(m.plays) })),
    variants: variants.map((v) => ({
      track: v.track,
      album: v.album,
      plays: Number(v.plays),
    })),
  };
}
