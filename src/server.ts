import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, assertSyncCredentials } from './config.js';
import { ScrobbleDatabase } from './db.js';
import {
  getForgottenFavorites,
  getOverviewStats,
  getTrackTimeline,
  type ForgottenSortBy,
} from './analysis.js';
import { syncHistory } from './sync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function csvEscape(value: string | number | boolean): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseForgottenParams(url: URL) {
  const minPlays = Number(url.searchParams.get('minPlays') ?? '10');
  const inactiveDays = Number(url.searchParams.get('inactiveDays') ?? '365');
  const maxRecentPlays = Number(url.searchParams.get('maxRecentPlays') ?? '0');
  const limit = Number(url.searchParams.get('limit') ?? '100');
  const sortRaw = url.searchParams.get('sortBy') ?? 'plays';
  const sortBy: ForgottenSortBy =
    sortRaw === 'rediscovery' || sortRaw === 'last_played' ? sortRaw : 'plays';
  const search = url.searchParams.get('search') ?? '';

  return { minPlays, inactiveDays, maxRecentPlays, sortBy, search, limit };
}

export function startServer(): void {
  const config = loadConfig();
  const db = new ScrobbleDatabase(config.dbPath);
  let syncInProgress = false;

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      const pathname = reqUrl.pathname;

      if (req.method === 'GET' && pathname === '/api/stats') {
        const stats = getOverviewStats(db);
        sendJson(res, 200, { ...stats, syncInProgress });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/forgotten') {
        const params = parseForgottenParams(reqUrl);
        const tracks = getForgottenFavorites(db, params);
        sendJson(res, 200, { tracks, params });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/track-timeline') {
        const artistNorm = reqUrl.searchParams.get('artistNorm') ?? '';
        const trackNorm = reqUrl.searchParams.get('trackNorm') ?? '';
        if (!artistNorm || !trackNorm) {
          sendJson(res, 400, { error: 'Missing artistNorm or trackNorm' });
          return;
        }
        const timeline = getTrackTimeline(db, artistNorm, trackNorm);
        sendJson(res, 200, timeline);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/export.csv') {
        const params = parseForgottenParams(reqUrl);
        const tracks = getForgottenFavorites(db, { ...params, limit: 500 });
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

        const lines = tracks.map((t) =>
          [
            csvEscape(t.artist),
            csvEscape(t.track),
            t.totalPlays,
            t.recentPlays,
            new Date(t.firstPlayedUts * 1000).toISOString().slice(0, 10),
            new Date(t.lastPlayedUts * 1000).toISOString().slice(0, 10),
            t.daysSinceLastPlay,
            t.rediscoveryScore,
            t.loved,
          ].join(',')
        );

        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="forgotten-favorites.csv"',
        });
        res.end([header, ...lines].join('\n'));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/sync') {
        if (syncInProgress) {
          sendJson(res, 409, { error: 'A sync is already running.' });
          return;
        }
        const freshConfig = loadConfig();
        try {
          assertSyncCredentials(freshConfig);
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
          return;
        }

        syncInProgress = true;
        try {
          const result = await syncHistory({
            db,
            apiKey: freshConfig.apiKey,
            username: freshConfig.username,
            full: false,
          });
          sendJson(res, 200, result);
        } finally {
          syncInProgress = false;
        }
        return;
      }

      // Serve static files from public/
      const safePath = pathname === '/' ? '/index.html' : pathname;
      const resolvedPath = path.resolve(PUBLIC_DIR, `.${safePath}`);
      if (!resolvedPath.startsWith(PUBLIC_DIR) || !fs.existsSync(resolvedPath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const ext = path.extname(resolvedPath);
      const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      fs.createReadStream(resolvedPath).pipe(res);
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Internal server error' });
    }
  });

  server.listen(config.port, '127.0.0.1', () => {
    console.log(`Last.fm Analysis dashboard running at http://localhost:${config.port}`);
  });

  const shutdown = () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  startServer();
}
