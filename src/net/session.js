/**
 * Connection to the open room, through the chat server (net/server-bus.js).
 *
 * Kept events (stored on the server, replayed to late joiners):
 *   msg    a message                     react  a reaction on/off
 *   rname  the room was renamed
 * Transient events (only to whoever is online):
 *   hello  who I am (sent on join; answered once, directly, by each member)
 *   typing
 * Images travel as encrypted blobs (putBlob/getBlob), referenced by id from a msg.
 */
import { peers, state, typingPeers } from '../state.js';
import { clean } from '../utils/text.js';
import { toast } from '../utils/dom.js';
import { helloPayload, me } from '../core/identity.js';
import { sanitizeMsg } from '../core/message.js';
import { loadCursor, loadMsgs, loadRooms, saveCursor, saveMsgs, setRoomUnread, upsertRoom } from '../core/storage.js';
import { defaultRoomName } from '../core/rooms.js';
import { createServerBus } from './server-bus.js';
import { syncBackgroundRooms } from './background.js';
import { ensureImage, imgGet, imgPut, setImgNet } from '../features/images.js';
import { applyReact, mutateReact } from '../features/reactions.js';
import { setReply } from '../features/reply.js';
import { renderRooms } from '../ui/rooms-list.js';
import { renderHeader, renderPeople, renderTyping } from '../ui/header.js';
import { nearBottom, renderMessages } from '../ui/messages.js';
import { isViewing, updateTitle } from '../ui/badge.js';
import { closeSideMobile } from '../ui/layout.js';

function clearPresence() {
  peers.clear();
  for (const t of typingPeers.values()) clearTimeout(t);
  typingPeers.clear();
}

function leaveCurrent() {
  state.bus?.close();
  state.bus = null;
  state.act = {};
  setImgNet(null);
  clearPresence();
  state.netWarn = '';
}

/** Close the open room's connection (page closing). */
export function sayBye() { state.bus?.close(); }

export function enterRoom(r, k, nameHint) {
  leaveCurrent();

  const existing = loadRooms().find((x) => x.r === r);
  const name = existing?.name || nameHint || defaultRoomName(r);
  state.current = upsertRoom({ r, k, name, t: Date.now() });
  setRoomUnread(r, 0);
  setReply(null);
  syncBackgroundRooms();
  state.messages = loadMsgs(r);
  state.netWarn = 'Đang kết nối…';
  const wantHash = '#' + new URLSearchParams({ r, k }).toString();
  if (location.hash !== wantHash) history.replaceState(null, '', wantHash);

  renderRooms(); renderHeader(); renderMessages(true); renderPeople(); renderTyping();
  closeSideMobile();

  let firstSyncDone = false;
  let dirty = false; // history replay changed messages; render once when synced
  let greet = false; // (re)connected: introduce ourselves once synced

  const bus = createServerBus(r, k, {
    onWelcome() {
      clearPresence();
      greet = true;
    },
    onLeave(cid) {
      peers.delete(cid);
      clearTimeout(typingPeers.get(cid));
      typingPeers.delete(cid);
      renderPeople(); renderHeader(); renderTyping();
    },
    onStatus(ok) {
      state.netWarn = ok ? '' : '⚠ Mất kết nối máy chủ – đang thử lại…';
      if (!ok) { clearPresence(); renderPeople(); renderTyping(); }
      renderHeader();
    },
    onSynced(cursor) {
      saveCursor(r, cursor);
      if (greet) { greet = false; bus.send('hello', helloPayload()); }
      if (dirty) { saveMsgs(); renderMessages(true); dirty = false; }
      firstSyncDone = true;
      // Retry images that failed while offline.
      for (const box of document.querySelectorAll('.photo')) if (!box.querySelector('img')) ensureImage(box.dataset.img, true);
    },
    onEvent(t, d, uid, meta) {
      if (state.bus !== bus) return;
      const live = !meta.replay;
      switch (t) {
        case 'hello': return onHello(d, uid, meta.from);
        case 'typing': return onTyping(!!d, meta.from);
        case 'msg': return onMsg(d, live);
        case 'react': return onReact(d, live);
        case 'rname': return onRename(d, live);
      }
    },
  }, { after: loadCursor(r) });
  state.bus = bus;

  /* ---- outgoing ---- */
  let lastTyping = 0;
  state.act = {
    sendHello: (d) => bus.send('hello', d),
    sendMsg: (m) => bus.send('msg', m, { keep: true }),
    sendReact: (d) => bus.send('react', d, { keep: true }),
    sendRName: (d) => bus.send('rname', d, { keep: true }),
    // "Typing on" at most every 3 s; "off" always.
    sendTyping: (on) => {
      if (on && Date.now() - lastTyping < 3000) return;
      lastTyping = on ? Date.now() : 0;
      bus.send('typing', on);
    },
  };
  setImgNet({
    push: (id) => bus.putBlob(id, imgGet(id)),
    ask: (id) => bus.getBlob(id).then((url) => (url ? imgPut(id, url) : null)),
  });

  /* ---- incoming ---- */
  function onHello(d, uid, cid) {
    if (!cid || !d || clean(d.uid, 40) !== uid) return;
    // Same person on a new connection (they reconnected; the old socket may linger on the server).
    for (const [c, p] of peers) if (p.uid === uid && c !== cid) { peers.delete(c); clearTimeout(typingPeers.get(c)); typingPeers.delete(c); }
    const isNew = !peers.has(cid);
    peers.set(cid, { uid, name: clean(d.name, 40) || 'Ẩn danh' });
    // Answer a newcomer once, directly, so they see who is here.
    if (isNew && !d.ack) bus.send('hello', { ...helloPayload(), ack: 1 }, { to: cid });
    // Adopt the room name if the other side renamed more recently.
    const at = Number(d.roomRenamedAt) || 0;
    if (d.room && at > (state.current.renamedAt || 0)) {
      state.current = upsertRoom({ r, name: clean(d.room, 40), renamedAt: at });
      renderRooms();
    }
    renderPeople(); renderHeader(); renderTyping();
  }

  function onTyping(on, cid) {
    if (!cid) return;
    clearTimeout(typingPeers.get(cid));
    if (on) typingPeers.set(cid, setTimeout(() => { typingPeers.delete(cid); renderTyping(); }, 5000));
    else typingPeers.delete(cid);
    renderTyping();
  }

  function onMsg(d, live) {
    const m = sanitizeMsg(d);
    if (!m || state.messages.some((x) => x.id === m.id)) return;
    state.messages.push(m);
    const fresh = live || firstSyncDone; // replay after a reconnect = messages missed while offline
    if (!live) { dirty = true; } else {
      saveMsgs();
      saveCursor(r, bus.cursor());
      for (const [cid, p] of peers) if (p.uid === m.uid) { clearTimeout(typingPeers.get(cid)); typingPeers.delete(cid); }
      renderTyping();
      renderMessages(nearBottom());
    }
    if (fresh && m.uid !== me.uid && !isViewing()) { state.unread++; updateTitle(); }
  }

  function onReact(d, live) {
    if (!d) return;
    const args = [clean(d.id, 40), d.e, clean(d.u, 40), clean(d.n, 40), !!d.on];
    if (live) { applyReact(...args); saveCursor(r, bus.cursor()); }
    else if (mutateReact(...args)) dirty = true;
  }

  function onRename(d, live) {
    if (!d) return;
    const at = Number(d.at) || 0;
    if (at > (state.current.renamedAt || 0) && d.name) {
      state.current = upsertRoom({ r, name: clean(d.name, 40), renamedAt: at });
      renderRooms(); renderHeader();
      if (live) toast('Phòng được đổi tên thành "' + state.current.name + '"');
    }
  }
}
