export const CARD_SHARE = 0.6;

type MapRegion = { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number };

function within(value: number, limit: number, fallback: number) {
  return Number.isFinite(value) ? Math.min(limit, Math.max(-limit, value)) : fallback;
}

function span(value: number, limit: number, fallback: number) {
  return Number.isFinite(value) && value > 0 ? Math.min(limit, value) : fallback;
}

export function validRegion(region: MapRegion, fallback: MapRegion): MapRegion {
  const latitudeDelta = span(region.latitudeDelta, 180, fallback.latitudeDelta);
  const longitudeDelta = span(region.longitudeDelta, 360, fallback.longitudeDelta);
  return {
    latitude: within(within(region.latitude, 90, fallback.latitude), 90 - latitudeDelta / 2, 0),
    longitude: within(region.longitude, 180, fallback.longitude),
    latitudeDelta,
    longitudeDelta,
  };
}

const MERCATOR_LIMIT = 85.0511287798;
const DEGREE = Math.PI / 180;

export function mercatorY(latitude: number) {
  const lat = Math.min(MERCATOR_LIMIT, Math.max(-MERCATOR_LIMIT, latitude));
  return Math.log(Math.tan(Math.PI / 4 + (lat * DEGREE) / 2)) / DEGREE;
}

export function mercatorLatitude(y: number) {
  return (2 * Math.atan(Math.exp(y * DEGREE)) - Math.PI / 2) / DEGREE;
}

export const MERCATOR_EDGE = mercatorY(90);

export function wrapLongitude(longitude: number) {
  return ((((longitude + 180) % 360) + 360) % 360) - 180;
}

export function screenDegrees(region: MapRegion, size: { width: number; height: number }) {
  const perLng = region.longitudeDelta / size.width;
  const spanY = mercatorY(region.latitude + region.latitudeDelta / 2) - mercatorY(region.latitude - region.latitudeDelta / 2);
  const pastPole = region.latitudeDelta > 0 && !(spanY > 0);
  return { perLng, perY: pastPole ? perLng : spanY / size.height };
}
export const MIN_LIST_PT = 72;
const SUMMARY_TOP_PT = 4;
const SUMMARY_GAP_PT = 8;

const KEY_GAP_PT = 10;

export function summaryMax(screen: number, top: number, closed: number) {
  if (screen <= 0) {
    return null;
  }
  const room = Math.max(0, screen - top - SUMMARY_TOP_PT - SUMMARY_GAP_PT);
  const beside = room - MIN_LIST_PT;
  return beside - closed - KEY_GAP_PT >= MIN_LIST_PT ? beside : room;
}

const ROUNDING_PT = 1;

export function roomAboveCard(screen: number, top: number) {
  return screen > 0 ? Math.max(0, screen - screen * CARD_SHARE - top - SUMMARY_TOP_PT - SUMMARY_GAP_PT - ROUNDING_PT) : null;
}

export function squeezedOut(screen: number, mapTop: number) {
  return screen > 0 && mapTop >= screen - ROUNDING_PT;
}

const NOTICE_GAP_PT = 8;

export function noticeInset(notice: number) {
  return notice + NOTICE_GAP_PT;
}

export function noticeJoinsList(screen: number, mapTop: number, notice: number) {
  return screen > 0 && screen - mapTop - noticeInset(notice) < MIN_LIST_PT;
}

export function noticeRoom(screen: number, mapTop: number) {
  return screen > 0 ? Math.max(0, screen - mapTop - 2 * NOTICE_GAP_PT) : null;
}

export type MapLayout = {
  compact: boolean;
  cover: boolean;
  below: number;
  mapTop: number;
  cardTop: number | null;
  cardMax: number | null;
};

export function mapLayout(m: {
  screen: number;
  top: number;
  fullSummary: number;
  summary: number;
  cardOpen: boolean;
  list: boolean;
  fits?: number;
  folded?: boolean;
}): MapLayout {
  const most = m.folded && m.fits !== undefined ? m.fits : Infinity;
  const below = m.top + SUMMARY_TOP_PT + Math.min(m.summary, most) + SUMMARY_GAP_PT;
  const mapTop = m.top + SUMMARY_TOP_PT + Math.min(m.fullSummary, most) + SUMMARY_GAP_PT;
  if (m.screen <= 0 || !m.cardOpen) {
    return { compact: false, cover: false, below, mapTop, cardTop: null, cardMax: null };
  }
  const aboveCard = m.screen - m.screen * CARD_SHARE;
  const compact = m.top + SUMMARY_TOP_PT + (m.fits ?? m.fullSummary) + SUMMARY_GAP_PT > aboveCard;
  const cover = compact || aboveCard - below < MIN_LIST_PT;
  return {
    compact,
    cover,
    below,
    mapTop,
    cardTop: cover ? below : null,
    cardMax: cover ? m.screen - below : null,
  };
}

export function cardRoom(layout: MapLayout, screen: number) {
  return screen > 0 ? layout.cardMax ?? screen * CARD_SHARE : null;
}

const CARD_PADDING_PT = 6 + 10 + 14 + ROUNDING_PT;
const CARD_HEAD_PT = 4 + 6 + 6;
const CLOSE_PT = 48;
const COUNT_PT = 2 * 18;
const TITLE_PT = 28 + 6 + 18;
const LINE_PT = 16;

export function cardHeaderScrolls(room: number | null, scale: number, heading: number | null) {
  if (!room) {
    return false;
  }
  const header = CARD_HEAD_PT + Math.max(CLOSE_PT, COUNT_PT * scale) + (heading ?? TITLE_PT * scale);
  const button = Math.max(48, 16 + 20 * scale);
  return room - CARD_PADDING_PT - header < button + 10 + LINE_PT * scale;
}

const PULL_START_PT = 20;
const PULL_CLOSE_PT = 48;
const FLICK_SPEED = 0.6;

export function sheetPulled(dy: number, dx: number) {
  return dy > PULL_START_PT && Math.abs(dy) > Math.abs(dx);
}

export function sheetDismissed(dy: number, vy: number) {
  return dy > PULL_CLOSE_PT || vy > FLICK_SPEED;
}
