/**
 * Centralized auction configuration.
 * Used by auctionController and auctionEngine for bid validation and anti-sniping.
 */

const MIN_BID_INCREMENT =
  Number(process.env.AUCTION_MIN_BID_INCREMENT) || 50000; // PKR

/** Seconds to extend auction end time when a bid is placed within the anti-snipe window */
const ANTI_SNIPE_EXTENSION_SECONDS =
  Number(process.env.AUCTION_ANTI_SNIPE_EXTENSION_SECONDS) || 120;

/** If a bid is placed within this many seconds of endTime, extend endTime (anti-snipe trigger). */
const ANTI_SNIPE_TRIGGER_SECONDS =
  Number(process.env.AUCTION_ANTI_SNIPE_TRIGGER_SECONDS) || Number(process.env.AUCTION_ANTI_SNIPE_WINDOW_SECONDS) || 120;
const ANTI_SNIPE_WINDOW_SECONDS = ANTI_SNIPE_TRIGGER_SECONDS;

/** The published terms give a winner at most 48 hours to pay. No setting may go above this. */
const MAX_PAYMENT_HOURS = 48;
/** Target for completing an eligible refund. Separate from the payment time and the auction duration. */
const REFUND_TARGET_HOURS = 48;
const MAX_AUCTION_DAYS = 90;
const ESCROW_PAYMENT_DEADLINE_HOURS =
  Math.min(Number(process.env.AUCTION_ESCROW_PAYMENT_DEADLINE_HOURS) || MAX_PAYMENT_HOURS, MAX_PAYMENT_HOURS);

/** Minutes before auction end to show "ending soon" warning (e.g. in UI) */
const AUCTION_END_WARNING_MINUTES =
  Number(process.env.AUCTION_END_WARNING_MINUTES) || 5;

/** Maximum proxy bid amount (PKR) – cap for validation */
const MAX_PROXY_BID =
  Number(process.env.AUCTION_MAX_PROXY_BID) || 100_000_000;

/** Cron interval in seconds for auction lifecycle (start/end auctions) */
const AUCTION_CRON_INTERVAL =
  Number(process.env.AUCTION_CRON_INTERVAL) || 60;

const AUCTION_PAYMENT_WINDOW_HOURS = ESCROW_PAYMENT_DEADLINE_HOURS;

export const AUCTION_CONFIG = {
  MIN_BID_INCREMENT,
  ANTI_SNIPE_TRIGGER_SECONDS,
  ANTI_SNIPE_EXTENSION_SECONDS,
  ANTI_SNIPE_WINDOW_SECONDS,
  MAX_PAYMENT_HOURS,
  REFUND_TARGET_HOURS,
  MAX_AUCTION_DAYS,
  ESCROW_PAYMENT_DEADLINE_HOURS,
  AUCTION_PAYMENT_WINDOW_HOURS,
  AUCTION_END_WARNING_MINUTES,
  MAX_PROXY_BID,
  AUCTION_CRON_INTERVAL,
};

export default AUCTION_CONFIG;
