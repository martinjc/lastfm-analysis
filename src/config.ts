import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

export interface AppConfig {
  apiKey: string;
  username: string;
  dbPath: string;
  port: number;
}

export function loadConfig(overrides?: { username?: string; dbPath?: string }): AppConfig {
  const apiKey = (process.env.LASTFM_API_KEY ?? '').trim();
  const username = (overrides?.username ?? process.env.LASTFM_USERNAME ?? '').trim();
  const dbPath = path.resolve(overrides?.dbPath ?? process.env.DB_PATH ?? './data/lastfm.db');
  const portRaw = Number(process.env.PORT ?? '3000');
  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 3000;

  return {
    apiKey,
    username,
    dbPath,
    port,
  };
}

export function assertSyncCredentials(config: AppConfig): void {
  if (!config.apiKey || config.apiKey === 'your_api_key_here') {
    throw new Error(
      'Missing LASTFM_API_KEY. Copy .env.example to .env and set your Last.fm API key.'
    );
  }
  if (!config.username || config.username === 'your_lastfm_username') {
    throw new Error(
      'Missing LASTFM_USERNAME. Set LASTFM_USERNAME in .env or pass --user <username>.'
    );
  }
}
