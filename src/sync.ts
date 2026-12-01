import { ScrobbleDatabase } from './db.js';
import { fetchRecentTracksPage, sleep } from './lastfm.js';

export interface SyncProgress {
  mode: 'full' | 'incremental';
  page: number;
  totalPages: number;
  fetchedInRun: number;
  insertedOrUpdated: number;
  totalRemote: number;
}

export interface SyncResult {
  mode: 'full' | 'incremental';
  pagesFetched: number;
  scrobblesFetched: number;
  scrobblesInsertedOrUpdated: number;
  totalCached: number;
  latestUts: number | null;
}

export interface SyncOptions {
  db: ScrobbleDatabase;
  apiKey: string;
  username: string;
  full?: boolean;
  delayMs?: number;
  onProgress?: (progress: SyncProgress) => void;
}

export async function syncHistory(options: SyncOptions): Promise<SyncResult> {
  const { db, apiKey, username, full = false, delayMs = 300, onProgress } = options;

  const existingMaxUts = db.getMaxCachedUts();
  const mode: 'full' | 'incremental' = full || existingMaxUts === null ? 'full' : 'incremental';

  // Lock the upper timestamp bound so new scrobbles during sync don't cause page drift.
  const toUts = Math.floor(Date.now() / 1000);
  const fromUts = mode === 'incremental' && existingMaxUts !== null ? existingMaxUts : undefined;

  const firstPage = await fetchRecentTracksPage({
    apiKey,
    username,
    page: 1,
    limit: 200,
    from: fromUts,
    to: toUts,
  });

  const totalPages = Math.max(firstPage.totalPages, firstPage.scrobbles.length > 0 ? 1 : 0);
  let scrobblesFetched = firstPage.scrobbles.length;
  let scrobblesInsertedOrUpdated = db.insertScrobbles(firstPage.scrobbles);

  onProgress?.({
    mode,
    page: 1,
    totalPages,
    fetchedInRun: scrobblesFetched,
    insertedOrUpdated: scrobblesInsertedOrUpdated,
    totalRemote: firstPage.total,
  });

  for (let page = 2; page <= totalPages; page++) {
    await sleep(delayMs);
    const result = await fetchRecentTracksPage({
      apiKey,
      username,
      page,
      limit: 200,
      from: fromUts,
      to: toUts,
    });

    scrobblesFetched += result.scrobbles.length;
    scrobblesInsertedOrUpdated += db.insertScrobbles(result.scrobbles);

    onProgress?.({
      mode,
      page,
      totalPages,
      fetchedInRun: scrobblesFetched,
      insertedOrUpdated: scrobblesInsertedOrUpdated,
      totalRemote: result.total,
    });
  }

  const latestUts = db.getMaxCachedUts();
  const oldestUts = db.getMinCachedUts();
  const countRow = db.db.prepare('SELECT COUNT(*) AS count FROM scrobbles').get() as {
    count: number;
  };

  db.updateSyncState({
    username,
    lastSyncedUts: latestUts,
    oldestSyncedUts: oldestUts,
    totalRemoteScrobbles: mode === 'full' ? firstPage.total : undefined,
  });

  return {
    mode,
    pagesFetched: totalPages,
    scrobblesFetched,
    scrobblesInsertedOrUpdated,
    totalCached: Number(countRow.count),
    latestUts,
  };
}
