import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeArtist, normalizeTrack } from '../src/normalize.ts';
import { parseRawTracks } from '../src/lastfm.ts';
import { ScrobbleDatabase } from '../src/db.ts';
import {
  getForgottenFavorites,
  getOverviewStats,
  getTrackTimeline,
} from '../src/analysis.ts';

describe('track and artist normalization', () => {
  it('strips edition, remaster, live, and feature suffixes', () => {
    assert.equal(normalizeTrack('Paranoid Android (Remastered)'), 'paranoid android');
    assert.equal(normalizeTrack('Paranoid Android - 2017 Remaster'), 'paranoid android');
    assert.equal(normalizeTrack('Creep [Acoustic]'), 'creep');
    assert.equal(
      normalizeTrack('Everlong (Live at Wembley) [Deluxe Edition]'),
      'everlong'
    );
    assert.equal(normalizeTrack('Stan (feat. Dido)'), 'stan');
  });

  it('preserves meaningful parentheticals that are not edition suffixes', () => {
    assert.equal(normalizeTrack('Another Brick in the Wall (Part 2)'), 'another brick in the wall (part 2)');
    assert.equal(normalizeArtist('  Radiohead  '), 'radiohead');
  });
});

describe('Last.fm payload parsing', () => {
  it('skips nowplaying tracks and handles single-object track payloads', () => {
    const parsed = parseRawTracks([
      {
        name: 'Current Song',
        artist: { name: 'Some Artist' },
        '@attr': { nowplaying: 'true' },
      },
      {
        name: 'Past Song',
        artist: { name: 'Past Artist' },
        album: { '#text': 'Past Album' },
        loved: '1',
        date: { uts: '1700000000' },
      },
    ]);

    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].artist, 'Past Artist');
    assert.equal(parsed[0].track, 'Past Song');
    assert.equal(parsed[0].loved, true);
    assert.equal(parsed[0].uts, 1700000000);

    const single = parseRawTracks({
      name: 'Solo Object',
      artist: { '#text': 'Fallback Artist' },
      date: { uts: '1700000100' },
    });
    assert.equal(single.length, 1);
    assert.equal(single[0].artist, 'Fallback Artist');
  });
});

describe('SQLite cache and forgotten favorites analysis', () => {
  it('merges normalized track variants and finds forgotten favorites', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lastfm-test-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const db = new ScrobbleDatabase(dbPath);

    try {
      const nowUts = 1_800_000_000;
      const twoYearsAgo = nowUts - 730 * 86400;
      const tenDaysAgo = nowUts - 10 * 86400;

      // Forgotten favorite with two different edition names (3 + 2 = 5 plays)
      db.insertScrobbles([
        { uts: twoYearsAgo + 1, artist: 'Radiohead', track: 'Let Down', album: 'OK Computer', loved: true },
        { uts: twoYearsAgo + 2, artist: 'Radiohead', track: 'Let Down', album: 'OK Computer', loved: false },
        { uts: twoYearsAgo + 3, artist: 'Radiohead', track: 'Let Down', album: 'OK Computer', loved: false },
        { uts: twoYearsAgo + 4, artist: 'radiohead', track: 'Let Down (Remastered)', album: 'OKNOTOK', loved: false },
        { uts: twoYearsAgo + 5, artist: 'Radiohead', track: 'Let Down (Remastered)', album: 'OKNOTOK', loved: false },
        // Duplicate timestamp should not double-count
        { uts: twoYearsAgo + 5, artist: 'Radiohead', track: 'Let Down (Remastered)', album: 'OKNOTOK', loved: false },
      ]);

      // Recently played favorite (should be excluded when inactiveDays = 365, maxRecentPlays = 0)
      db.insertScrobbles([
        { uts: twoYearsAgo + 10, artist: 'Daft Punk', track: 'Digital Love', album: 'Discovery', loved: false },
        { uts: twoYearsAgo + 11, artist: 'Daft Punk', track: 'Digital Love', album: 'Discovery', loved: false },
        { uts: twoYearsAgo + 12, artist: 'Daft Punk', track: 'Digital Love', album: 'Discovery', loved: false },
        { uts: twoYearsAgo + 13, artist: 'Daft Punk', track: 'Digital Love', album: 'Discovery', loved: false },
        { uts: tenDaysAgo, artist: 'Daft Punk', track: 'Digital Love', album: 'Discovery', loved: false },
      ]);

      const stats = getOverviewStats(db);
      assert.equal(stats.totalScrobbles, 10);
      assert.equal(stats.uniqueTracks, 2);
      assert.equal(stats.uniqueArtists, 2);
      assert.equal(stats.lovedTracks, 1);

      const forgotten = getForgottenFavorites(db, {
        minPlays: 5,
        inactiveDays: 365,
        maxRecentPlays: 0,
        nowUts,
      });

      assert.equal(forgotten.length, 1);
      assert.equal(forgotten[0].trackNorm, 'let down');
      assert.equal(forgotten[0].totalPlays, 5);
      assert.equal(forgotten[0].loved, true);
      assert.equal(forgotten[0].variants.length, 2);

      const timeline = getTrackTimeline(db, 'radiohead', 'let down');
      assert.equal(timeline.variants.length, 2);
      assert.ok(timeline.monthly.length >= 1);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
