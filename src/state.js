/** Mutable state shared by the UI and the network layer. */
export const state = {
  current: null, // open room: { r, k, name, renamedAt }
  bus: null, // server connection of the open room (net/server-bus.js)
  act: {}, // senders for the open room: sendHello, sendMsg, sendReact, sendTyping, sendRName
  messages: [], // messages of the open room, sorted by ts
  searchQ: '',
  netWarn: '', // connection problem shown in the header
  replyTo: null, // { id, name, text }
  unread: 0, // new messages in the open room while the tab is not viewed
};

export const peers = new Map(); // connection id -> { uid, name }
export const typingPeers = new Map(); // connection id -> timeout
