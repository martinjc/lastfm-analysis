import fs from 'node:fs';
import { loadConfig, assertSyncCredentials } from './config.js';
import { ScrobbleDatabase } from './db.js';
import { syncHistory } from './sync.js';
import {
  getForgottenFavorites,
  getOverviewStats,
  type ForgottenSortBy,
} from './analysis.js';

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function formatDate(uts: number | null): string {
  if (!uts) return 'N/A';
  return new Date(uts * 1000).toISOString().slice(0, 10);
}

function csvEscape(value: string | number | boolean): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function printHelp(): void {
  console.log(`lastfm-analysis CLI

Usage:
  npm run sync -- [--full] [--user <username>]
  npm run stats
  npm run forgotten -- [--min-plays 10] [--days 365] [--max-recent 0] [--sort plays|rediscovery|last_played] [--limit 50] [--search <text>] [--csv <file>]
`);
}

async function main(): Promise<void> {
  const [command = 'help', ...args] = process.argv.slice(2);

  if (command === 'help' || command === '--help' || command === '-h') {
    printHelp();
    return;
  }

  const userOverride = getFlagValue(args, '--user');
  const config = loadConfig({ username: userOverride });
  const db = new ScrobbleDatabase(config.dbPath);

  try {
    if (command === 'sync') {
      assertSyncCredentials(config);
      const full = hasFlag(args, '--full');
      console.log(`Syncing Last.fm history for "${config.username}" (mode: ${full ? 'full' : 'auto'})...`);

      const result = await syncHistory({
        db,
        apiKey: config.apiKey,
        username: config.username,
        full,
        onProgress: (p) => {
          const pct = p.totalPages > 0 ? Math.round((p.page / p.totalPages) * 100) : 100;
          process.stdout.write(
            `\r[${p.mode}] Page ${p.page}/${p.totalPages} (${pct}%) — fetched ${p.fetchedInRun} scrobbles`
          );
        },
      });

      console.log('\nSync complete:');
      console.log(`  Mode: ${result.mode}`);
      console.log(`  Pages fetched: ${result.pagesFetched}`);
      console.log(`  Scrobbles fetched: ${result.scrobblesFetched}`);
      console.log(`  Total cached in SQLite: ${result.totalCached}`);
      console.log(`  Latest scrobble date: ${formatDate(result.latestUts)}`);
      return;
    }

    if (command === 'stats') {
      const stats = getOverviewStats(db);
      console.log('Last.fm Local Cache Summary:');
      console.log(`  Database: ${config.dbPath}`);
      console.log(`  User: ${stats.syncState?.username ?? (config.username || 'N/A')}`);
      console.log(`  Last sync: ${stats.syncState?.lastSyncAt ?? 'Never'}`);
      console.log(`  Total scrobbles: ${stats.totalScrobbles.toLocaleString()}`);
      console.log(`  Unique normalized tracks: ${stats.uniqueTracks.toLocaleString()}`);
      console.log(`  Unique artists: ${stats.uniqueArtists.toLocaleString()}`);
      console.log(`  Loved tracks: ${stats.lovedTracks.toLocaleString()}`);
      console.log(
        `  Date range: ${formatDate(stats.firstScrobbleUts)} -> ${formatDate(stats.lastScrobbleUts)}`
      );
      return;
    }

    if (command === 'forgotten') {
      const minPlays = Number(getFlagValue(args, '--min-plays') ?? 10);
      const inactiveDays = Number(getFlagValue(args, '--days') ?? 365);
      const maxRecentPlays = Number(getFlagValue(args, '--max-recent') ?? 0);
      const sortBy = (getFlagValue(args, '--sort') ?? 'plays') as ForgottenSortBy;
      const limit = Number(getFlagValue(args, '--limit') ?? 50);
      const search = getFlagValue(args, '--search');
      const csvPath = getFlagValue(args, '--csv');

      const results = getForgottenFavorites(db, {
        minPlays,
        inactiveDays,
        maxRecentPlays,
        sortBy,
        limit,
        search,
      });

      if (csvPath) {
        const header = [
          'artist',
          'track',
          'total_plays',
          'recent_plays',
          'first_played',
          'last_played',
          'days_since_last_play',
          'rediscovery_score',
          'loved',
        ].join(',');
        const lines = results.map((r) =>
          [
            csvEscape(r.artist),
            csvEscape(r.track),
            r.totalPlays,
            r.recentPlays,
            formatDate(r.firstPlayedUts),
            formatDate(r.lastPlayedUts),
            r.daysSinceLastPlay,
            r.rediscoveryScore,
            r.loved,
          ].join(',')
        );
        fs.writeFileSync(csvPath, [header, ...lines].join('\n'), 'utf8');
        console.log(`Exported ${results.length} forgotten favorites to ${csvPath}`);
        return;
      }

      if (results.length === 0) {
        console.log('No matching forgotten favorites found.');
        return;
      }

      console.table(
        results.map((r) => ({
          Artist: r.artist,
          Track: r.track,
          Plays: r.totalPlays,
          LastPlayed: formatDate(r.lastPlayedUts),
          DaysAgo: r.daysSinceLastPlay,
          Score: r.rediscoveryScore,
          Loved: r.loved ? 'Yes' : '',
        }))
      );
      return;
    }

    console.error(`Unknown command: ${command}`);
    printHelp();
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
