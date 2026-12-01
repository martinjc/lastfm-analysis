import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeArtist, normalizeTrack } from './normalize.js';

export interface ScrobbleInput {
  uts: number;
  artist: string;
  track: string;
  album: string;
  loved: boolean;
  artistMbid?: string;
  trackMbid?: string;
  albumMbid?: string;
  url?: string;
}

export interface SyncState {
  username: string;
  lastSyncedUts: number | null;
  oldestSyncedUts: number | null;
  lastSyncAt: string | null;
  totalRemoteScrobbles: number | null;
}

export class ScrobbleDatabase {
  public readonly db: DatabaseSync;

  constructor(dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS scrobbles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uts INTEGER NOT NULL,
        artist TEXT NOT NULL,
        track TEXT NOT NULL,
        album TEXT NOT NULL DEFAULT '',
        artist_norm TEXT NOT NULL,
        track_norm TEXT NOT NULL,
        loved INTEGER NOT NULL DEFAULT 0,
        artist_mbid TEXT NOT NULL DEFAULT '',
        track_mbid TEXT NOT NULL DEFAULT '',
        album_mbid TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL DEFAULT ''
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_scrobbles_unique
        ON scrobbles (uts, artist, track);

      CREATE INDEX IF NOT EXISTS idx_scrobbles_norm
        ON scrobbles (artist_norm, track_norm);

      CREATE INDEX IF NOT EXISTS idx_scrobbles_uts
        ON scrobbles (uts);

      CREATE TABLE IF NOT EXISTS sync_state (
        username TEXT PRIMARY KEY,
        last_synced_uts INTEGER,
        oldest_synced_uts INTEGER,
        last_sync_at TEXT,
        total_remote_scrobbles INTEGER
      );
    `);
  }

  public close(): void {
    this.db.close();
  }

  public insertScrobbles(items: ScrobbleInput[]): number {
    if (items.length === 0) return 0;

    const stmt = this.db.prepare(`
      INSERT INTO scrobbles (
        uts, artist, track, album, artist_norm, track_norm,
        loved, artist_mbid, track_mbid, album_mbid, url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uts, artist, track) DO UPDATE SET
        loved = MAX(scrobbles.loved, excluded.loved),
        album = CASE WHEN scrobbles.album = '' THEN excluded.album ELSE scrobbles.album END,
        artist_norm = excluded.artist_norm,
        track_norm = excluded.track_norm
    `);

    let changes = 0;
    this.db.exec('BEGIN');
    try {
      for (const item of items) {
        const res = stmt.run(
          item.uts,
          item.artist,
          item.track,
          item.album,
          normalizeArtist(item.artist),
          normalizeTrack(item.track),
          item.loved ? 1 : 0,
          item.artistMbid ?? '',
          item.trackMbid ?? '',
          item.albumMbid ?? '',
          item.url ?? ''
        );
        changes += Number(res.changes);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return changes;
  }

  public getSyncState(username: string): SyncState | null {
    const row = this.db
      .prepare(
        `SELECT username, last_synced_uts, oldest_synced_uts, last_sync_at, total_remote_scrobbles
         FROM sync_state WHERE username = ?`
      )
      .get(username) as
      | {
          username: string;
          last_synced_uts: number | null;
          oldest_synced_uts: number | null;
          last_sync_at: string | null;
          total_remote_scrobbles: number | null;
        }
      | undefined;

    if (!row) return null;
    return {
      username: row.username,
      lastSyncedUts: row.last_synced_uts,
      oldestSyncedUts: row.oldest_synced_uts,
      lastSyncAt: row.last_sync_at,
      totalRemoteScrobbles: row.total_remote_scrobbles,
    };
  }

  public getLatestSyncState(): SyncState | null {
    const row = this.db
      .prepare(
        `SELECT username, last_synced_uts, oldest_synced_uts, last_sync_at, total_remote_scrobbles
         FROM sync_state ORDER BY last_sync_at DESC LIMIT 1`
      )
      .get() as
      | {
          username: string;
          last_synced_uts: number | null;
          oldest_synced_uts: number | null;
          last_sync_at: string | null;
          total_remote_scrobbles: number | null;
        }
      | undefined;

    if (!row) return null;
    return {
      username: row.username,
      lastSyncedUts: row.last_synced_uts,
      oldestSyncedUts: row.oldest_synced_uts,
      lastSyncAt: row.last_sync_at,
      totalRemoteScrobbles: row.total_remote_scrobbles,
    };
  }

  public updateSyncState(state: {
    username: string;
    lastSyncedUts?: number | null;
    oldestSyncedUts?: number | null;
    totalRemoteScrobbles?: number | null;
  }): void {
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO sync_state (
           username, last_synced_uts, oldest_synced_uts, last_sync_at, total_remote_scrobbles
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(username) DO UPDATE SET
           last_synced_uts = COALESCE(excluded.last_synced_uts, sync_state.last_synced_uts),
           oldest_synced_uts = COALESCE(excluded.oldest_synced_uts, sync_state.oldest_synced_uts),
           last_sync_at = excluded.last_sync_at,
           total_remote_scrobbles = COALESCE(excluded.total_remote_scrobbles, sync_state.total_remote_scrobbles)`
      )
      .run(
        state.username,
        state.lastSyncedUts ?? null,
        state.oldestSyncedUts ?? null,
        nowIso,
        state.totalRemoteScrobbles ?? null
      );
  }

  public getMaxCachedUts(): number | null {
    const row = this.db.prepare('SELECT MAX(uts) AS max_uts FROM scrobbles').get() as {
      max_uts: number | null;
    };
    return row.max_uts ?? null;
  }

  public getMinCachedUts(): number | null {
    const row = this.db.prepare('SELECT MIN(uts) AS min_uts FROM scrobbles').get() as {
      min_uts: number | null;
    };
    return row.min_uts ?? null;
  }
}
