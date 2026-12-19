// End-to-end: real browsers, real public relays. Needs internet access.
import { expect, test } from '@playwright/test';

const blockDirect = () => {
  // Simulate a network that blocks direct WebRTC (4G CGNAT): only TURN would work, and there is none.
  const Orig = window.RTCPeerConnection;
  window.RTCPeerConnection = function (cfg) { return new Orig({ ...cfg, iceTransportPolicy: 'relay' }); };
  window.RTCPeerConnection.prototype = Orig.prototype;
};

async function join(browser, name, hash, { blocked = false } = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.addInitScript((n) => localStorage.setItem('cn_name', n), name);
  if (blocked) await page.addInitScript(blockDirect);
  await page.goto('./' + hash);
  return page;
}

const roomHash = () => `#r=e2e${Date.now()}&k=k${Math.random().toString(36).slice(2)}`;

test('members on blocked and open networks see each other and all messages', async ({ browser }) => {
  const hash = roomHash();
  const an = await join(browser, 'An', hash);
  const binh = await join(browser, 'Binh', hash, { blocked: true });
  const chi = await join(browser, 'Chi', hash);

  for (const p of [an, binh, chi]) await expect(p.locator('#onlineText')).toContainText('3 người đang online', { timeout: 45_000 });

  // Binh can only be reached through the relays.
  await expect(binh.locator('#onlineText')).toContainText('qua máy chủ');

  await an.fill('#input', 'chào từ An');
  await an.press('#input', 'Enter');
  await binh.fill('#input', 'Bình đây (4G)');
  await binh.press('#input', 'Enter');

  for (const p of [an, binh, chi]) {
    await expect(p.locator('#messages')).toContainText('chào từ An', { timeout: 20_000 });
    await expect(p.locator('#messages')).toContainText('Bình đây (4G)', { timeout: 20_000 });
  }
  // Mine on the right, others on the left.
  await expect(an.locator('.msg.mine')).toContainText('chào từ An');
  await expect(an.locator('.msg:not(.mine)')).toContainText('Bình đây');

  // Sticker reaches the member who can only use the relays.
  await chi.click('#stickerBtn');
  await chi.locator('#pickerGrid button').first().click();
  await expect(binh.locator('#messages img.sticker')).toHaveCount(1, { timeout: 20_000 });
});

test('a late joiner on a blocked network gets the history', async ({ browser }) => {
  const hash = roomHash();
  const an = await join(browser, 'An', hash);
  await expect(an.locator('#onlineText')).toBeVisible();
  for (const t of ['một', 'hai', 'ba']) { await an.fill('#input', 'tin ' + t); await an.press('#input', 'Enter'); }

  const late = await join(browser, 'Dung', hash, { blocked: true });
  await expect(late.locator('#onlineText')).toContainText('qua máy chủ', { timeout: 45_000 });
  for (const t of ['một', 'hai', 'ba']) await expect(late.locator('#messages')).toContainText('tin ' + t, { timeout: 45_000 });
});
