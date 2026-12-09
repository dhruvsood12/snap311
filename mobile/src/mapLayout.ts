export const CARD_SHARE = 0.6;
export const MIN_LIST_PT = 72;
const SUMMARY_TOP_PT = 4;
const SUMMARY_GAP_PT = 8;

export type MapLayout = {
  compact: boolean;
  below: number;
  cardMax: number | null;
  cardTop: number | null;
  listHidden: boolean;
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
  if (m.screen <= 0 || !m.cardOpen) {
    return { compact: false, below, cardMax: null, cardTop: null, listHidden: false };
  }
  const aboveCard = m.screen - m.screen * CARD_SHARE;
  const compact = m.top + SUMMARY_TOP_PT + m.fullSummary + SUMMARY_GAP_PT > aboveCard;
  const cover = m.list && aboveCard - below < MIN_LIST_PT;
  const cardMax = cover ? m.screen - below : compact ? Math.max(Math.round(m.screen * CARD_SHARE), m.screen - below) : null;
  return { compact, below, cardMax, cardTop: cover ? below : null, listHidden: cover };
}
