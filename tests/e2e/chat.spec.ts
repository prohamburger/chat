// End-to-end: real browsers against the real worker (wrangler dev locally, or BASE_URL).
import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

async function join(browser: Browser, name: string, hash: string): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['microphone'] });
  // No YouTube in tests (CI machines often may not play it); screenshots runs keep it.
  if (!process.env.SKIN_SHOTS) await ctx.route(/^https:\/\/(www\.youtube\.com|i\.ytimg\.com)\//, (r) => r.abort());
  const page = await ctx.newPage();
  await page.addInitScript((n) => localStorage.setItem('cn_name', n), name);
  await page.goto('./' + hash);
  return page;
}

const roomHash = (tag = '') => `#r=e2e${tag}${Date.now()}&k=k${Math.random().toString(36).slice(2)}`;
const roomId = (hash: string) => new URLSearchParams(hash.slice(1)).get('r')!;
const status = (p: Page) => p.locator('[data-test=status]');
const messages = (p: Page) => p.locator('[data-test=messages]');
const msg = (p: Page, text: string) => p.locator('.msg', { hasText: text });
async function say(page: Page, text: string) {
  await page.fill('[data-test=input]', text);
  await page.press('[data-test=input]', 'Enter');
}
async function answer(page: Page, value?: string) {
  if (value !== undefined) await page.fill('.dlg input', value);
  await page.click('.dlg button[type=submit]');
}

test('three members see each other, messages, reactions and stickers', async ({ browser }) => {
  const hash = roomHash();
  const an = await join(browser, 'An', hash);
  const binh = await join(browser, 'Binh', hash);
  const chi = await join(browser, 'Chi', hash);
  for (const p of [an, binh, chi]) await expect(status(p)).toContainText('3 người đang online', { timeout: 15_000 });

  await say(an, 'chào từ An');
  await say(binh, 'Bình đây');
  for (const p of [an, binh, chi]) {
    await expect(messages(p)).toContainText('chào từ An');
    await expect(messages(p)).toContainText('Bình đây');
  }
  await expect(an.locator('.msg.mine')).toContainText('chào từ An');
  await expect(an.locator('.msg:not(.mine)')).toContainText('Bình đây');

  await chi.click('[data-test=emoji]');
  await chi.click('[data-test=sticker-tab]');
  await chi.locator('[data-sticker]').first().click();
  await expect(binh.locator('[data-test=messages] img.sticker')).toHaveCount(1);

  await msg(binh, 'chào từ An').hover();
  await msg(binh, 'chào từ An').locator('.tool', { hasText: '❤️' }).click();
  await expect(msg(an, 'chào từ An').locator('.react')).toContainText('❤️1');

  await chi.context().close();
  await expect(status(an)).toContainText('2 người đang online');
});

test('history, images and files are kept on the server', async ({ browser }) => {
  const hash = roomHash();
  const an = await join(browser, 'An', hash);
  await expect(status(an)).toContainText('Chỉ có bạn', { timeout: 15_000 });
  for (const t of ['một', 'hai', 'ba']) await say(an, 'tin ' + t);

  const png = await an.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 200;
    const g = c.getContext('2d')!; g.fillStyle = '#3a7'; g.fillRect(0, 0, 320, 200);
    return c.toDataURL('image/png').split(',')[1];
  });
  await an.setInputFiles('[data-test=file]', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(an.locator('[data-test=messages] img.photo')).toHaveCount(1);
  await an.setInputFiles('[data-test=file]', { name: 'ghi-chu.txt', mimeType: 'text/plain', buffer: Buffer.from('nội dung bí mật') });
  await expect(msg(an, 'ghi-chu.txt').locator('.file-card')).toBeVisible();
  await expect(an.locator('.msg.mine').last()).toContainText('Đã gửi', { timeout: 15_000 });
  await an.context().close();

  const dung = await join(browser, 'Dung', hash);
  for (const t of ['một', 'hai', 'ba']) await expect(messages(dung)).toContainText('tin ' + t, { timeout: 15_000 });
  await expect(dung.locator('[data-test=messages] img.photo')).toHaveCount(1, { timeout: 15_000 });
  const [download] = await Promise.all([dung.waitForEvent('download'), msg(dung, 'ghi-chu.txt').locator('.file-card').click()]);
  expect(download.suggestedFilename()).toBe('ghi-chu.txt');
  expect(readFileSync(await download.path(), 'utf8')).toBe('nội dung bí mật');
});

test('edit, recall and seen receipts', async ({ browser }) => {
  const hash = roomHash();
  const an = await join(browser, 'An', hash);
  const binh = await join(browser, 'Binh', hash);
  await expect(status(an)).toContainText('2 người đang online', { timeout: 15_000 });

  await say(an, 'sai chinh ta');
  await expect(messages(binh)).toContainText('sai chinh ta');
  // Edit with the up arrow in an empty box, as in most chat apps.
  await an.press('[data-test=input]', 'ArrowUp');
  await expect(an.locator('[data-test=input]')).toHaveValue('sai chinh ta');
  await an.fill('[data-test=input]', 'đúng chính tả');
  await an.press('[data-test=input]', 'Enter');
  await expect(msg(binh, 'đúng chính tả')).toContainText('đã sửa');
  await expect(messages(binh)).not.toContainText('sai chinh ta');

  // Binh reads it: An sees Binh's avatar under the message.
  await binh.bringToFront();
  await binh.locator('[data-test=input]').focus();
  await expect(msg(an, 'đúng chính tả').locator('.seen-av')).toHaveCount(1, { timeout: 15_000 });

  await say(an, 'gửi nhầm');
  await expect(messages(binh)).toContainText('gửi nhầm');
  await msg(an, 'gửi nhầm').hover();
  await msg(an, 'gửi nhầm').locator('[data-test=recall]').click();
  await answer(an);
  await expect(messages(binh)).toContainText('Tin nhắn đã thu hồi');
  await expect(messages(binh)).not.toContainText('gửi nhầm');

  // Someone joining later sees the edit and the recall too.
  const chi = await join(browser, 'Chi', hash);
  await expect(messages(chi)).toContainText('đúng chính tả', { timeout: 15_000 });
  // The recalled message was deleted from the server, so newcomers never see it at all.
  await expect(messages(chi)).not.toContainText('gửi nhầm');
});

test('voice messages', async ({ browser }) => {
  const hash = roomHash();
  const an = await join(browser, 'An', hash);
  const binh = await join(browser, 'Binh', hash);
  await expect(status(an)).toContainText('2 người đang online', { timeout: 15_000 });
  await an.click('[data-test=mic]');
  await expect(an.locator('.recording')).toBeVisible();
  await an.waitForTimeout(1500);
  await an.click('[data-test=rec-send]');
  await expect(binh.locator('.msg .voice')).toHaveCount(1, { timeout: 15_000 });
  await binh.locator('.msg .voice-play').click();
  await expect(binh.locator('.msg .voice-play [aria-hidden]')).toHaveCount(1);
  await expect(binh.locator('.toast.show')).toHaveCount(0);
});

test('unread badges, renames and reconnecting after going offline', async ({ browser }) => {
  const room1 = roomHash();
  const room2 = roomHash('b');
  const an = await join(browser, 'An', room1);
  const binh = await join(browser, 'Binh', room1);
  await expect(status(an)).toContainText('2 người đang online', { timeout: 15_000 });

  await binh.evaluate((h) => { location.hash = h; }, room2);
  await expect(status(binh)).toContainText('Chỉ có bạn', { timeout: 15_000 });
  await binh.evaluate((h) => { location.hash = h; }, room1);
  await expect(status(binh)).toContainText('2 người đang online', { timeout: 15_000 });
  const chi = await join(browser, 'Chi', room2);
  await expect(status(chi)).toContainText('Chỉ có bạn', { timeout: 15_000 });
  await say(chi, 'tin ở phòng 2');
  await expect(binh.locator(`.room[data-room="${roomId(room2)}"] [data-test=badge]`)).toHaveText('1');

  // The list is ordered by the latest message; opening a room never moves it.
  const order = () => binh.locator('.room').evaluateAll((els) => els.map((e) => e.getAttribute('data-room')));
  expect(await order()).toEqual([roomId(room2), roomId(room1)]);
  await binh.click(`.room[data-room="${roomId(room2)}"]`);
  await expect(binh.locator('.room.active')).toHaveAttribute('data-room', roomId(room2));
  await expect(binh.locator(`.room[data-room="${roomId(room2)}"] [data-test=badge]`)).toHaveCount(0);
  await binh.click(`.room[data-room="${roomId(room1)}"]`);
  await expect(binh.locator('.room.active')).toHaveAttribute('data-room', roomId(room1));
  await expect(status(binh)).toContainText('2 người đang online', { timeout: 15_000 });
  expect(await order()).toEqual([roomId(room2), roomId(room1)]);

  await an.click('.chat-head [title="Đổi tên phòng"]');
  await answer(an, 'Hội bạn thân');
  await expect(binh.locator('[data-test=room-name]')).toHaveText('Hội bạn thân');

  await binh.context().setOffline(true);
  await expect(status(binh)).toContainText('Mất kết nối', { timeout: 15_000 });
  await say(an, 'lúc Bình mất mạng');
  await binh.context().setOffline(false);
  await expect(messages(binh)).toContainText('lúc Bình mất mạng', { timeout: 40_000 });
  await expect(status(an)).toContainText('2 người đang online');
});

test('older messages load when scrolling up', async ({ browser }) => {
  test.setTimeout(180_000);
  const hash = roomHash();
  const an = await join(browser, 'An', hash);
  await expect(status(an)).toContainText('Chỉ có bạn', { timeout: 15_000 });
  // 170 messages, paced under the server's rate limit.
  await an.evaluate(async () => {
    const pinia = (document.querySelector('#app') as unknown as { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, { sendText(t: string): Promise<void> }> } } } } }).__vue_app__.config.globalProperties.$pinia;
    const chat = pinia._s.get('chat')!;
    for (let i = 1; i <= 170; i++) { chat.sendText('tin số ' + i); await new Promise((r) => setTimeout(r, i < 50 ? 30 : 210)); }
  });
  await expect(an.locator('.msg.mine').last()).toContainText('Đã gửi', { timeout: 30_000 });
  await an.context().close();

  const binh = await join(browser, 'Binh', hash);
  await expect(messages(binh)).toContainText('tin số 170', { timeout: 15_000 });
  // Only the newest events come first; the oldest arrive when scrolling up.
  await expect(binh.locator('.msg .text', { hasText: /^tin số 1$/ })).toHaveCount(0);
  for (let i = 0; i < 6; i++) {
    await messages(binh).evaluate((el) => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')); });
    await binh.waitForTimeout(600);
  }
  await expect(binh.locator('.msg .text', { hasText: /^tin số 1$/ })).toHaveCount(1, { timeout: 15_000 });
  await expect(binh.locator('.msg .text', { hasText: /^tin số \d+$/ })).toHaveCount(170);
});

test('a room with eight people: everybody gets every message once', async ({ browser }) => {
  const hash = roomHash();
  const names = ['An', 'Binh', 'Chi', 'Dung', 'Em', 'Giang', 'Ha', 'Khoa'];
  const pages: Page[] = [];
  for (const n of names) pages.push(await join(browser, n, hash));
  for (const p of pages) await expect(status(p)).toContainText('8 người đang online', { timeout: 20_000 });
  await Promise.all(pages.map((p, i) => say(p, 'xin chào từ ' + names[i])));
  for (const p of pages) {
    for (const n of names) await expect(messages(p)).toContainText('xin chào từ ' + n);
    await expect(p.locator('.msg .text', { hasText: /^xin chào từ/ })).toHaveCount(8);
  }
});

test('two tabs of one browser are the same person', async ({ browser }) => {
  const hash = roomHash('tabs');
  const an = await join(browser, 'An', hash);
  const an2 = await an.context().newPage();
  await an2.goto('./' + hash);
  const binh = await join(browser, 'Binh', hash);
  await expect(status(binh)).toContainText('2 người đang online', { timeout: 15_000 });
  await expect(status(an)).toContainText('2 người đang online');
  await say(an, 'gửi từ tab 1');
  await expect(an2.locator('.msg.mine', { hasText: 'gửi từ tab 1' })).toBeVisible();
  await expect(binh.locator('.msg:not(.mine)', { hasText: 'gửi từ tab 1' })).toBeVisible();
  // Closing one tab keeps the person online.
  await an2.close();
  await binh.waitForTimeout(1500);
  await expect(status(binh)).toContainText('2 người đang online');
});

test('a line above the input shows who is typing', async ({ browser }) => {
  const hash = roomHash('typing');
  const an = await join(browser, 'An', hash);
  const binh = await join(browser, 'Binh', hash);
  await expect(status(an)).toContainText('2 người đang online', { timeout: 15_000 });
  await binh.locator('[data-test=input]').pressSequentially('đang gõ');
  await expect(an.locator('[data-test=typing-line]')).toHaveText('Binh đang soạn tin…');
  await expect(binh.locator('[data-test=typing-line]')).toHaveCount(0); // never myself
  await binh.press('[data-test=input]', 'Enter');
  await expect(msg(an, 'đang gõ')).toBeVisible();
  await expect(an.locator('[data-test=typing-line]')).toHaveCount(0);
});

test('listening together: a shared YouTube queue, first come first played', async ({ browser }) => {
  const hash = roomHash('music');
  const an = await join(browser, 'An', hash);
  const binh = await join(browser, 'Binh', hash);
  await expect(status(an)).toContainText('2 người đang online', { timeout: 15_000 });
  const openMusic = async (p: Page) => {
    if (!(await p.locator('[data-test=music]').isVisible())) await p.click('[data-test=info]');
    await p.click('[data-test=music-open]');
  };
  const addLink = async (p: Page, v: string) => {
    await p.fill('[data-test=music-q]', 'https://youtu.be/' + v);
    await p.locator('[data-test=music-add]').click();
    await expect(p.locator('[data-test=music-q]')).toHaveValue('');
  };
  const queue = (p: Page) => p.locator('[data-test=music-queue] li').evaluateAll((els) => els.map((e) => e.getAttribute('data-v') || ''));
  const [A, B, C] = ['dQw4w9WgXcQ', '9bZkp7q19f0', 'kJQP7kiw5Fk'];

  await openMusic(an);
  await openMusic(binh);
  await addLink(an, A); // nothing playing: it starts at once, for everybody
  await expect(binh.locator('[data-test=now-playing]')).toHaveAttribute('data-v', A);
  await expect(binh.locator('[data-test=np-listen]')).toHaveText('Nghe cùng');

  // Two people add at the same moment: both land in the queue.
  await Promise.all([addLink(binh, B), addLink(an, C)]);
  await expect.poll(async () => (await queue(an)).sort()).toEqual([B, C].sort());
  expect(await queue(binh)).toEqual(await queue(an));

  // Move the last one up, then remove one; everybody sees the same queue.
  const [first, second] = await queue(an);
  await an.locator(`[data-test=music-queue] li[data-v="${second}"] [data-test=music-bump]`).click();
  await expect.poll(() => queue(binh)).toEqual([second, first]);
  if (process.env.SKIN_SHOTS) {
    await an.fill('[data-test=music-q]', 'son tung');
    await expect(an.locator('.music-suggest li').first()).toBeVisible();
    await an.waitForTimeout(1500); // let the YouTube player draw
    await an.screenshot({ path: `${process.env.SKIN_SHOTS}/music.png` });
    await binh.screenshot({ path: `${process.env.SKIN_SHOTS}/music-binh.png` });
    await an.fill('[data-test=music-q]', '');
  }
  await binh.locator(`[data-test=music-queue] li[data-v="${first}"] [data-test=music-remove]`).click();
  await expect.poll(() => queue(an)).toEqual([second]);

  // Skip: the next song plays for everybody and leaves the queue.
  await an.locator('.music-now [title="Bài tiếp theo"]').click();
  await expect(binh.locator('[data-test=now-playing]')).toHaveAttribute('data-v', second);
  await expect(binh.locator('[data-test=music-queue]')).toHaveCount(0);

  // The compact bar's controls act for everybody; the room list shows notes for a room playing music.
  await an.click('[data-test=np-toggle]');
  await expect(binh.locator('[data-test=now-playing] .np-cover')).not.toHaveClass(/on/);
  await expect(an.locator(`[data-room] [data-test=music-notes]`)).toHaveCount(0);
  await an.click('[data-test=np-toggle]');
  await expect(an.locator(`.room.active [data-test=music-notes]`)).toBeVisible();
  await expect(an.locator('[data-test=music-bg]').last()).toHaveCSS('pointer-events', 'none'); // the cover behind the messages
  // Binh moves to another room: the music room, now in the background, still shows its notes.
  await binh.click('[data-test=new-room]');
  await binh.fill('.dlg input', 'Phòng khác');
  await binh.click('.dlg button[type=submit]');
  await expect(binh.locator('[data-test=room-name]')).toHaveText('Phòng khác');
  await expect(binh.locator('.room:not(.active) [data-test=music-notes]')).toBeVisible({ timeout: 15_000 });
  await expect(binh.locator('.room.active [data-test=music-notes]')).toHaveCount(0);
  // Binh was listening: the music goes on while he chats elsewhere, and follows the room's queue.
  await expect(binh.locator('[data-test=music-elsewhere]')).toContainText('Đang nghe nhạc của Phòng E2EM');
  await expect(binh.locator('[data-test=music-player]')).toHaveAttribute('data-shown', '0'); // hidden, still playing
  await expect(an.locator('[data-test=music-player]')).toHaveAttribute('data-shown', '1'); // in An's room info
  await expect(binh.locator('[data-test=music-player]')).toHaveAttribute('data-v', second);
  if (process.env.SKIN_SHOTS) {
    await an.waitForTimeout(1500);
    await an.screenshot({ path: `${process.env.SKIN_SHOTS}/music-bar.png` });
    await binh.screenshot({ path: `${process.env.SKIN_SHOTS}/music-list.png` });
  }
  await an.click('[data-test=info]'); // info closed: the video hides, the music goes on
  await expect(an.locator('[data-test=music-player]')).toHaveAttribute('data-shown', '0');
  await an.click('[data-test=info]');
  await expect(an.locator('[data-test=music-player]')).toHaveAttribute('data-shown', '1');

  // Someone joining later gets the same state.
  const chi = await join(browser, 'Chi', hash);
  await expect(chi.locator('[data-test=now-playing]')).toHaveAttribute('data-v', second, { timeout: 15_000 });

  // The queue is empty: skipping stops the music for everybody, Binh's too, though he is elsewhere.
  await an.click('[data-test=np-skip]');
  await expect(binh.locator('[data-test=music-player]')).toHaveCount(0);
  await expect(binh.locator('[data-test=music-notes]')).toHaveCount(0);
  await expect(chi.locator('[data-test=now-playing]')).toHaveCount(0);

  // Every pick is a card in the chat, from whoever picked it: the others score it…
  const card = (p: Page, v: string) => p.locator(`[data-test=song-card][data-v="${v}"]`);
  await expect(card(chi, A)).toBeVisible();
  await expect(card(chi, B)).toBeVisible();
  await expect(card(an, A).locator('[data-test=song-stars]')).toHaveCount(0); // not my own pick
  await card(chi, A).locator('[data-test=song-stars] button').nth(3).click(); // 4 stars
  await expect(card(an, A).locator('[data-test=song-avg]')).toContainText('4.0');
  await expect(card(an, A).locator('[data-test=song-gold]')).toHaveCount(0);
  // The message tools offer stars instead of emoji on a song card: 5 stars turn it gold.
  const msgA = chi.locator('.msg', { has: card(chi, A) });
  await msgA.hover();
  await msgA.locator('[data-test=tool-star]').nth(4).click();
  await expect(card(an, A).locator('[data-test=song-avg]')).toContainText('5.0');
  await expect(card(an, A).locator('[data-test=song-gold]')).toBeVisible();
  await expect(an.locator('.msg', { has: card(an, A) }).locator('[data-test=tool-star]')).toHaveCount(0); // not on my own pick
  // …and vote to hear it again: more than half of the people here (An + Chi) puts it back on.
  await card(an, A).locator('[data-test=song-yes]').click();
  await expect(card(chi, A).locator('[data-test=song-yes]')).toContainText('1');
  await expect(chi.locator('[data-test=now-playing]')).toHaveCount(0); // 1 of 2 is not enough
  await card(chi, A).locator('[data-test=song-yes]').click();
  await expect(an.locator('[data-test=now-playing]')).toHaveAttribute('data-v', A);
  await expect(card(an, A)).toContainText('Đang phát');
  await expect(card(an, A).locator('[data-test=song-link]')).toHaveAttribute('href', 'https://www.youtube.com/watch?v=' + A);
  // Enough "yes" again while it plays: it plays once more after this time, not cut short.
  await card(an, A).locator('[data-test=song-yes]').click(); // take my vote back…
  await expect(card(chi, A).locator('[data-test=song-vote-note]')).toContainText('để phát lại sau bài này');
  await card(an, A).locator('[data-test=song-yes]').click(); // …and give it again: 2 of 2
  await expect(card(chi, A).locator('[data-test=song-vote-note]')).toContainText('sẽ phát lại lần nữa (vị trí 1');
  await expect(an.locator('[data-test=now-playing]')).toHaveAttribute('data-v', A);
  await expect(an.locator('[data-test=now-playing]')).toContainText('1 bài chờ');
  if (process.env.SKIN_SHOTS) {
    await card(chi, A).scrollIntoViewIfNeeded();
    await chi.locator('.msg', { has: card(chi, A) }).hover();
    await chi.screenshot({ path: `${process.env.SKIN_SHOTS}/music-cards.png` });
  }
});
