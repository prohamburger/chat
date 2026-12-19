/** Mutable state shared by the UI and the network layer. */
export const state = {
  current: null, // open room: { r, k, name, renamedAt }
  room: null, // Trystero room (or relay-only stand-in)
  bus: null, // relay bus of the open room
  busTimer: null,
  act: {}, // senders for the open room: sendHello, sendMsg, sendReact, sendTyping, sendHist, sendRName
  messages: [], // messages of the open room, sorted by ts
  searchQ: '',
  netWarn: '', // shown instead of "Chỉ có bạn" when the network blocks peers
  replyTo: null, // { id, name, text }
  unread: 0, // new messages in the open room while the tab is not viewed
};

export const peers = new Map(); // peerId -> { uid, name }; relay members use "relay:<uid>"
export const typingPeers = new Map(); // peerId -> timeout
export const relaySeen = new Map(); // uid -> last relay heartbeat (ms)

export const isRelayPid = (pid) => typeof pid === 'string' && pid.startsWith('relay:');
