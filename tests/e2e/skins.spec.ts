// Skins: the picker changes the whole look; special skins show messages in one column.
import { expect, test } from '@playwright/test';

test('choosing a skin; special skins put every message on the left', async ({ browser }) => {
  const hash = `#r=e2eskin${Date.now()}&k=k${Math.random().toString(36).slice(2)}`;
  const mk = async (name: string) => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 760 } })).newPage();
    await page.addInitScript((n) => localStorage.setItem('cn_name', n), name);
    await page.goto('./' + hash);
    return page;
  };
  const an = await mk('An');
  const binh = await mk('Binh');
  await expect(an.locator('[data-test=status]')).toContainText('2 người đang online', { timeout: 15_000 });
  for (const [p, t] of [[an, 'chào Bình, họp lúc 3 giờ nhé'], [binh, 'ok anh, em chuẩn bị slide'], [an, 'cảm ơn em']] as const) {
    await p.fill('[data-test=input]', t);
    await p.press('[data-test=input]', 'Enter');
  }
  await expect(an.locator('.msg', { hasText: 'em chuẩn bị slide' })).toBeVisible();

  const left = async () => {
    const mine = await an.locator('.msg.mine .bubble').first().boundingBox();
    const theirs = await an.locator('.msg:not(.mine) .bubble').first().boundingBox();
    return Math.abs(mine!.x - theirs!.x) < 2;
  };
  expect(await left()).toBe(false); // basic: left/right chat

  for (const id of ['code', 'sheet', 'jira']) {
    await an.click('[data-test=skin]');
    await an.click(`[data-skin-id=${id}]`);
    await expect(an.locator('html')).toHaveAttribute('data-skin', id);
    await an.mouse.move(0, 0);
    expect(await left()).toBe(true);
    if (process.env.SKIN_SHOTS) await an.screenshot({ path: `${process.env.SKIN_SHOTS}/${id}.png` });
  }
  await an.reload();
  await expect(an.locator('html')).toHaveAttribute('data-skin', 'jira'); // remembered
  await an.click('[data-test=skin]');
  await an.click('[data-skin-id=basic]');
  await expect(an.locator('html')).toHaveAttribute('data-skin', 'basic');
});
