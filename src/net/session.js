/**
 * Connection to the open room.
 *
 * Two networks carry the same events:
 *  - direct WebRTC links (Trystero, Nostr signalling), fast but often blocked;
 *  - the encrypted relay bus (net/relay-bus.js), which works almost anywhere.
 * Peers seen only through the relays get the peer id "relay:<uid>"; a direct
 * link to the same member wins. Members that can reach only one network are
 * bridged by the others, so everyone still gets every message.
 *
 * Event types (both networks unless noted):
 *   hello, msg, react, typing, rname, img/imgreq (direct), hist (direct: full
 *   list; relay: {to, list} chunks), histreq, imgc (relay image chunk), bye.
 */
import { joinRoom } from 'trystero';
import { APP_ID, HEARTBEAT_MS, HIST_CHUNK_CHARS, IMG_CHUNK, MAX_MSGS, REACTIONS, RELAY_PEER_TTL } from '../config.js';
import { isRelayPid, peers, relaySeen, state, typingPeers } from '../state.js';
import { chunkByJsonSize, chunkString, clean } from '../utils/text.js';
import { toast } from '../utils/dom.js';
import { helloPayload, me } from '../core/identity.js';
import { sanitizeMsg } from '../core/message.js';
import { loadMsgs, loadRooms, saveMsgs, setRoomUnread, upsertRoom } from '../core/storage.js';
import { defaultRoomName } from '../core/rooms.js';
import { createRelayBus } from './relay-bus.js';
import { syncBackgroundRooms } from './background.js';
import { ensureImage, imgGet, imgPut, onImgChunk, setImgNet } from '../features/images.js';
import { applyReact } from '../features/reactions.js';
import { setReply } from '../features/reply.js';
import { renderRooms } from '../ui/rooms-list.js';
import { renderHeader, renderPeople, renderTyping } from '../ui/header.js';
import { nearBottom, renderMessages } from '../ui/messages.js';
import { isViewing, updateTitle } from '../ui/badge.js';
import { closeSideMobile } from '../ui/layout.js';

/** Without WebRTC (some in-app browsers) or if joining fails, keep going on the relays alone. */
const relayOnlyRoom = () => ({
  makeAction: () => ({ send: () => {}, onMessage: () => {} }),
  onPeerJoin() {},
  onPeerLeave() {},
  onError() {},
  getSelf: () => Promise.resolve({ peerId: 'relay-only' }),
  leave: () => Promise.resolve(),
});

function openRoom(r, k) {
  if (typeof RTCPeerConnection === 'undefined') return relayOnlyRoom();
  try {
    return joinRoom({ appId: APP_ID, password: k }, r);
  } catch (e) {
    console.error('joinRoom failed, relay only', e);
    return relayOnlyRoom();
  }
}

async function leaveCurrent() {
  if (state.room) {
    const old = state.room;
    state.room = null;
    try { await old.leave(); } catch {}
  }
  if (state.bus) {
    const old = state.bus;
    state.bus = null;
    old.send('bye', {}).finally(() => setTimeout(() => old.close(), 1500));
  }
  clearInterval(state.busTimer);
  relaySeen.clear();
  peers.clear();
  for (const t of typingPeers.values()) clearTimeout(t);
  typingPeers.clear();
  state.netWarn = '';
}

/** Tell the open room we are leaving (page closing). */
export function sayBye() { state.bus?.send('bye', {}); }

export async function enterRoom(r, k, nameHint) {
  await leaveCurrent();

  const existing = loadRooms().find((x) => x.r === r);
  const name = existing?.name || nameHint || defaultRoomName(r);
  state.current = upsertRoom({ r, k, name, t: Date.now() });
  setRoomUnread(r, 0);
  setReply(null);
  syncBackgroundRooms();
  state.messages = loadMsgs(r);
  const wantHash = '#' + new URLSearchParams({ r, k }).toString();
  if (location.hash !== wantHash) history.replaceState(null, '', wantHash);

  renderRooms(); renderHeader(); renderMessages(true); renderPeople(); renderTyping();
  closeSideMobile();

  const room = (state.room = openRoom(r, k));
  const bus = (state.bus = createRelayBus(r, k, (t, d, u) => onRelay(t, d, u)));
  const live = () => state.room === room;

  // Wrap Trystero actions as [send(data, peerId?), onMessage(fn(data, peerId))].
  // The same handlers also receive events arriving over the relays.
  const handlers = {};
  const mk = (name) => {
    const a = room.makeAction(name);
    return [
      (data, pid) => Promise.resolve(a.send(data, pid ? { target: pid } : undefined)).catch((e) => console.warn(name, e)),
      (fn) => { handlers[name] = fn; a.onMessage((d, ctx) => fn(d, ctx?.peerId)); },
    ];
  };
  let selfId = '';
  room.getSelf().then((s) => { selfId = s.peerId; }).catch(() => {});
  const [sendHello, getHello] = mk('hello');
  const [sendMsg, getMsg] = mk('msg');
  const [sendReact, getReact] = mk('react');
  const [sendTyping, getTyping] = mk('typing');
  const [sendHist, getHist] = mk('hist');
  const [sendRName, getRName] = mk('rname');
  const [sendImg, getImg] = mk('img');
  const [sendImgReq, getImgReq] = mk('imgreq');

  /* ---- outgoing ---- */
  // Broadcasts go both ways; targeted sends (pid) are direct-only.
  const both = (direct, t) => (data, pid) => { direct(data, pid); if (!pid) bus.send(t, data); };
  // "Typing" is chatty: over the relays send "on" at most every 5s (relays rate-limit).
  let lastRelayTyping = 0;
  const typingBoth = (on, pid) => {
    sendTyping(on, pid);
    if (pid) return;
    if (!on || Date.now() - lastRelayTyping > 5000) { lastRelayTyping = on ? Date.now() : 0; bus.send('typing', on); }
  };
  state.act = {
    sendHello: both(sendHello, 'hello'),
    sendMsg: both(sendMsg, 'msg'),
    sendReact: both(sendReact, 'react'),
    sendTyping: typingBoth,
    sendHist,
    sendRName: both(sendRName, 'rname'),
  };

  const directUids = () => new Set([...peers].filter(([pid]) => !isRelayPid(pid)).map(([, p]) => p.uid));
  const onRelayNow = (uid) => Date.now() - (relaySeen.get(uid) || 0) < RELAY_PEER_TTL;

  // Bridge between the two networks, so a member who can reach only one of them
  // (direct links but no relay, or relay only) still gets and delivers everything.
  function bridge(t, data, fromPid, senderUid) {
    if (!fromPid) return;
    if (!isRelayPid(fromPid)) {
      if (!onRelayNow(senderUid)) setTimeout(() => bus.send(t, data), 200 + Math.random() * 800);
    } else if ([...peers].some(([p, x]) => !isRelayPid(p) && x.uid && !onRelayNow(x.uid))) {
      (t === 'msg' ? sendMsg : sendReact)(data);
    }
  }

  /* ---- images: whole data URL over direct links, small chunks over the relays ---- */
  const imgAnswer = new Map(); // image id -> timer for a pending relay answer
  const relayChunks = (id) => {
    const url = imgGet(id);
    if (!url) return;
    const parts = chunkString(url, IMG_CHUNK);
    parts.forEach((d, k2) => setTimeout(() => { if (live()) bus.send('imgc', { i: id, n: parts.length, k: k2, d }); }, k2 * 120));
  };
  setImgNet({
    push(id, pid) {
      const url = imgGet(id);
      if (!url) return;
      sendImg({ i: id, d: url }, pid);
      if (!pid && [...peers.keys()].some(isRelayPid)) relayChunks(id);
    },
    ask(id) {
      sendImgReq({ i: id });
      bus.send('imgreq', { i: id });
    },
  });
  getImg((d) => { if (live() && d && clean(d.i, 40)) imgPut(clean(d.i, 40), d.d); });
  getImgReq((d, pid) => {
    const id = clean(d?.i, 40);
    if (live() && id && imgGet(id)) sendImg({ i: id, d: imgGet(id) }, pid);
  });
  function answerImage(id) {
    if (!imgGet(id) || imgAnswer.has(id)) return;
    imgAnswer.set(id, setTimeout(() => { imgAnswer.delete(id); relayChunks(id); }, 300 + Math.random() * 2000));
  }

  /* ---- history for newcomers on the relays ----
   * Ask the room; one member answers in small chunks (relays refuse big events),
   * the others see the answer and stand down. */
  const pendingHist = new Map(); // requester uid -> timer
  const askHistory = () => bus.send('histreq', { since: state.messages.at(-1)?.ts ?? 0 });
  setTimeout(() => { if (live()) askHistory(); }, 2500);
  setTimeout(() => { if (live()) askHistory(); }, 12000);
  function answerHistory(to, since) {
    const list = state.messages.filter((m) => m.ts > since).slice(-120);
    if (!list.length || pendingHist.has(to)) return;
    pendingHist.set(to, setTimeout(() => {
      pendingHist.delete(to);
      for (const chunk of chunkByJsonSize(list, HIST_CHUNK_CHARS)) bus.send('hist', { to, list: chunk });
    }, 300 + Math.random() * 2500));
  }

  /* ---- events from the relays ---- */
  function onRelay(t, d, u) {
    if (!live() || !u || u === me.uid) return;
    const pid = 'relay:' + u;
    switch (t) {
      case 'bye':
        relaySeen.delete(u);
        if (peers.delete(pid)) { renderPeople(); renderHeader(); }
        return;
      case 'hello': {
        if (!d || clean(d.uid, 40) !== u) return;
        relaySeen.set(u, Date.now());
        if (directUids().has(u)) return; // already connected directly
        const isNew = !peers.has(pid);
        handlers.hello?.(d, pid);
        // Introduce ourselves right away so the newcomer sees us without waiting for the heartbeat.
        if (isNew) setTimeout(() => bus.send('hello', helloPayload()), 300 + Math.random() * 700);
        return;
      }
      case 'histreq':
        answerHistory(u, Number(d?.since) || 0);
        return;
      case 'imgreq': {
        const id = clean(d?.i, 40);
        if (id) answerImage(id);
        return;
      }
      case 'imgc': {
        const id = clean(d?.i, 40);
        if (id && imgAnswer.has(id)) { clearTimeout(imgAnswer.get(id)); imgAnswer.delete(id); } // someone else is sending it
        onImgChunk(d);
        return;
      }
      case 'hist':
        if (Array.isArray(d)) { handlers.hist?.(d, pid); return; } // older clients
        if (!d || !Array.isArray(d.list)) return;
        if (d.to === me.uid) handlers.hist?.(d.list, pid);
        else { clearTimeout(pendingHist.get(d.to)); pendingHist.delete(d.to); } // someone else answered
        return;
      case 'msg':
      case 'react':
      case 'typing':
      case 'rname':
        if (t !== 'msg' && !peers.has(pid) && !directUids().has(u)) return;
        handlers[t]?.(d, pid);
    }
  }

  // Heartbeat + expiry for members seen only through the relays.
  state.busTimer = setInterval(() => {
    if (!live()) return;
    for (const box of document.querySelectorAll('.photo')) if (!box.querySelector('img')) ensureImage(box.dataset.img);
    bus.send('hello', helloPayload());
    let changed = false;
    for (const [pid, p] of peers) {
      if (isRelayPid(pid) && (!onRelayNow(p.uid) || directUids().has(p.uid))) { peers.delete(pid); changed = true; }
    }
    if (changed) { renderPeople(); renderHeader(); }
  }, HEARTBEAT_MS);

  // Surface network problems instead of silently showing "Chỉ có bạn".
  room.onError?.((e) => {
    if (!live() || !e) return;
    console.warn('[room error]', e.code, e.message);
    if (e.code === 'peer-connect-failed') {
      if (!state.netWarn) toast('Có người vào phòng nhưng mạng đang chặn kết nối trực tiếp');
      state.netWarn = '⚠ Có người trong phòng nhưng mạng chặn kết nối';
    } else if (e.code === 'relay-failed') {
      state.netWarn = '⚠ Không kết nối được máy chủ tìm bạn – kiểm tra mạng';
    } else return;
    renderHeader();
  });

  bus.send('hello', helloPayload());

  /* ---- direct links ---- */
  room.onPeerJoin(({ peerId: pid }) => {
    if (!live()) return;
    peers.set(pid, { uid: '', name: 'Đang kết nối…' });
    sendHello(helloPayload(), pid);
    // One online member (lowest id among those already here) sends history to the newcomer.
    const ids = [selfId, ...[...peers.keys()].filter((x) => x !== pid && !isRelayPid(x))].sort();
    if (ids[0] === selfId && state.messages.length) sendHist(state.messages.slice(-MAX_MSGS), pid);
    renderPeople(); renderHeader();
  });
  room.onPeerLeave(({ peerId: pid }) => {
    if (!live()) return;
    peers.delete(pid);
    clearTimeout(typingPeers.get(pid));
    typingPeers.delete(pid);
    renderPeople(); renderHeader(); renderTyping();
  });

  /* ---- handlers shared by both networks ---- */
  getHello((d, pid) => {
    if (!live() || !d) return;
    const uid = clean(d.uid, 40);
    peers.set(pid, { uid, name: clean(d.name, 40) || 'Ẩn danh' });
    if (!isRelayPid(pid)) peers.delete('relay:' + uid); // direct link wins over relay
    // Adopt the room name if the other side renamed more recently.
    const at = Number(d.roomRenamedAt) || 0;
    if (d.room && at > (state.current.renamedAt || 0)) {
      state.current = upsertRoom({ r: state.current.r, name: clean(d.room, 40), renamedAt: at });
      renderRooms();
    }
    renderPeople(); renderHeader(); renderTyping();
  });
  getMsg((d, pid) => {
    if (!live()) return;
    const m = sanitizeMsg(d);
    if (!m || state.messages.some((x) => x.id === m.id)) return;
    state.messages.push(m);
    saveMsgs();
    bridge('msg', m, pid, m.uid);
    for (const [p, x] of peers) if (x.uid === m.uid) { clearTimeout(typingPeers.get(p)); typingPeers.delete(p); }
    renderTyping();
    renderMessages(nearBottom());
    if (m.uid !== me.uid && !isViewing()) { state.unread++; updateTitle(); }
  });
  getHist((list) => {
    if (!live() || !Array.isArray(list)) return;
    const have = new Set(state.messages.map((x) => x.id));
    let added = 0;
    for (const raw of list.slice(-MAX_MSGS)) {
      const m = sanitizeMsg(raw);
      if (m && !have.has(m.id)) { state.messages.push(m); have.add(m.id); added++; }
    }
    if (added) { saveMsgs(); renderMessages(true); }
  });
  getReact((d, pid) => {
    if (!live() || !d || !REACTIONS.includes(d.e)) return;
    const id = clean(d.id, 40), u = clean(d.u, 40);
    const m = state.messages.find((x) => x.id === id);
    const had = !!m && (m.reactions?.[d.e] || []).some((x) => x.u === u);
    applyReact(id, d.e, u, clean(d.n, 40), !!d.on);
    if (m && had !== !!d.on) bridge('react', d, pid, u); // forward only real changes
  });
  getTyping((on, pid) => {
    if (!live()) return;
    clearTimeout(typingPeers.get(pid));
    if (on) typingPeers.set(pid, setTimeout(() => { typingPeers.delete(pid); renderTyping(); }, 4000));
    else typingPeers.delete(pid);
    renderTyping();
  });
  getRName((d) => {
    if (!live() || !d) return;
    const at = Number(d.at) || 0;
    if (at > (state.current.renamedAt || 0) && d.name) {
      state.current = upsertRoom({ r: state.current.r, name: clean(d.name, 40), renamedAt: at });
      renderRooms(); renderHeader();
      toast('Phòng được đổi tên thành "' + state.current.name + '"');
    }
  });
  renderHeader();
}
