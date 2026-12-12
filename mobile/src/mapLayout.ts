export const CARD_SHARE = 0.6;
export const MIN_LIST_PT = 72;
const SUMMARY_TOP_PT = 4;
const SUMMARY_GAP_PT = 8;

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
}): MapLayout {
  const below = m.top + SUMMARY_TOP_PT + m.summary + SUMMARY_GAP_PT;
  const mapTop = m.top + SUMMARY_TOP_PT + m.fullSummary + SUMMARY_GAP_PT;
  if (m.screen <= 0 || !m.cardOpen) {
    return { compact: false, cover: false, below, mapTop, cardTop: null, cardMax: null };
  }
  const aboveCard = m.screen - m.screen * CARD_SHARE;
  const compact = mapTop > aboveCard;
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

const PULL_START_PT = 20;
const PULL_CLOSE_PT = 48;
const FLICK_SPEED = 0.6;

export function sheetPulled(dy: number, dx: number) {
  return dy > PULL_START_PT && Math.abs(dy) > Math.abs(dx);
}

export function sheetDismissed(dy: number, vy: number) {
  return dy > PULL_CLOSE_PT || vy > FLICK_SPEED;
}
