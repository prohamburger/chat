/** App-wide constants. Changing APP_ID or the relay settings splits users of
 * old and new versions into different networks, so treat them as protocol. */
export const APP_ID = 'chat-nhanh-p2p-vn-2026';

export const MAX_MSGS = 300; // per room, kept in sessionStorage
export const GROUP_MS = 5 * 60 * 1000; // group consecutive messages within 5 minutes
export const REACTIONS = ['👍', '❤️', '😂', '😮'];

// Relay fallback (see net/relay-bus.js)
export const RELAYS_PER_ROOM = 10;
export const BAD_RELAYS = new Set(['wss://relay.wavlake.com']); // refuse short-lived event kinds
export const HEARTBEAT_MS = 25_000;
export const RELAY_PEER_TTL = 75_000;
export const HIST_CHUNK_CHARS = 7000; // relays refuse large events

// Unread badges for rooms that are not open
export const BG_ROOMS_MAX = 10;
export const BG_RELAYS = 4;

// Images
export const IMG_MAX_B64 = 160_000;
export const IMG_CHUNK = 6000;
export const IMG_MAX_FILE = 40 * 1024 * 1024;
