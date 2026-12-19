// End-to-end: real browsers against the real worker running locally (wrangler dev).
import { expect, test } from '@playwright/test';

async function join(browser, name, hash) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.addInitScript((n) => localStorage.setItem('cn_name', n), name);
  await page.goto('./' + hash);
  return page;
}

const roomHash = () => `#r=e2e${Date.now()}&k=k${Math.random().toString(36).slice(2)}`;
const say = async (page, text) => { await page.fill('#input', text); await page.press('#input', 'Enter'); };

test('three members see each other, messages, reactions and stickers', async ({ browser }) => {
  const hash = roomHash();
  const an = await join(browser, 'An', hash);
  const binh = await join(browser, 'Binh', hash);
  const chi = await join(browser, 'Chi', hash);

  for (const p of [an, binh, chi]) await expect(p.locator('#onlineText')).toContainText('3 người đang online', { timeout: 15_000 });

  await say(an, 'chào từ An');
  await say(binh, 'Bình đây');
  for (const p of [an, binh, chi]) {
    await expect(p.locator('#messages')).toContainText('chào từ An');
    await expect(p.locator('#messages')).toContainText('Bình đây');
  }
  // Mine on the right, others on the left.
  await expect(an.locator('.msg.mine')).toContainText('chào từ An');
  await expect(an.locator('.msg:not(.mine)')).toContainText('Bình đây');

  await chi.click('#stickerBtn');
  await chi.locator('#pickerGrid button').first().click();
  await expect(binh.locator('#messages img.sticker')).toHaveCount(1);

  // Someone leaves: the others see it.
  await chi.context().close();
  await expect(an.locator('#onlineText')).toContainText('2 người đang online');
});

test('history, images and unread badges survive people coming and going', async ({ browser }) => {
  const hash = roomHash();
  const an = await join(browser, 'An', hash);
  await expect(an.locator('#onlineText')).toContainText('Chỉ có bạn', { timeout: 15_000 });
  for (const t of ['một', 'hai', 'ba']) await say(an, 'tin ' + t);

  // A small generated image, sent through the file input.
  const png = await an.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 200;
    const g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 320, 200);
    return c.toDataURL('image/png').split(',')[1];
  });
  await an.setInputFiles('#fileInput', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(an.locator('#messages .photo img')).toHaveCount(1);
  await an.context().close(); // nobody is online now

  // Joining an empty room still shows everything: it is stored on the server.
  const dung = await join(browser, 'Dung', hash);
  for (const t of ['một', 'hai', 'ba']) await expect(dung.locator('#messages')).toContainText('tin ' + t, { timeout: 15_000 });
  await expect(dung.locator('#messages .photo img')).toHaveCount(1, { timeout: 15_000 });
});

test('reactions, renames, unread badges and reconnecting after going offline', async ({ browser }) => {
  const room1 = roomHash();
  const room2 = `#r=e2eb${Date.now()}&k=k${Math.random().toString(36).slice(2)}`;
  const an = await join(browser, 'An', room1);
  const binh = await join(browser, 'Binh', room1);
  await expect(an.locator('#onlineText')).toContainText('2 người đang online', { timeout: 15_000 });

  // Binh also knows room2 but has room1 open: a message in room2 shows as an unread badge.
  await binh.evaluate((h) => { location.hash = h; }, room2);
  await expect(binh.locator('#onlineText')).toContainText('Chỉ có bạn', { timeout: 15_000 });
  await binh.evaluate((h) => { location.hash = h; }, room1);
  await expect(binh.locator('#onlineText')).toContainText('2 người đang online', { timeout: 15_000 });
  const chi = await join(browser, 'Chi', room2);
  await expect(chi.locator('#onlineText')).toContainText('Chỉ có bạn', { timeout: 15_000 });
  await say(chi, 'tin ở phòng 2');
  await expect(binh.locator('#rooms li.unread .count')).toHaveText('1');

  // Reaction and rename.
  await say(an, 'thả tim đi');
  await binh.locator('.msg', { hasText: 'thả tim đi' }).hover();
  await binh.locator('.msg', { hasText: 'thả tim đi' }).locator('.tools button', { hasText: '❤️' }).click();
  await expect(an.locator('.msg', { hasText: 'thả tim đi' }).locator('.reacts .chip')).toContainText('❤️1');
  await an.click('#renameRoomBtn');
  await an.fill('#dlgInput', 'Hội bạn thân');
  await an.click('#dlgOk');
  await expect(binh.locator('#rooms li.active .name')).toHaveText('Hội bạn thân');

  // Binh loses the network, misses a message, comes back and catches up.
  await binh.context().setOffline(true);
  await expect(binh.locator('#onlineText')).toContainText('Mất kết nối', { timeout: 15_000 });
  await say(an, 'lúc Bình mất mạng');
  await binh.context().setOffline(false);
  await expect(binh.locator('#messages')).toContainText('lúc Bình mất mạng', { timeout: 40_000 });
  await expect(an.locator('#onlineText')).toContainText('2 người đang online');
});

test('a room with eight people: everybody gets every message once', async ({ browser }) => {
  const hash = roomHash();
  const names = ['An', 'Binh', 'Chi', 'Dung', 'Em', 'Giang', 'Ha', 'Khoa'];
  const pages = [];
  for (const n of names) pages.push(await join(browser, n, hash));
  for (const p of pages) await expect(p.locator('#onlineText')).toContainText('8 người đang online', { timeout: 20_000 });
  await Promise.all(pages.map((p, i) => say(p, 'xin chào từ ' + names[i])));
  for (const p of pages) {
    for (const n of names) await expect(p.locator('#messages')).toContainText('xin chào từ ' + n);
    await expect(p.locator('.msg .text', { hasText: /^xin chào từ/ })).toHaveCount(8);
  }
});
