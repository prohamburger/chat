/** App-wide constants. APP_ID is part of how room ids are derived: changing it
 * moves everyone to new, empty rooms. */
export const APP_ID = 'chat-nhanh-p2p-vn-2026';

/** Where the chat server lives. Empty = same origin as the page (the Worker
 * serves both). Set VITE_SERVER_URL at build time to host the page elsewhere. */
export const SERVER_URL: string = (import.meta as { env?: Record<string, string> }).env?.VITE_SERVER_URL || '';

export const MAX_MSGS = 500; // per room, cached in sessionStorage
export const FIRST_SYNC_EVENTS = 150; // newest kept events loaded when opening a room for the first time
export const OLDER_PAGE = 100; // kept events per "load older" page
export const GROUP_MS = 5 * 60 * 1000; // group consecutive messages within 5 minutes
export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢'];
export const EDIT_WINDOW_MS = 24 * 3600 * 1000; // own messages can be edited/recalled for a day

// Unread badges for rooms that are not open (one listen-only socket each)
export const BG_ROOMS_MAX = 10;

// Attachments
export const IMG_MAX_B64 = 160_000; // compressed image as a data URL
export const IMG_MAX_FILE = 40 * 1024 * 1024; // image before compression
export const FILE_MAX = 25 * 1024 * 1024;
export const VOICE_MAX_SEC = 180;
