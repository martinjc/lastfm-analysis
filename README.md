# Last.fm Listening History & Forgotten Favorites

A local TypeScript + SQLite app to download, cache, and analyze your full Last.fm listening history, starting with identifying **Forgotten Favorites**—tracks you used to play frequently but haven't listened to recently.

## Setup

1. Install dependencies:
   ```sh
   npm install
   ```
2. Create your `.env` file from the template:
   ```sh
   cp .env.example .env
   ```
3. Set `LASTFM_API_KEY` and `LASTFM_USERNAME` in `.env`.

## CLI Usage

- **Download / sync your history** (initial run downloads full history; subsequent runs fetch only new scrobbles):
  ```sh
  npm run sync
  ```
  Force a full re-sync:
  ```sh
  npm run sync -- --full
  ```

- **View cache summary**:
  ```sh
  npm run stats
  ```

- **Find forgotten favorites** in the terminal (or export to CSV):
  ```sh
  npm run forgotten -- --min-plays 15 --days 365 --sort rediscovery
  npm run forgotten -- --min-plays 10 --days 730 --csv forgotten.csv
  ```

## Web Dashboard

Start the local dashboard server:
```sh
npm run serve
```
Then open `http://localhost:3000` in your browser to view your listening overview, yearly chart, filterable Forgotten Favorites table, per-track monthly play history, and CSV export.

## Tests

```sh
npm run build && npm test
```
