/** Data shapes shared by the app, the service worker and the tests. */

export interface Reaction { u: string; n: string }
export interface ImageRef { i: string; w: number; h: number }
export interface FileRef { i: string; name: string; size: number; type: string }
export interface VoiceRef { i: string; dur: number; size: number; type: string }
export interface ReplyRef { id: string; name: string; text: string }

export interface Message {
  id: string;
  uid: string;
  name: string;
  /** Plain text; for stickers/attachments a readable fallback ("[Ảnh]"). */
  text: string;
  ts: number;
  reactions: Record<string, Reaction[]>;
  st?: string;
  img?: ImageRef;
  file?: FileRef;
  voice?: VoiceRef;
  re?: ReplyRef;
  /** A song card (listening together), with the others' scores and "listen again?" votes by user id. */
  song?: SongRef;
  rates?: Record<string, SongRate>;
  again?: Record<string, SongVote>;
  /** Server sequence number of the event that carried it (for paging and recalls). */
  seq?: number;
  /** Time of the last edit. */
  edited?: number;
  /** Recalled by its author: content is gone. */
  deleted?: boolean;
}

export interface Room {
  r: string; // room id
  k: string; // room key (never sent to the server)
  name: string;
  t?: number; // last opened
  /** When it was added to this device's list (orders rooms that have no messages yet). */
  c?: number;
  renamedAt?: number;
  /** Direct chat: the other person's user id. */
  dm?: string;
}

export interface Peer { uid: string; name: string }
export interface SeenMark { uid: string; name: string; ts: number }

/** Kinds of events inside the encrypted envelope. */
export type EventType = 'hello' | 'typing' | 'msg' | 'react' | 'rname' | 'edit' | 'del' | 'rate' | 'again';
/** A song someone picked for the room's music, posted as a message from them. */
export interface SongRef { v: string; t: string; c: string }
/** Someone's 1–5 star score of a song card. */
export interface SongRate { n: string; s: number }
/** Someone's answer to "listen again?" on a song card. */
export interface SongVote { n: string; y: boolean }
