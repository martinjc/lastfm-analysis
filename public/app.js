const syncMetaEl = document.getElementById('syncMeta');
const syncBtn = document.getElementById('syncBtn');
const exportLink = document.getElementById('exportLink');
const statTotalScrobbles = document.getElementById('statTotalScrobbles');
const statUniqueTracks = document.getElementById('statUniqueTracks');
const statUniqueArtists = document.getElementById('statUniqueArtists');
const statDateRange = document.getElementById('statDateRange');
const yearlyChart = document.getElementById('yearlyChart');
const filterForm = document.getElementById('filterForm');
const resultCount = document.getElementById('resultCount');
const statusBanner = document.getElementById('statusBanner');
const forgottenBody = document.getElementById('forgottenBody');
const trackDialog = document.getElementById('trackDialog');
const dialogTitle = document.getElementById('dialogTitle');
const dialogSubtitle = document.getElementById('dialogSubtitle');
const dialogBody = document.getElementById('dialogBody');

// Fallback for browsers without closedby attribute support
if (trackDialog && !('closedBy' in HTMLDialogElement.prototype)) {
  trackDialog.addEventListener('click', (event) => {
    if (event.target !== trackDialog) return;
    const rect = trackDialog.getBoundingClientRect();
    const isDialogContent =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!isDialogContent) {
      trackDialog.close();
    }
  });
}

function formatDate(uts) {
  if (!uts) return 'N/A';
  return new Date(uts * 1000).toISOString().slice(0, 10);
}

function getServiceLinks(artist, track) {
  const query = encodeURIComponent(`${artist} ${track}`);
  return {
    spotify: `https://open.spotify.com/search/${query}/tracks`,
    deezer: `https://www.deezer.com/search/${query}/track`,
  };
}

function createServiceIconSvg(service) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');

  if (service === 'spotify') {
    svg.setAttribute('fill', 'currentColor');
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute(
      'd',
      'M12 1.5C6.2 1.5 1.5 6.2 1.5 12S6.2 22.5 12 22.5 22.5 17.8 22.5 12 17.8 1.5 12 1.5zm4.8 15.1c-.2.3-.6.4-.9.2-2.5-1.5-5.6-1.9-9.3-1-.4.1-.7-.2-.8-.5-.1-.4.2-.7.5-.8 4-.9 7.5-.5 10.3 1.2.3.2.4.6.2.9zm1.3-2.9c-.2.4-.7.5-1.1.3-2.8-1.7-7.1-2.2-10.4-1.2-.4.1-.9-.1-1-.5-.1-.4.1-.9.5-1 3.8-1.1 8.5-.6 11.7 1.4.4.2.5.7.3 1zm.1-3c-3.4-2-9-2.2-12.2-1.2-.5.2-1-.1-1.2-.6-.2-.5.1-1 .6-1.2 3.7-1.1 9.9-.9 13.8 1.4.5.3.6.9.3 1.3-.3.4-.9.6-1.3.3z'
    );
    svg.appendChild(path);
    return svg;
  }

  // Deezer-style equalizer bars icon
  svg.setAttribute('fill', 'currentColor');
  const bars = [
    { x: 2, y: 14, w: 3.2, h: 6 },
    { x: 6.8, y: 10, w: 3.2, h: 10 },
    { x: 11.6, y: 6, w: 3.2, h: 14 },
    { x: 16.4, y: 11, w: 3.2, h: 9 },
  ];
  for (const b of bars) {
    const rect = document.createElementNS(svgNS, 'rect');
    rect.setAttribute('x', String(b.x));
    rect.setAttribute('y', String(b.y));
    rect.setAttribute('width', String(b.w));
    rect.setAttribute('height', String(b.h));
    rect.setAttribute('rx', '1');
    svg.appendChild(rect);
  }
  return svg;
}

function createServiceIconLink(service, label, href) {
  const link = document.createElement('a');
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.className = `icon-link icon-link-${service}`;
  link.title = label;
  link.setAttribute('aria-label', label);
  link.appendChild(createServiceIconSvg(service));
  return link;
}

function createServiceLink(label, href) {
  const link = document.createElement('a');
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.className = 'btn btn-secondary btn-sm';
  link.style.textDecoration = 'none';
  link.textContent = label;
  return link;
}

function showStatus(message) {
  if (!message) {
    statusBanner.hidden = true;
    statusBanner.textContent = '';
    return;
  }
  statusBanner.hidden = false;
  statusBanner.textContent = message;
}

function getFilterQueryString() {
  const formData = new FormData(filterForm);
  const params = new URLSearchParams();
  for (const [key, value] of formData.entries()) {
    params.set(key, String(value));
  }
  return params.toString();
}

function renderYearlyChart(yearlyCounts) {
  yearlyChart.replaceChildren();
  if (!yearlyCounts || yearlyCounts.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'subtitle';
    empty.textContent = 'No scrobbles cached yet. Run `npm run sync` or click "Sync New Scrobbles".';
    yearlyChart.appendChild(empty);
    return;
  }

  const maxCount = Math.max(...yearlyCounts.map((y) => y.count), 1);
  for (const item of yearlyCounts) {
    const col = document.createElement('div');
    col.className = 'year-col';

    const countEl = document.createElement('span');
    countEl.className = 'year-count';
    countEl.textContent = item.count.toLocaleString();

    const barWrap = document.createElement('div');
    barWrap.className = 'year-bar-wrap';

    const bar = document.createElement('div');
    bar.className = 'year-bar';
    bar.style.height = `${Math.max(4, Math.round((item.count / maxCount) * 100))}%`;
    bar.title = `${item.year}: ${item.count.toLocaleString()} scrobbles`;
    barWrap.appendChild(bar);

    const label = document.createElement('span');
    label.className = 'year-label';
    label.textContent = item.year;

    col.append(countEl, barWrap, label);
    yearlyChart.appendChild(col);
  }
}

async function loadStats() {
  const res = await fetch('/api/stats');
  const data = await res.json();

  statTotalScrobbles.textContent = data.totalScrobbles.toLocaleString();
  statUniqueTracks.textContent = data.uniqueTracks.toLocaleString();
  statUniqueArtists.textContent = data.uniqueArtists.toLocaleString();
  statDateRange.textContent =
    data.firstScrobbleUts && data.lastScrobbleUts
      ? `${formatDate(data.firstScrobbleUts)} → ${formatDate(data.lastScrobbleUts)}`
      : 'No data';

  if (data.syncState) {
    const syncDate = data.syncState.lastSyncAt
      ? new Date(data.syncState.lastSyncAt).toLocaleString()
      : 'Never';
    syncMetaEl.textContent = `User: ${data.syncState.username} · Last synced: ${syncDate}`;
  } else {
    syncMetaEl.textContent = 'No local cache yet — configure .env and sync your history.';
  }

  renderYearlyChart(data.yearlyCounts);
}

async function openTrackTimeline(track) {
  dialogTitle.textContent = `${track.artist} — ${track.track}`;
  dialogSubtitle.textContent = `${track.totalPlays} total plays · Last played ${formatDate(track.lastPlayedUts)} (${track.daysSinceLastPlay} days ago)`;
  dialogBody.textContent = 'Loading timeline…';
  trackDialog.showModal();

  const params = new URLSearchParams({
    artistNorm: track.artistNorm,
    trackNorm: track.trackNorm,
  });
  const res = await fetch(`/api/track-timeline?${params.toString()}`);
  const data = await res.json();

  dialogBody.replaceChildren();

  const barsHeading = document.createElement('h4');
  barsHeading.textContent = 'Monthly Play History';
  barsHeading.style.margin = '0';

  const barsContainer = document.createElement('div');
  barsContainer.className = 'timeline-bars';
  const maxPlays = Math.max(...data.monthly.map((m) => m.plays), 1);
  for (const m of data.monthly) {
    const bar = document.createElement('div');
    bar.className = 'timeline-bar';
    bar.style.height = `${Math.max(4, Math.round((m.plays / maxPlays) * 100))}%`;
    bar.title = `${m.month}: ${m.plays} plays`;
    barsContainer.appendChild(bar);
  }

  const variantsHeading = document.createElement('h4');
  variantsHeading.textContent = 'Matched Versions / Albums';
  variantsHeading.style.margin = '0';

  const list = document.createElement('ul');
  list.className = 'variants-list';
  for (const v of data.variants) {
    const li = document.createElement('li');
    const albumText = v.album ? ` (${v.album})` : '';
    li.textContent = `${v.track}${albumText} — ${v.plays} plays`;
    list.appendChild(li);
  }

  const links = getServiceLinks(track.artist, track.track);
  const linksRow = document.createElement('div');
  linksRow.className = 'row-actions';
  linksRow.append(
    createServiceLink('Open in Spotify', links.spotify),
    createServiceLink('Open in Deezer', links.deezer)
  );

  dialogBody.append(linksRow, barsHeading, barsContainer, variantsHeading, list);
}

async function loadForgottenFavorites() {
  const qs = getFilterQueryString();
  exportLink.href = `/api/export.csv?${qs}`;

  const res = await fetch(`/api/forgotten?${qs}`);
  const data = await res.json();
  const tracks = data.tracks ?? [];

  resultCount.textContent = `${tracks.length} tracks`;
  forgottenBody.replaceChildren();

  if (tracks.length === 0) {
    showStatus('No tracks match the current filters. Try lowering Min total plays or Inactive days.');
    return;
  }

  showStatus('');

  for (const track of tracks) {
    const tr = document.createElement('tr');

    const trackTh = document.createElement('th');
    trackTh.scope = 'row';

    const trackCell = document.createElement('div');
    trackCell.className = 'track-cell';

    const titleRow = document.createElement('div');
    titleRow.className = 'track-title-row';

    const titleText = document.createElement('span');
    titleText.textContent = track.track;
    titleRow.appendChild(titleText);

    if (track.loved) {
      const lovedSpan = document.createElement('span');
      lovedSpan.className = 'loved-pill';
      lovedSpan.textContent = '♥';
      lovedSpan.title = 'Loved track';
      titleRow.appendChild(lovedSpan);
    }

    const links = getServiceLinks(track.artist, track.track);
    const iconsWrap = document.createElement('span');
    iconsWrap.className = 'track-icons';
    iconsWrap.append(
      createServiceIconLink('spotify', `Search "${track.track}" by ${track.artist} on Spotify`, links.spotify),
      createServiceIconLink('deezer', `Search "${track.track}" by ${track.artist} on Deezer`, links.deezer)
    );
    titleRow.appendChild(iconsWrap);
    trackCell.appendChild(titleRow);

    if (track.variants.length > 1) {
      const note = document.createElement('span');
      note.className = 'variants-note';
      note.textContent = `${track.variants.length} merged versions`;
      trackCell.appendChild(note);
    }
    trackTh.appendChild(trackCell);

    const artistTd = document.createElement('td');
    artistTd.textContent = track.artist;

    const playsTd = document.createElement('td');
    playsTd.className = 'num';
    playsTd.textContent = String(track.totalPlays);

    const lastPlayedTd = document.createElement('td');
    lastPlayedTd.textContent = formatDate(track.lastPlayedUts);

    const daysAgoTd = document.createElement('td');
    daysAgoTd.className = 'num';
    daysAgoTd.textContent = track.daysSinceLastPlay.toLocaleString();

    const scoreTd = document.createElement('td');
    scoreTd.className = 'num';
    scoreTd.textContent = String(track.rediscoveryScore);

    const actionTd = document.createElement('td');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm';
    btn.textContent = 'Timeline';
    btn.addEventListener('click', () => openTrackTimeline(track));
    actionTd.appendChild(btn);

    tr.append(trackTh, artistTd, playsTd, lastPlayedTd, daysAgoTd, scoreTd, actionTd);
    forgottenBody.appendChild(tr);
  }
}

filterForm.addEventListener('submit', (event) => {
  event.preventDefault();
  loadForgottenFavorites();
});

syncBtn.addEventListener('click', async () => {
  syncBtn.disabled = true;
  syncBtn.textContent = 'Syncing…';
  showStatus('Syncing new scrobbles from Last.fm…');
  try {
    const res = await fetch('/api/sync', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      showStatus(`Sync error: ${data.error ?? 'Unknown error'}`);
      return;
    }
    showStatus(
      `Sync complete (${data.mode}): fetched ${data.scrobblesFetched} scrobbles. Total cached: ${data.totalCached.toLocaleString()}.`
    );
    await Promise.all([loadStats(), loadForgottenFavorites()]);
  } catch (err) {
    showStatus(`Sync failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    syncBtn.disabled = false;
    syncBtn.textContent = 'Sync New Scrobbles';
  }
});

Promise.all([loadStats(), loadForgottenFavorites()]);
