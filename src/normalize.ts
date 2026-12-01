const SUFFIX_KEYWORDS = [
  String.raw`(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?`,
  String.raw`(?:super\s+)?deluxe(?:\s+edition|\s+version)?`,
  String.raw`expanded(?:\s+edition|\s+version)?`,
  String.raw`special(?:\s+edition|\s+version)?`,
  String.raw`(?:\d+(?:st|nd|rd|th)\s+)?anniversary(?:\s+edition|\s+version)?`,
  String.raw`collector'?s(?:\s+edition|\s+version)?`,
  String.raw`bonus\s+track(?:\s+version|\s+edition)?`,
  String.raw`live(?:\s+(?:at|in|from|on)\s+.*|\s+\d{4}.*)?`,
  String.raw`single(?:\s+version|\s+edit)?`,
  String.raw`album(?:\s+version)?`,
  String.raw`radio(?:\s+edit|\s+mix|\s+version)?`,
  String.raw`acoustic(?:\s+version)?`,
  String.raw`demo(?:\s+version)?`,
  String.raw`instrumental(?:\s+version)?`,
  String.raw`original(?:\s+mix|\s+version)?`,
  String.raw`extended(?:\s+mix|\s+version)?`,
  String.raw`mono(?:\s+(?:version|mix))?`,
  String.raw`stereo(?:\s+(?:version|mix))?`,
  String.raw`(?:feat|ft|featuring)\.?\s+.*`,
];

const KEYWORD_GROUP = `(?:${SUFFIX_KEYWORDS.join('|')})`;
const PAREN_SUFFIX_RE = new RegExp(String.raw`\s*\(\s*${KEYWORD_GROUP}\s*\)\s*$`, 'i');
const BRACKET_SUFFIX_RE = new RegExp(String.raw`\s*\[\s*${KEYWORD_GROUP}\s*\]\s*$`, 'i');
const DASH_SUFFIX_RE = new RegExp(String.raw`\s+[-–—]\s+${KEYWORD_GROUP}\s*$`, 'i');

function baseClean(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeArtist(artist: string): string {
  return baseClean(artist);
}

export function normalizeTrack(track: string): string {
  const cleaned = baseClean(track);
  let current = cleaned;

  // Strip stacked edition/feature suffixes from the end, e.g. "(Live) [Remastered 2020]"
  while (true) {
    const next = current
      .replace(PAREN_SUFFIX_RE, '')
      .replace(BRACKET_SUFFIX_RE, '')
      .replace(DASH_SUFFIX_RE, '')
      .trim();

    if (next === current) {
      break;
    }
    current = next;
  }

  return current.length > 0 ? current : cleaned;
}
