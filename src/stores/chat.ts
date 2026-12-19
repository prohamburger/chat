/**
 * The open room: its connection, messages, who is online/typing/has read what,
 * and every action on it (send, edit, recall, react, attach, load older…).
 *
 * Kept events (stored on the server, replayed to late joiners and on reconnect):
 *   msg  react  edit  del  rname
 * Transient events (only to whoever is online):  hello  typing
 * Read receipts are a per-user key ("seen:<uid>") the server keeps the latest of.
 */
import { defineStore } from 'pinia';
import { computed, reactive, ref, shallowRef } from 'vue';
import { FILE_MAX, FIRST_SYNC_EVENTS, IMG_MAX_B64, IMG_MAX_FILE, OLDER_PAGE, REACTIONS, VOICE_MAX_SEC } from '@/config';
import { canModify, fallbackText, msgPreview, sanitizeMsg, songText } from '@/lib/message';
import { defaultRoomName } from '@/lib/rooms';
import { STICKER_BY_ID } from '@/lib/stickers';
import { clean, randId } from '@/lib/text';
import type { EventType, Message, Peer, ReplyRef, Room, SeenMark, SongRef } from '@/types';
import { identity, ownership } from '@/services/identity';
import { loadCursor, loadMsgs, saveCursor, storeMsgs } from '@/services/storage';
import { createServerBus, type EventMeta, type ServerBus } from '@/services/server-bus';
import { compressImage, imgGet, imgPut } from '@/services/images';
import { fileObjectUrl, uploadFile } from '@/services/files';
import type { Recording } from '@/services/recorder';
import { ding } from '@/services/sound';
import { useAccountStore } from './account';
import { useAppStore } from './app';

export const isViewing = () => document.visibilityState === 'visible' && document.hasFocus();

interface Upload { id: string; name: string; progress: number }

export const useChatStore = defineStore('chat', () => {
  const app = useAppStore();
  const account = useAccountStore();

  const current = ref<Room | null>(null);
  const messages = ref<Message[]>([]);
  const peers = reactive(new Map<string, Peer>()); // connection id -> person
  const typing = reactive(new Set<string>()); // connection ids
  const seen = reactive<Record<string, SeenMark>>({}); // uid -> last message they have seen
  const status = ref<'connecting' | 'online' | 'offline'>('connecting');
  const replyTo = ref<ReplyRef | null>(null);
  const editing = ref<Message | null>(null);
  const searchQ = ref('');
  const unreadHere = ref(0); // new messages here while the tab is not looked at
  const firstSeq = ref(0); // oldest event the server still has
  const minEventSeq = ref(Infinity); // oldest event we have loaded
  const loadingOlder = ref(false);
  const uploads = ref<Upload[]>([]);
  const missingImages = reactive(new Set<string>());
  const bus = shallowRef<ServerBus | null>(null);
  /** Latest shared music state of this room (decrypted, unchecked; see stores/music.ts). */
  const music = shallowRef<{ ver: number; value: unknown } | null>(null);

  const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const orphans = new Map<string, (() => void)[]>(); // ops on messages we have not loaded (yet)
  const askedImages = new Map<string, number>();
  let lastSeenSent = 0;
  let seenTimer: ReturnType<typeof setTimeout> | undefined;

  const hasOlder = computed(() => firstSeq.value > 0 && Number.isFinite(minEventSeq.value) && minEventSeq.value > firstSeq.value);
  // A person may be here on several connections (tabs, devices): count each person once, never myself.
  const people = computed(() => [...new Map([...peers.values()].filter((p) => p.uid !== identity.uid).map((p) => [p.uid, p])).values()].sort((a, b) => a.name.localeCompare(b.name, 'vi')));
  const onlineCount = computed(() => people.value.length + 1);
  const typingNames = computed(() => [...new Set([...typing].map((cid) => peers.get(cid)).filter((p) => p && p.uid !== identity.uid).map((p) => p!.name))]);

  const find = (id: string) => messages.value.find((m) => m.id === id);

  function save() {
    if (!current.value) return;
    messages.value.sort((a, b) => a.ts - b.ts);
    storeMsgs(current.value.r, messages.value);
  }

  function clearPresence() {
    peers.clear();
    for (const t of typingTimers.values()) clearTimeout(t);
    typingTimers.clear();
    typing.clear();
  }

  function leave() {
    bus.value?.close();
    bus.value = null;
    music.value = null;
    clearPresence();
    for (const k of Object.keys(seen)) delete seen[k];
    orphans.clear();
    replyTo.value = null;
    editing.value = null;
    searchQ.value = '';
    lastSeenSent = 0;
  }

  /** Close the connection (page closing). */
  function sayBye() { bus.value?.close(); }

  function helloPayload() {
    const av = identity.account ? account.user?.avatarV || 0 : 0;
    // A direct chat is named after the other person on each side: never share its name.
    const dm = !!current.value?.dm;
    return { uid: identity.uid, name: app.myName, av, room: dm ? undefined : current.value?.name, roomRenamedAt: dm ? 0 : current.value?.renamedAt || 0 };
  }

  /* ============================ entering a room ============================ */

  function enterRoom(r: string, k: string, nameHint?: string) {
    leave();
    const existing = app.rooms.find((x) => x.r === r);
    const name = existing?.name || nameHint || defaultRoomName(r);
    current.value = app.upsertRoom({ r, k, name, t: Date.now() });
    app.setUnread(r, 0);
    app.syncBackground(r);
    app.listOpen = false;
    messages.value = loadMsgs(r).map((m) => sanitizeMsg(m)).filter((m): m is Message => !!m);
    status.value = 'connecting';
    firstSeq.value = 0;
    const cursor = loadCursor(r);
    const seqs = messages.value.map((m) => m.seq).filter((s): s is number => !!s);
    minEventSeq.value = seqs.length ? Math.min(...seqs) : cursor ? cursor + 1 : Infinity;
    const wantHash = '#' + new URLSearchParams({ r }).toString(); // no key: copying the address does not invite anyone
    if (location.hash !== wantHash) history.replaceState(null, '', wantHash);

    let greet = false; // (re)connected: introduce ourselves once synced
    let firstSyncDone = false;
    let dirty = false; // replay changed messages; save once when synced

    const b = createServerBus(r, k, {
      onWelcome() { clearPresence(); greet = true; },
      onLeave(cid) { forgetPeer(cid); },
      onStatus(ok) {
        status.value = ok ? 'online' : 'offline';
        if (!ok) clearPresence();
      },
      onSynced(cur, first) {
        saveCursor(r, cur);
        firstSeq.value = first;
        if (!Number.isFinite(minEventSeq.value) && cur) minEventSeq.value = cur + 1;
        if (greet) { greet = false; b.send('hello', helloPayload()); }
        if (dirty) { save(); dirty = false; }
        firstSyncDone = true;
        const last = messages.value[messages.value.length - 1];
        if (last) app.notePreview(r, last);
        markSeen();
      },
      onEvent(t, d, uid, meta) {
        if (bus.value !== b) return;
        if (meta.seq && meta.seq < minEventSeq.value) minEventSeq.value = meta.seq;
        const live = !meta.replay;
        switch (t as EventType) {
          case 'hello': return onHello(d, uid, meta.from);
          case 'typing': return onTyping(!!d, meta.from);
          case 'msg': return onMsg(d, meta, live);
          case 'react': return onReact(d, uid, live);
          case 'edit': return onEdit(d, uid, live);
          case 'del': return onDel(d, uid, live);
          case 'rname': return onRename(d, live);
          case 'rate': return onRate(d, uid, live);
          case 'again': return onAgain(d, uid, live);
        }
      },
      onKv(key, v) {
        const s = v as SeenMark;
        if (!key.startsWith('seen:') || !s || typeof s.uid !== 'string' || s.uid === identity.uid) return;
        seen[s.uid] = { uid: clean(s.uid, 40), name: clean(s.name, 40) || 'Ẩn danh', ts: Number(s.ts) || 0 };
      },
      onMusic(v, ver) {
        if (bus.value === b) music.value = { ver, value: v };
      },
    }, { after: cursor, tail: FIRST_SYNC_EVENTS });
    bus.value = b;
    const sub = app.pushSubscription();
    if (sub) b.setPush(sub);

    /* ---- incoming ---- */
    function onHello(d: unknown, uid: string, cid: string | null) {
      const h = d as Record<string, unknown>;
      if (!cid || !h || clean(h.uid, 40) !== uid) return;
      const isNew = !peers.has(cid);
      peers.set(cid, { uid, name: clean(h.name, 40) || 'Ẩn danh' });
      account.noteAvatar(uid, h.av);
      // Answer a newcomer once, directly, so they see who is here.
      if (isNew && !h.ack) b.send('hello', { ...helloPayload(), ack: 1 }, { to: cid });
      const at = Number(h.roomRenamedAt) || 0;
      if (h.room && !current.value?.dm && at > (current.value?.renamedAt || 0)) current.value = app.upsertRoom({ r, name: clean(h.room, 40), renamedAt: at });
    }

    function onTyping(on: boolean, cid: string | null) {
      if (!cid) return;
      clearTimeout(typingTimers.get(cid));
      if (on) {
        typing.add(cid);
        typingTimers.set(cid, setTimeout(() => typing.delete(cid), 5000));
      } else typing.delete(cid);
    }

    function onMsg(d: unknown, meta: EventMeta, live: boolean) {
      const m = sanitizeMsg(d);
      if (!m) return;
      if (meta.seq) m.seq = meta.seq;
      const have = find(m.id);
      if (have) { if (!have.seq && m.seq) have.seq = m.seq; return; }
      delete m.edited; delete m.deleted; delete m.rates; delete m.again; // only their own events set these
      messages.value.push(m);
      const ops = orphans.get(m.id);
      if (ops) { orphans.delete(m.id); ops.forEach((f) => f()); }
      if (!live) { dirty = true; } else {
        save();
        saveCursor(r, b.cursor());
        for (const [cid, p] of peers) if (p.uid === m.uid) { clearTimeout(typingTimers.get(cid)); typing.delete(cid); }
        app.notePreview(r, m);
      }
      // A replay after a reconnect = messages missed while offline: they count as new too.
      const fresh = live || (firstSyncDone && meta.seq !== null && meta.seq > (loadCursor(r) || 0));
      if (fresh && m.uid !== identity.uid && !isViewing()) unreadHere.value++;
      if (live && m.uid !== identity.uid) { if (isViewing()) markSeen(); else ding(); }
    }

    /** Run `op` on a message, or later if it has not been loaded yet. */
    function onTarget(id: string, live: boolean, op: (m: Message) => void) {
      const m = find(id);
      if (m) { op(m); if (live) { save(); saveCursor(r, b.cursor()); } else dirty = true; return; }
      if (orphans.size > 5000) return;
      const list = orphans.get(id) || [];
      list.push(() => { const t = find(id); if (t) op(t); });
      orphans.set(id, list);
    }

    function onReact(d: unknown, uid: string, live: boolean) {
      const x = d as Record<string, unknown>;
      if (!x || clean(x.u, 40) !== uid) return;
      onTarget(clean(x.id, 40), live, (m) => mutateReact(m, String(x.e), uid, clean(x.n, 40), !!x.on));
    }
    /** A score (1–5, 0 = taken back) of a song card; never by whoever picked the song. */
    function onRate(d: unknown, uid: string, live: boolean) {
      const x = d as Record<string, unknown>;
      if (!x || clean(x.u, 40) !== uid) return;
      const s = Math.round(Number(x.s));
      if (!(s >= 0 && s <= 5)) return;
      onTarget(clean(x.id, 40), live, (m) => {
        if (!m.song || m.uid === uid) return;
        const rates = { ...(m.rates || {}) };
        if (s) rates[uid] = { n: clean(x.n, 40) || 'Ẩn danh', s }; else delete rates[uid];
        m.rates = rates;
      });
    }
    /** "Listen again?" yes/no (null = taken back) on a song card. */
    function onAgain(d: unknown, uid: string, live: boolean) {
      const x = d as Record<string, unknown>;
      if (!x || clean(x.u, 40) !== uid || (typeof x.y !== 'boolean' && x.y !== null)) return;
      onTarget(clean(x.id, 40), live, (m) => {
        if (!m.song) return;
        const again = { ...(m.again || {}) };
        if (x.y === null) delete again[uid]; else again[uid] = { n: clean(x.n, 40) || 'Ẩn danh', y: x.y as boolean };
        m.again = again;
      });
    }
    function onEdit(d: unknown, uid: string, live: boolean) {
      const x = d as Record<string, unknown>;
      const text = clean(x?.text, 4000);
      if (!x || !text.trim()) return;
      onTarget(clean(x.id, 40), live, (m) => {
        const at = Number(x.at) || 0;
        if (m.uid !== uid || m.deleted || at <= (m.edited || 0)) return;
        m.text = text;
        m.edited = at;
      });
    }
    function onDel(d: unknown, uid: string, live: boolean) {
      const x = d as Record<string, unknown>;
      if (!x) return;
      onTarget(clean(x.id, 40), live, (m) => { if (m.uid === uid) markDeleted(m); });
    }
    function onRename(d: unknown, live: boolean) {
      const x = d as Record<string, unknown>;
      const at = Number(x?.at) || 0;
      if (!x?.name || current.value?.dm || at <= (current.value?.renamedAt || 0)) return;
      current.value = app.upsertRoom({ r, name: clean(x.name, 40), renamedAt: at });
      if (live) app.toast('Phòng được đổi tên thành "' + current.value.name + '"');
    }
  }

  function forgetPeer(cid: string) {
    peers.delete(cid);
    clearTimeout(typingTimers.get(cid));
    typing.delete(cid);
  }

  function mutateReact(m: Message, e: string, u: string, n: string, on: boolean) {
    if (!REACTIONS.includes(e) || !u) return;
    const arr = (m.reactions[e] ||= []);
    const i = arr.findIndex((x) => x.u === u);
    if (on && i < 0) arr.push({ u, n });
    if (!on && i >= 0) arr.splice(i, 1);
    if (!arr.length) delete m.reactions[e];
  }

  function markDeleted(m: Message) {
    m.deleted = true;
    m.text = 'Tin nhắn đã thu hồi';
    m.reactions = {};
    delete m.st; delete m.img; delete m.file; delete m.voice; delete m.re; delete m.song; delete m.rates; delete m.again;
  }

  /* ============================ my actions ============================ */

  /** Add a message from me and publish it. Resolves when the server has stored it. */
  async function post(extra: Partial<Message>, id = randId(14)) {
    const b = bus.value, room = current.value;
    if (!b || !room) return;
    const m: Message = { id, uid: identity.uid, name: app.myName, text: '', ts: Date.now(), reactions: {}, ...extra };
    m.text = fallbackText(m);
    if (replyTo.value) m.re = replyTo.value;
    replyTo.value = null;
    messages.value.push(m);
    save();
    app.notePreview(room.r, m);
    sendTyping(false);
    searchQ.value = '';
    const { own } = await ownership(m.id);
    const seq = await b.send('msg', m, { keep: true, own, notify: true });
    const stored = find(m.id);
    if (stored && seq) { stored.seq = seq; save(); saveCursor(room.r, b.cursor()); }
  }

  async function sendText(text: string) {
    const t = clean(text, 4000).replace(/^\n+|\s+$/g, '');
    if (!t.trim()) return;
    if (editing.value) return saveEdit(editing.value, t);
    await post({ text: t });
  }

  function sendSticker(id: string) { if (STICKER_BY_ID.has(id)) post({ st: id }); }

  async function sendImages(files: Iterable<File>) {
    for (const f of [...files].filter((x) => x.type.startsWith('image/')).slice(0, 10)) {
      if (f.size > IMG_MAX_FILE) { app.toast('Ảnh quá lớn (tối đa 40MB)'); continue; }
      let res;
      try { res = await compressImage(f); } catch (e) { console.warn(e); app.toast('Không đọc được ảnh này'); continue; }
      if (!res || res.url.length > IMG_MAX_B64) { app.toast('Ảnh quá lớn, không nén được'); continue; }
      const id = randId(14);
      const imgId = randId(14);
      imgPut(imgId, res.url);
      const { own } = await ownership(id);
      await bus.value?.putBlob(imgId, res.url, own); // same socket: stored before the message goes out
      await post({ img: { i: imgId, w: res.w, h: res.h } }, id);
    }
  }

  async function upload(blob: Blob, name: string): Promise<{ id: string; fileId: string } | null> {
    const b = bus.value;
    if (!b) return null;
    if (blob.size > FILE_MAX) { app.toast('Tệp quá lớn (tối đa 25MB)'); return null; }
    const id = randId(14), fileId = randId(14);
    const up = reactive({ id: fileId, name, progress: 0 });
    uploads.value.push(up);
    try {
      const { own } = await ownership(id);
      await uploadFile(await b.topic(), await b.key(), fileId, blob, own, (p) => { up.progress = p; });
      return { id, fileId };
    } catch (e) {
      console.warn('[upload]', e);
      app.toast('Gửi "' + name + '" không thành công');
      return null;
    } finally {
      uploads.value = uploads.value.filter((u) => u.id !== fileId);
    }
  }

  async function sendFiles(files: Iterable<File>) {
    for (const f of [...files].slice(0, 10)) {
      const r = await upload(f, f.name);
      if (r) await post({ file: { i: r.fileId, name: clean(f.name, 200) || 'tệp', size: f.size, type: f.type || 'application/octet-stream' } }, r.id);
    }
  }

  /** Images go through the image path (compressed); anything else is sent as a file. */
  function sendAttachments(files: Iterable<File>) {
    const list = [...files];
    const imgs = list.filter((f) => f.type.startsWith('image/') && f.type !== 'image/svg+xml' && f.type !== 'image/gif');
    const rest = list.filter((f) => !imgs.includes(f));
    if (imgs.length) sendImages(imgs);
    if (rest.length) sendFiles(rest);
  }

  async function sendVoice(rec: Recording) {
    if (rec.dur < 0.6) return app.toast('Tin nhắn thoại quá ngắn');
    const r = await upload(rec.blob, 'Tin nhắn thoại');
    if (r) await post({ voice: { i: r.fileId, dur: Math.min(rec.dur, VOICE_MAX_SEC), size: rec.blob.size, type: rec.type } }, r.id);
  }

  function startEdit(m: Message) {
    if (!canModify(m, identity.uid) || m.st || m.img || m.file || m.voice) return;
    replyTo.value = null;
    editing.value = m;
  }
  async function saveEdit(m: Message, text: string) {
    editing.value = null;
    if (text === m.text || !current.value) return;
    const at = Date.now();
    m.text = text;
    m.edited = at;
    save();
    await bus.value?.send('edit', { id: m.id, text, at }, { keep: true });
  }

  async function recall(m: Message) {
    if (!canModify(m, identity.uid) || !bus.value) return;
    const b = bus.value;
    const blobs = [m.img?.i, m.file?.i, m.voice?.i].filter(Boolean) as string[];
    const seq = m.seq;
    markDeleted(m);
    save();
    if (editing.value?.id === m.id) editing.value = null;
    await b.send('del', { id: m.id, at: Date.now() }, { keep: true });
    const { secret } = await ownership(m.id);
    b.redact(secret, seq, blobs); // the encrypted original is deleted from the server too
  }

  function toggleReact(m: Message, e: string) {
    if (m.deleted) return;
    const on = !(m.reactions[e] || []).some((x) => x.u === identity.uid);
    mutateReact(m, e, identity.uid, app.myName, on);
    save();
    bus.value?.send('react', { id: m.id, e, u: identity.uid, n: app.myName, on }, { keep: true });
  }

  /* ---- song cards (listening together) ---- */
  /** A card in the chat for a song I picked; any reply in progress stays for my next message. */
  async function postSong(song: SongRef, id?: string) {
    const keep = replyTo.value;
    replyTo.value = null;
    await post({ text: songText(song.t), song }, id);
    replyTo.value = keep;
  }
  /** My 1–5 star score of someone else's song (0 takes it back). */
  function rateSong(m: Message, s: number) {
    if (!m.song || m.deleted || m.uid === identity.uid) return;
    const rates = { ...(m.rates || {}) };
    if (s) rates[identity.uid] = { n: app.myName, s }; else delete rates[identity.uid];
    m.rates = rates;
    save();
    bus.value?.send('rate', { id: m.id, u: identity.uid, n: app.myName, s }, { keep: true });
  }
  /** My "listen again?" answer (null takes it back). */
  function voteAgain(m: Message, y: boolean | null) {
    if (!m.song || m.deleted) return;
    const again = { ...(m.again || {}) };
    if (y === null) delete again[identity.uid]; else again[identity.uid] = { n: app.myName, y };
    m.again = again;
    save();
    bus.value?.send('again', { id: m.id, u: identity.uid, n: app.myName, y }, { keep: true });
  }

  function setReply(m: Message | null) {
    editing.value = null;
    replyTo.value = m ? { id: m.id, name: m.name, text: msgPreview(m).slice(0, 200) } : null;
  }

  async function rename(name: string) {
    if (!current.value || !name || name === current.value.name) return;
    const at = Date.now();
    if (current.value.dm) { current.value = app.upsertRoom({ r: current.value.r, name }); return; } // my own label only
    current.value = app.upsertRoom({ r: current.value.r, name, renamedAt: at });
    await bus.value?.send('rname', { name, at }, { keep: true });
  }

  function announceName() { bus.value?.send('hello', helloPayload()); }

  let lastTyping = 0;
  function sendTyping(on: boolean) {
    if (on && Date.now() - lastTyping < 3000) return;
    if (!on && !lastTyping) return;
    lastTyping = on ? Date.now() : 0;
    bus.value?.send('typing', on);
  }

  /** Tell the room how far I have read (throttled). */
  function markSeen(force = false) {
    if (!force && !isViewing()) return;
    const last = messages.value[messages.value.length - 1];
    if (!last || last.ts <= lastSeenSent || !bus.value?.connected()) return;
    clearTimeout(seenTimer);
    seenTimer = setTimeout(() => {
      lastSeenSent = last.ts;
      bus.value?.setKv('seen:' + identity.uid, { uid: identity.uid, name: app.myName, ts: last.ts });
    }, force ? 0 : 800);
  }

  async function loadOlder(): Promise<number> {
    const b = bus.value;
    if (!b || loadingOlder.value || !hasOlder.value) return 0;
    loadingOlder.value = true;
    const before = messages.value.length;
    try {
      const r = await b.older(minEventSeq.value, OLDER_PAGE);
      firstSeq.value = r.first;
      if (!r.count) minEventSeq.value = firstSeq.value; // nothing older is left
      save();
    } finally {
      loadingOlder.value = false;
    }
    return messages.value.length - before;
  }

  /* ---- attachments of received messages ---- */
  function ensureImage(id: string, force = false) {
    if (imgGet(id) || !bus.value) return;
    if (missingImages.has(id) && !force) return;
    if (!force && Date.now() - (askedImages.get(id) || 0) < 15000) return;
    askedImages.set(id, Date.now());
    bus.value.getBlob(id).then((url) => {
      if (url) { imgPut(id, url); missingImages.delete(id); } else if (!imgGet(id)) missingImages.add(id);
    });
  }
  async function attachmentUrl(id: string, type: string): Promise<string | null> {
    const b = bus.value;
    if (!b) return null;
    return fileObjectUrl(await b.topic(), await b.key(), id, type);
  }

  function clearUnreadHere() { if (isViewing()) { unreadHere.value = 0; markSeen(); } }

  return {
    current, messages, peers, typing, seen, status, replyTo, editing, searchQ, unreadHere, uploads, missingImages,
    loadingOlder, hasOlder, onlineCount, people, typingNames, bus, music,
    enterRoom, leave, sayBye, sendText, sendSticker, sendAttachments, sendVoice, startEdit, recall, toggleReact, postSong, rateSong, voteAgain,
    setReply, rename, announceName, sendTyping, markSeen, loadOlder, ensureImage, attachmentUrl, clearUnreadHere,
  };
});
