/**
 * Account API (phase 2), backed by D1. Every route but /api/config and the
 * sign-in ones needs "Authorization: Bearer <token>".
 *
 * The server stores who is in which room and who is friends with whom, but no
 * room keys in the clear: a member's copy of a room key is sealed with their
 * account key (which only their devices hold), and an invite is sealed for the
 * recipient with a key both browsers derive (ECDH). So it still cannot read
 * messages.
 *
 *   GET    /api/config                       { googleClientId, devLogin }
 *   POST   /api/auth/google  {credential, device}     → { token, user }
 *   POST   /api/auth/dev     {email, name, device}     (local tests only)
 *   POST   /api/auth/logout
 *   GET    /api/me                            user + key material (sealed)
 *   PUT    /api/me           {name?, avatar?}
 *   PUT    /api/me/keys      {pub, vault, recovery, reset?}
 *   PUT    /api/me/recovery  {recovery}
 *   GET    /api/sessions     DELETE /api/sessions/<id>
 *   GET    /api/users/<id>/avatar
 *   GET    /api/rooms                         my rooms (sealed) + owner/kind/state
 *   PUT    /api/rooms/<topic> {sealed, create?, kind?, dmWith?}
 *   DELETE /api/rooms/<topic>                 leave
 *   GET    /api/rooms/<topic>/members
 *   POST   /api/rooms/<topic>/claim           become owner of a room without one
 *   POST   /api/rooms/<topic>/move {newTopic, remove[], invites[{to, sealed}]}   owner: new key
 *   GET    /api/friends      POST /api/friends {email}
 *   POST   /api/friends/<id>/accept   DELETE /api/friends/<id>
 *   GET    /api/invites      POST /api/invites {to, topic, sealed}   DELETE /api/invites/<id>
 *   POST   /api/link {pub}  → {code}          GET /api/link/<code>   (new device)
 *   GET    /api/link-pending  POST /api/link/<code> {reply}          (existing device)
 */
import { verifyGoogleToken } from './google';

export interface ApiEnv {
  DB: D1Database;
  GOOGLE_CLIENT_ID?: string;
  DEV_LOGIN?: string;
}

interface User {
  id: string; google_sub: string; email: string; name: string; avatar: string | null; avatar_v: number;
  pub: string | null; vault: string | null; recovery: string | null; created_at: number;
}

const SESSION_DAYS = 180;
const LINK_MINUTES = 10;
const TOPIC = /^[0-9a-f]{64}$/;
const ID = /^[a-z0-9]{16}$/;

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const fail = (status: number, message: string): never => { throw new HttpError(status, message); };

const now = () => Date.now();
function randomId(len = 16): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const b = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(b, (x) => abc[x % abc.length]).join('');
}
function randomToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
}
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function sealedValue(v: unknown, max = 4000): string {
  if (typeof v !== 'string' || !v || v.length > max || !/^[A-Za-z0-9+/=._-]+$/.test(v)) fail(400, 'bad sealed value');
  return v as string;
}
const pairKey = (x: string, y: string) => (x < y ? [x, y] : [y, x]);

function publicUser(u: Pick<User, 'id' | 'name' | 'avatar_v' | 'pub'> & { email?: string }) {
  return { id: u.id, name: u.name, avatarV: Math.max(0, u.avatar_v), pub: u.pub, ...(u.email ? { email: u.email } : {}) };
}

export async function handleApi(req: Request, url: URL, env: ApiEnv): Promise<Response> {
  try {
    return await route(req, url, env);
  } catch (e) {
    if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
    console.log('api error', String((e as Error)?.stack || e));
    return Response.json({ error: 'server error' }, { status: 500 });
  }
}

async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  if ((Number(req.headers.get('Content-Length')) || 0) > 200_000) fail(413, 'too large');
  try { return (await req.json()) as T; } catch { return fail(400, 'bad json'); }
}

async function route(req: Request, url: URL, env: ApiEnv): Promise<Response> {
  const p = url.pathname.replace(/^\/api/, '');
  const m = req.method;
  const db = env.DB;
  const devLogin = env.DEV_LOGIN === '1' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');

  if (p === '/config') return Response.json({ googleClientId: env.GOOGLE_CLIENT_ID || '', devLogin });

  /* ---------------- sign in ---------------- */
  if (p === '/auth/google' && m === 'POST') {
    const b = await body<{ credential?: string; device?: string }>(req);
    const prof = await verifyGoogleToken(String(b.credential || ''), env.GOOGLE_CLIENT_ID || '');
    if (!prof) fail(401, 'Đăng nhập Google không hợp lệ');
    return signIn(db, prof!.sub, prof!.email, prof!.name, text(b.device, 60));
  }
  if (p === '/auth/dev' && m === 'POST') {
    if (!devLogin) fail(404, 'Not found');
    const b = await body<{ email?: string; name?: string; device?: string }>(req);
    const email = text(b.email, 120).toLowerCase();
    if (!email.includes('@')) fail(400, 'email');
    return signIn(db, 'dev:' + email, email, text(b.name, 40) || email.split('@')[0], text(b.device, 60));
  }

  // Avatars are public by (unguessable) id so <img> tags can load them.
  const av = p.match(/^\/users\/([a-z0-9]{16})\/avatar$/);
  if (av && m === 'GET') {
    const row = await db.prepare('SELECT avatar FROM users WHERE id = ?').bind(av[1]).first<{ avatar: string | null }>();
    const mm = row?.avatar?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    if (!mm) return new Response('Not found', { status: 404 });
    return new Response(Uint8Array.from(atob(mm[2]), (c) => c.charCodeAt(0)), {
      headers: { 'Content-Type': mm[1], 'Cache-Control': 'public, max-age=31536000, immutable' },
    });
  }

  /* ---------------- joining with the owner's approval (guests too) ---------------- */
  if (p === '/joinlink' && m === 'POST') {
    // Knowing the topic means holding the room key, so any member may get the link.
    const b = await body<{ topic?: string }>(req);
    const topic = String(b.topic || '');
    if (!TOPIC.test(topic)) fail(400, 'topic');
    const room = await db.prepare('SELECT owner_id, kind FROM rooms WHERE topic = ?').bind(topic).first<{ owner_id: string | null; kind: string }>();
    if (room?.kind === 'dm') fail(403, 'Chat riêng không có link mời');
    if (!room?.owner_id) return Response.json({ id: null });
    await db.prepare('INSERT OR IGNORE INTO join_links (id, topic, created_at) VALUES (?, ?, ?)').bind(randomId(), topic, now()).run();
    const link = await db.prepare('SELECT id FROM join_links WHERE topic = ?').bind(topic).first<{ id: string }>();
    return Response.json({ id: link!.id });
  }
  const jm = p.match(/^\/join\/([a-z0-9]{16})$/);
  if (jm && m === 'POST') {
    const b = await body<{ name?: string; uid?: string; pub?: string }>(req);
    const link = await db.prepare('SELECT topic FROM join_links WHERE id = ?').bind(jm[1]).first<{ topic: string }>();
    if (!link) fail(404, 'Link mời không còn dùng được');
    const name = text(b.name, 40), uid = text(b.uid, 40), pub = sealedValue(b.pub, 200);
    if (!name || !/^[\w-]{4,40}$/.test(uid)) fail(400, 'Thiếu tên');
    const pending = await db.prepare("SELECT COUNT(*) AS c FROM join_reqs WHERE topic = ? AND status = 'pending'").bind(link!.topic).first<{ c: number }>();
    if ((pending?.c || 0) >= 50) fail(429, 'Phòng đang có quá nhiều yêu cầu chờ duyệt');
    const userId = req.headers.get('Authorization') ? (await session(req, db).catch(() => null))?.user.id || null : null;
    const id = randomId(), secret = randomToken();
    await db.prepare("INSERT INTO join_reqs (id, topic, name, uid, user_id, pub, secret, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)")
      .bind(id, link!.topic, name, uid, userId, pub, await sha256hex(secret), now(), now()).run();
    return Response.json({ req: id, secret });
  }
  const js = p.match(/^\/join-status\/([a-z0-9]{16})$/);
  if (js && m === 'GET') {
    const r = await db.prepare('SELECT status, reply FROM join_reqs WHERE id = ? AND secret = ?').bind(js[1], await sha256hex(url.searchParams.get('s') || '')).first<{ status: string; reply: string | null }>();
    if (!r) fail(404, 'Không có yêu cầu này');
    return Response.json({ status: r!.status, reply: r!.status === 'approved' ? r!.reply : null });
  }

  /* ---------------- everything else needs a session ---------------- */
  const auth = await session(req, db);
  const me = auth.user;

  if (p === '/auth/logout' && m === 'POST') {
    await db.prepare('DELETE FROM sessions WHERE id = ?').bind(auth.sid).run();
    return Response.json({ ok: true });
  }

  if (p === '/me' && m === 'GET') return Response.json({ user: selfView(me), keys: { pub: me.pub, vault: me.vault, recovery: me.recovery } });
  if (p === '/me' && m === 'PUT') {
    const b = await body<{ name?: string; avatar?: string | null }>(req);
    if (b.name !== undefined) {
      const name = text(b.name, 40);
      if (!name) fail(400, 'Tên trống');
      await db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, me.id).run();
    }
    if (b.avatar !== undefined) {
      const a = b.avatar;
      if (a !== null && (typeof a !== 'string' || a.length > 120_000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(a))) fail(400, 'Ảnh không hợp lệ');
      // The version only grows (photos are cached forever by version); negative = no photo now.
      await db.prepare('UPDATE users SET avatar = ?1, avatar_v = CASE WHEN ?1 IS NULL THEN -(ABS(avatar_v) + 1) ELSE ABS(avatar_v) + 1 END WHERE id = ?2').bind(a, me.id).run();
    }
    const u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(me.id).first<User>();
    return Response.json({ user: selfView(u!) });
  }
  if (p === '/me/keys' && m === 'PUT') {
    const b = await body<{ pub?: string; vault?: string; recovery?: string; reset?: boolean }>(req);
    if (me.pub && !b.reset) fail(409, 'Tài khoản đã có khoá');
    const pub = sealedValue(b.pub, 200), vault = sealedValue(b.vault), recovery = sealedValue(b.recovery);
    const stmts = [db.prepare('UPDATE users SET pub = ?, vault = ?, recovery = ? WHERE id = ?').bind(pub, vault, recovery, me.id)];
    // A reset makes old sealed copies unreadable: drop them.
    if (me.pub) stmts.push(db.prepare('DELETE FROM memberships WHERE user_id = ?').bind(me.id), db.prepare('DELETE FROM invites WHERE to_user = ?').bind(me.id));
    await db.batch(stmts);
    return Response.json({ ok: true });
  }
  if (p === '/me/recovery' && m === 'PUT') {
    const b = await body<{ recovery?: string }>(req);
    await db.prepare('UPDATE users SET recovery = ? WHERE id = ?').bind(sealedValue(b.recovery), me.id).run();
    return Response.json({ ok: true });
  }

  /* ---------------- devices ---------------- */
  if (p === '/sessions' && m === 'GET') {
    const { results } = await db.prepare('SELECT id, device, created_at, last_seen FROM sessions WHERE user_id = ? ORDER BY last_seen DESC').bind(me.id).all<{ id: string; device: string; created_at: number; last_seen: number }>();
    return Response.json({ sessions: results.map((s) => ({ id: s.id.slice(0, 16), device: s.device, createdAt: s.created_at, lastSeen: s.last_seen, current: s.id === auth.sid })) });
  }
  const sm = p.match(/^\/sessions\/([0-9a-f]{16})$/);
  if (sm && m === 'DELETE') {
    await db.prepare("DELETE FROM sessions WHERE user_id = ? AND substr(id, 1, 16) = ?").bind(me.id, sm[1]).run();
    return Response.json({ ok: true });
  }

  /* ---------------- rooms ---------------- */
  if (p === '/rooms' && m === 'GET') {
    const { results } = await db.prepare(
      `SELECT m.topic, m.sealed, m.state, m.updated_at, r.owner_id, r.kind, r.dm_key
         FROM memberships m LEFT JOIN rooms r ON r.topic = m.topic WHERE m.user_id = ?`,
    ).bind(me.id).all<{ topic: string; sealed: string; state: string; updated_at: number; owner_id: string | null; kind: string | null; dm_key: string | null }>();
    return Response.json({
      rooms: results.map((r) => ({
        topic: r.topic, sealed: r.sealed, state: r.state, updatedAt: r.updated_at,
        owner: r.owner_id, kind: r.kind || 'group',
        dmWith: r.dm_key ? r.dm_key.split(':').find((x) => x !== me.id) || null : null,
      })),
    });
  }
  if (p === '/join-requests' && m === 'GET') {
    const { results } = await db.prepare(
      `SELECT j.id, j.topic, j.name, j.uid, j.pub, j.created_at, u.email FROM join_reqs j
         JOIN rooms r ON r.topic = j.topic LEFT JOIN users u ON u.id = j.user_id
        WHERE r.owner_id = ? AND j.status = 'pending' ORDER BY j.created_at`,
    ).bind(me.id).all<{ id: string; topic: string; name: string; uid: string; pub: string; created_at: number; email: string | null }>();
    return Response.json({ requests: results.map((r) => ({ id: r.id, topic: r.topic, name: r.name, uid: r.uid, pub: r.pub, email: r.email, createdAt: r.created_at })) });
  }
  const jr = p.match(/^\/join-requests\/([a-z0-9]{16})$/);
  if (jr && m === 'POST') {
    const b = await body<{ approve?: boolean; reply?: string }>(req);
    const r = await db.prepare("SELECT j.id FROM join_reqs j JOIN rooms r ON r.topic = j.topic WHERE j.id = ? AND r.owner_id = ? AND j.status = 'pending'").bind(jr[1], me.id).first();
    if (!r) fail(404, 'Yêu cầu không còn');
    if (b.approve) await db.prepare("UPDATE join_reqs SET status = 'approved', reply = ?, updated_at = ? WHERE id = ?").bind(sealedValue(b.reply), now(), jr[1]).run();
    else await db.prepare("UPDATE join_reqs SET status = 'rejected', updated_at = ? WHERE id = ?").bind(now(), jr[1]).run();
    return Response.json({ ok: true });
  }

  const rm = p.match(/^\/rooms\/([0-9a-f]{64})(\/members|\/claim|\/move|\/guests)?$/);
  if (rm) {
    const topic = rm[1];
    const sub = rm[2] || '';
    const room = await db.prepare('SELECT * FROM rooms WHERE topic = ?').bind(topic).first<{ topic: string; owner_id: string | null; kind: string; dm_key: string | null }>();
    const mine = await db.prepare('SELECT state FROM memberships WHERE user_id = ? AND topic = ?').bind(me.id, topic).first<{ state: string }>();

    if (!sub && m === 'PUT') {
      const b = await body<{ sealed?: string; create?: boolean; kind?: string; dmWith?: string }>(req);
      const sealed = sealedValue(b.sealed);
      if (mine?.state === 'removed') fail(403, 'Bạn đã bị mời ra khỏi phòng này');
      if (room?.kind === 'dm' && !room.dm_key?.split(':').includes(me.id)) fail(403, 'Đây là cuộc trò chuyện riêng của hai người khác');
      const stmts: D1PreparedStatement[] = [];
      if (!room) {
        const dm = b.kind === 'dm' && typeof b.dmWith === 'string' && ID.test(b.dmWith);
        if (dm) {
          if (!(await areFriends(db, me.id, b.dmWith!))) fail(403, 'Chỉ nhắn riêng được với bạn bè');
          const key = pairKey(me.id, b.dmWith!).join(':');
          const other = await db.prepare('SELECT topic FROM rooms WHERE dm_key = ?').bind(key).first<{ topic: string }>();
          if (other) return Response.json({ error: 'dm exists', topic: other.topic }, { status: 409 });
          stmts.push(db.prepare("INSERT INTO rooms (topic, owner_id, kind, dm_key, created_at) VALUES (?, NULL, 'dm', ?, ?)").bind(topic, key, now()));
        } else {
          // Created here: I own it. Found in an old link: nobody does until someone claims it.
          stmts.push(db.prepare("INSERT INTO rooms (topic, owner_id, kind, created_at) VALUES (?, ?, 'group', ?)").bind(topic, b.create ? me.id : null, now()));
        }
      }
      stmts.push(db.prepare(
        `INSERT INTO memberships (user_id, topic, sealed, state, updated_at) VALUES (?, ?, ?, 'active', ?)
         ON CONFLICT (user_id, topic) DO UPDATE SET sealed = excluded.sealed, state = 'active', updated_at = excluded.updated_at`,
      ).bind(me.id, topic, sealed, now()));
      await db.batch(stmts);
      return Response.json({ ok: true });
    }
    if (!sub && m === 'DELETE') {
      const stmts = [db.prepare('DELETE FROM memberships WHERE user_id = ? AND topic = ?').bind(me.id, topic)];
      if (room?.owner_id === me.id) stmts.push(db.prepare('UPDATE rooms SET owner_id = NULL WHERE topic = ?').bind(topic));
      await db.batch(stmts);
      return Response.json({ ok: true });
    }
    if (!mine || mine.state !== 'active') fail(403, 'Bạn không ở trong phòng này');

    if (sub === '/members' && m === 'GET') {
      const { results } = await db.prepare(
        `SELECT u.id, u.name, u.avatar_v, u.pub FROM memberships m JOIN users u ON u.id = m.user_id
          WHERE m.topic = ? AND m.state = 'active' ORDER BY u.name`,
      ).bind(topic).all<User>();
      return Response.json({ owner: room?.owner_id || null, kind: room?.kind || 'group', members: results.map(publicUser) });
    }
    if (sub === '/guests' && m === 'GET') {
      // Approved guests without an account: the owner re-seals new keys for them (or leaves them out).
      const { results } = await db.prepare("SELECT id, name, uid, pub FROM join_reqs WHERE topic = ? AND status = 'approved' AND user_id IS NULL ORDER BY name").bind(topic).all();
      return Response.json({ guests: results });
    }
    if (sub === '/claim' && m === 'POST') {
      if (room?.owner_id) fail(409, 'Phòng đã có chủ');
      if (room?.kind === 'dm') fail(400, 'Phòng chat riêng không có chủ');
      await db.prepare('UPDATE rooms SET owner_id = ? WHERE topic = ? AND owner_id IS NULL').bind(me.id, topic).run();
      return Response.json({ ok: true });
    }
    if (sub === '/move' && m === 'POST') {
      // New key for the room: kept members get it through sealed invites, removed ones lose the room.
      if (room?.owner_id !== me.id) fail(403, 'Chỉ chủ phòng làm được việc này');
      const b = await body<{ newTopic?: string; remove?: string[]; invites?: { to: string; sealed: string }[]; guests?: { id: string; reply: string }[]; removeGuests?: string[] }>(req);
      const newTopic = String(b.newTopic || '');
      if (!TOPIC.test(newTopic) || newTopic === topic) fail(400, 'newTopic');
      const remove = (Array.isArray(b.remove) ? b.remove : []).filter((x) => ID.test(x) && x !== me.id).slice(0, 500);
      const invites = (Array.isArray(b.invites) ? b.invites : []).slice(0, 500);
      const { results: members } = await db.prepare("SELECT user_id FROM memberships WHERE topic = ? AND state = 'active'").bind(topic).all<{ user_id: string }>();
      const memberSet = new Set(members.map((x) => x.user_id));
      const stmts: D1PreparedStatement[] = [
        db.prepare("INSERT INTO rooms (topic, owner_id, kind, created_at) VALUES (?, ?, 'group', ?)").bind(newTopic, me.id, now()),
        db.prepare('UPDATE rooms SET owner_id = NULL WHERE topic = ?').bind(topic),
      ];
      for (const id of remove) stmts.push(db.prepare("UPDATE memberships SET state = 'removed', updated_at = ? WHERE user_id = ? AND topic = ?").bind(now(), id, topic));
      for (const inv of invites) {
        if (!ID.test(inv?.to) || !memberSet.has(inv.to) || remove.includes(inv.to) || inv.to === me.id) continue;
        stmts.push(db.prepare("INSERT INTO invites (id, to_user, from_user, kind, topic, sealed, created_at) VALUES (?, ?, ?, 'move', ?, ?, ?)").bind(randomId(), inv.to, me.id, topic, sealedValue(inv.sealed), now()));
      }
      // Guests: kept ones get the new key, removed ones lose the room; the old approval link stops working.
      for (const id of (Array.isArray(b.removeGuests) ? b.removeGuests : []).filter((x) => ID.test(x)).slice(0, 500)) {
        stmts.push(db.prepare("UPDATE join_reqs SET status = 'removed', reply = NULL, updated_at = ? WHERE id = ? AND topic = ?").bind(now(), id, topic));
      }
      for (const g of (Array.isArray(b.guests) ? b.guests : []).slice(0, 500)) {
        if (!ID.test(g?.id)) continue;
        stmts.push(db.prepare("UPDATE join_reqs SET topic = ?, reply = ?, updated_at = ? WHERE id = ? AND topic = ? AND status = 'approved'").bind(newTopic, sealedValue(g.reply), now(), g.id, topic));
      }
      stmts.push(
        db.prepare("UPDATE join_reqs SET topic = ? WHERE topic = ? AND status = 'pending'").bind(newTopic, topic),
        db.prepare('DELETE FROM join_links WHERE topic = ?').bind(topic),
      );
      await db.batch(stmts);
      return Response.json({ ok: true });
    }
    fail(405, 'Method not allowed');
  }

  /* ---------------- friends ---------------- */
  if (p === '/friends' && m === 'GET') {
    const { results } = await db.prepare(
      `SELECT f.status, f.requested_by, u.id, u.name, u.email, u.avatar_v, u.pub FROM friends f
         JOIN users u ON u.id = CASE WHEN f.a = ?1 THEN f.b ELSE f.a END
        WHERE f.a = ?1 OR f.b = ?1 ORDER BY u.name`,
    ).bind(me.id).all<User & { status: string; requested_by: string }>();
    const pick = (f: (r: (typeof results)[number]) => boolean) => results.filter(f).map((r) => publicUser(r));
    return Response.json({
      friends: pick((r) => r.status === 'accepted'),
      incoming: pick((r) => r.status === 'pending' && r.requested_by !== me.id),
      outgoing: pick((r) => r.status === 'pending' && r.requested_by === me.id),
    });
  }
  if (p === '/friends' && m === 'POST') {
    const b = await body<{ email?: string }>(req);
    const email = text(b.email, 120).toLowerCase();
    if (!email.includes('@')) fail(400, 'Email không hợp lệ');
    const other = await db.prepare('SELECT * FROM users WHERE email = ? ORDER BY created_at LIMIT 1').bind(email).first<User>();
    if (!other) fail(404, 'Chưa có ai dùng Chat nhanh với email này');
    if (other!.id === me.id) fail(400, 'Đây là email của bạn');
    const [a, bb] = pairKey(me.id, other!.id);
    const cur = await db.prepare('SELECT * FROM friends WHERE a = ? AND b = ?').bind(a, bb).first<{ status: string; requested_by: string }>();
    if (cur?.status === 'accepted') return Response.json({ status: 'accepted', user: publicUser(other!) });
    if (cur && cur.requested_by !== me.id) {
      await db.prepare("UPDATE friends SET status = 'accepted' WHERE a = ? AND b = ?").bind(a, bb).run();
      return Response.json({ status: 'accepted', user: publicUser(other!) });
    }
    if (!cur) await db.prepare("INSERT INTO friends (a, b, status, requested_by, created_at) VALUES (?, ?, 'pending', ?, ?)").bind(a, bb, me.id, now()).run();
    return Response.json({ status: 'pending', user: publicUser(other!) });
  }
  const fm = p.match(/^\/friends\/([a-z0-9]{16})(\/accept)?$/);
  if (fm) {
    const [a, bb] = pairKey(me.id, fm[1]);
    if (fm[2] && m === 'POST') {
      const r = await db.prepare("UPDATE friends SET status = 'accepted' WHERE a = ? AND b = ? AND requested_by != ?").bind(a, bb, me.id).run();
      if (!r.meta.changes) fail(404, 'Không có lời mời kết bạn');
      return Response.json({ ok: true });
    }
    if (!fm[2] && m === 'DELETE') {
      await db.prepare('DELETE FROM friends WHERE a = ? AND b = ?').bind(a, bb).run();
      return Response.json({ ok: true });
    }
  }

  /* ---------------- invites ---------------- */
  if (p === '/invites' && m === 'GET') {
    const { results } = await db.prepare(
      `SELECT i.id, i.kind, i.topic, i.sealed, i.created_at, u.id AS uid, u.name, u.avatar_v, u.pub
         FROM invites i JOIN users u ON u.id = i.from_user WHERE i.to_user = ? ORDER BY i.created_at`,
    ).bind(me.id).all<{ id: string; kind: string; topic: string; sealed: string; created_at: number; uid: string; name: string; avatar_v: number; pub: string | null }>();
    return Response.json({
      invites: results.map((i) => ({ id: i.id, kind: i.kind, topic: i.topic, sealed: i.sealed, createdAt: i.created_at, from: publicUser({ id: i.uid, name: i.name, avatar_v: i.avatar_v, pub: i.pub }) })),
    });
  }
  if (p === '/invites' && m === 'POST') {
    const b = await body<{ to?: string; topic?: string; sealed?: string }>(req);
    const to = String(b.to || ''), topic = String(b.topic || '');
    if (!ID.test(to) || !TOPIC.test(topic)) fail(400, 'bad invite');
    if (!(await areFriends(db, me.id, to))) fail(403, 'Chỉ mời được bạn bè');
    const mine = await db.prepare("SELECT 1 FROM memberships WHERE user_id = ? AND topic = ? AND state = 'active'").bind(me.id, topic).first();
    if (!mine) fail(403, 'Bạn không ở trong phòng này');
    const removed = await db.prepare("SELECT 1 FROM memberships WHERE user_id = ? AND topic = ? AND state = 'removed'").bind(to, topic).first();
    if (removed) fail(403, 'Người này đã bị mời ra khỏi phòng');
    await db.prepare('DELETE FROM invites WHERE to_user = ? AND topic = ? AND kind = ?').bind(to, topic, 'room').run();
    await db.prepare("INSERT INTO invites (id, to_user, from_user, kind, topic, sealed, created_at) VALUES (?, ?, ?, 'room', ?, ?, ?)").bind(randomId(), to, me.id, topic, sealedValue(b.sealed), now()).run();
    return Response.json({ ok: true });
  }
  const im = p.match(/^\/invites\/([a-z0-9]{16})$/);
  if (im && m === 'DELETE') {
    await db.prepare('DELETE FROM invites WHERE id = ? AND to_user = ?').bind(im[1], me.id).run();
    return Response.json({ ok: true });
  }

  /* ---------------- adding a device ---------------- */
  await db.prepare('DELETE FROM links WHERE created_at < ?').bind(now() - LINK_MINUTES * 60_000).run();
  if (p === '/link' && m === 'POST') {
    const b = await body<{ pub?: string }>(req);
    const pub = sealedValue(b.pub, 200);
    await db.prepare('DELETE FROM links WHERE user_id = ? AND pub = ?').bind(me.id, pub).run();
    let code = '';
    for (let i = 0; i < 5 && !code; i++) {
      const c = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
      const r = await db.prepare('INSERT OR IGNORE INTO links (code, user_id, pub, created_at) VALUES (?, ?, ?, ?)').bind(c, me.id, pub, now()).run();
      if (r.meta.changes) code = c;
    }
    if (!code) fail(503, 'Thử lại');
    return Response.json({ code });
  }
  if (p === '/link-pending' && m === 'GET') {
    const { results } = await db.prepare('SELECT code, pub, created_at FROM links WHERE user_id = ? AND reply IS NULL').bind(me.id).all<{ code: string; pub: string; created_at: number }>();
    return Response.json({ links: results.map((l) => ({ code: l.code, pub: l.pub, createdAt: l.created_at })) });
  }
  const lm = p.match(/^\/link\/(\d{6})$/);
  if (lm) {
    const link = await db.prepare('SELECT * FROM links WHERE code = ? AND user_id = ?').bind(lm[1], me.id).first<{ code: string; pub: string; reply: string | null }>();
    if (!link) fail(404, 'Mã đã hết hạn');
    if (m === 'GET') {
      if (link!.reply) await db.prepare('DELETE FROM links WHERE code = ?').bind(lm[1]).run();
      return Response.json({ reply: link!.reply });
    }
    if (m === 'POST') {
      const b = await body<{ reply?: string }>(req);
      await db.prepare('UPDATE links SET reply = ? WHERE code = ? AND user_id = ?').bind(sealedValue(b.reply), lm[1], me.id).run();
      return Response.json({ ok: true });
    }
  }

  return fail(404, 'Not found');
}

/* ---------------- helpers ---------------- */

function selfView(u: User) {
  return { id: u.id, email: u.email, name: u.name, avatarV: Math.max(0, u.avatar_v), hasKeys: !!u.pub };
}

async function areFriends(db: D1Database, x: string, y: string): Promise<boolean> {
  const [a, b] = pairKey(x, y);
  return !!(await db.prepare("SELECT 1 FROM friends WHERE a = ? AND b = ? AND status = 'accepted'").bind(a, b).first());
}

async function signIn(db: D1Database, sub: string, email: string, name: string, device: string): Promise<Response> {
  let user = await db.prepare('SELECT * FROM users WHERE google_sub = ?').bind(sub).first<User>();
  if (!user) {
    user = { id: randomId(), google_sub: sub, email, name, avatar: null, avatar_v: 0, pub: null, vault: null, recovery: null, created_at: now() };
    await db.prepare('INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?)').bind(user.id, sub, email, name, user.created_at).run();
  } else if (user.email !== email) {
    await db.prepare('UPDATE users SET email = ? WHERE id = ?').bind(email, user.id).run();
    user.email = email;
  }
  const token = randomToken();
  await db.prepare('INSERT INTO sessions (id, user_id, device, created_at, last_seen) VALUES (?, ?, ?, ?, ?)').bind(await sha256hex(token), user.id, device, now(), now()).run();
  return Response.json({ token, user: selfView(user), keys: { pub: user.pub, vault: user.vault, recovery: user.recovery } });
}

async function session(req: Request, db: D1Database): Promise<{ sid: string; user: User }> {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || token.length > 100) fail(401, 'Chưa đăng nhập');
  const sid = await sha256hex(token);
  const s = await db.prepare('SELECT user_id, last_seen FROM sessions WHERE id = ?').bind(sid).first<{ user_id: string; last_seen: number }>();
  if (!s || s.last_seen < now() - SESSION_DAYS * 86400_000) fail(401, 'Phiên đăng nhập đã hết, đăng nhập lại');
  const user = await db.prepare('SELECT * FROM users WHERE id = ?').bind(s!.user_id).first<User>();
  if (!user) fail(401, 'Tài khoản không còn');
  if (s!.last_seen < now() - 3600_000) await db.prepare('UPDATE sessions SET last_seen = ? WHERE id = ?').bind(now(), sid).run();
  return { sid, user: user! };
}
