/** App-wide constants. APP_ID is part of how room ids are derived: changing it
 * moves everyone to new, empty rooms. */
export const APP_ID = 'chat-nhanh-p2p-vn-2026';

/** Where the chat server lives. Empty = same origin as the page (the Worker
 * serves both). Set VITE_SERVER_URL at build time to host the page elsewhere. */
export const SERVER_URL = import.meta.env?.VITE_SERVER_URL || '';

export const MAX_MSGS = 300; // per room, cached in sessionStorage
export const GROUP_MS = 5 * 60 * 1000; // group consecutive messages within 5 minutes
export const REACTIONS = ['👍', '❤️', '😂', '😮'];

// Unread badges for rooms that are not open (one listen-only socket each)
export const BG_ROOMS_MAX = 10;

// Images
export const IMG_MAX_B64 = 160_000;
export const IMG_MAX_FILE = 40 * 1024 * 1024;
