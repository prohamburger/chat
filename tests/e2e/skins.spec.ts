// Skins: the picker changes the whole look; special skins show messages in one column.
import { expect, test } from '@playwright/test';

test('every skin shows the room music in its own way', async ({ browser }) => {
  const hash = `#r=e2emusic${Date.now()}&k=k${Math.random().toString(36).slice(2)}`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  if (!process.env.SKIN_SHOTS) await ctx.route(/^https:\/\/(www\.youtube\.com|i\.ytimg\.com)\//, (r) => r.abort()); // see chat.spec
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('cn_name', 'An'));
  await page.goto('./' + hash);
  await expect(page.locator('[data-test=status]')).toBeVisible({ timeout: 15_000 });
  const V = 'dQw4w9WgXcQ';
  // In each skin: nothing yet → a way in that opens the room info, where a song is added.
  const shot = async (name: string) => {
    if (process.env.SKIN_SHOTS) { await page.waitForTimeout(1200); await page.screenshot({ path: `${process.env.SKIN_SHOTS}/music-${name}.png` }); }
  };
  const skin = async (id: string) => {
    await page.evaluate((s) => localStorage.setItem('cn_skin', s), id);
    await page.reload();
  };

  await skin('code');
  await page.click('[data-test=music-mini-add]');
  await page.click('.vs-second [data-test=music-open]');
  await page.fill('[data-test=music-q]', 'https://youtu.be/' + V);
  await page.locator('[data-test=music-add]').click();
  await expect(page.locator('.vs-status [data-test=music-mini]')).toHaveAttribute('data-v', V);
  await expect(page.locator('.vs-file [data-test=music-notes]')).toBeVisible();
  await expect(page.locator('[data-test=music-player]')).toHaveAttribute('data-shown', '1');
  await shot('code');
  await page.click('.vs-status [data-test=mm-toggle]');
  await expect(page.locator('.vs-file [data-test=music-notes]')).toHaveCount(0); // paused
  await page.click('.vs-status [data-test=mm-toggle]');

  await skin('sheet'); // after a reload the browser wants a click before sound: "Nghe cùng"
  await expect(page.locator('.xl-fbar [data-test=music-mini]')).toHaveAttribute('data-v', V, { timeout: 15_000 });
  await expect(page.locator('.xl-sheet [data-test=music-notes]')).toBeVisible();
  await page.click('.xl-fbar [data-test=mm-listen]');
  await page.click('.xl-fbar .mm-title'); // opens the room info with the video
  await expect(page.locator('[data-test=music-player]')).toHaveAttribute('data-shown', '1');
  await shot('sheet');

  await skin('jira');
  await expect(page.locator('.pj-music [data-test=music-mini]')).toHaveAttribute('data-v', V, { timeout: 15_000 });
  await expect(page.locator('.pj-issue [data-test=music-notes]')).toBeVisible();
  await page.click('.pj-music [data-test=mm-listen]');
  await page.click('.pj-music .mm-title');
  await expect(page.locator('[data-test=music-player]')).toHaveAttribute('data-shown', '1');
  await shot('jira');
  await page.click('.pj-music [data-test=mm-skip]'); // queue empty: the music stops
  await expect(page.locator('.pj-music [data-test=music-mini-add]')).toBeVisible();
});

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

  // Project tracker: rooms are issues, messages are comments, the comment box is the input.
  await an.click('[data-test=skin]');
  await an.click('[data-skin-id=jira]');
  await expect(an.locator('.pj')).toBeVisible();
  const slide = an.locator('.pj-comment', { hasText: 'em chuẩn bị slide' });
  await expect(slide).toBeVisible();
  await an.fill('.pj [data-test=input]', 'gửi từ ô bình luận');
  await an.press('.pj [data-test=input]', 'Enter');
  await expect(an.locator('.pj-comment', { hasText: 'gửi từ ô bình luận' })).toBeInViewport();
  await expect(binh.locator('.msg', { hasText: 'gửi từ ô bình luận' })).toBeVisible();
  await slide.locator('[data-test=pj-reply]').click();
  await expect(an.locator('.pj .compose-bar')).toContainText('Trả lời Binh');
  await an.press('.pj [data-test=input]', 'Escape');
  await an.locator('.pj-quick button').first().click();
  await expect(an.locator('.pj [data-test=input]')).toHaveValue('Ok, mình nắm rồi 👍');
  await an.fill('.pj [data-test=input]', '');
  await binh.locator('[data-test=input]').pressSequentially('đang gõ');
  await expect(an.locator('.pj-typing')).toContainText('Binh is typing');
  await binh.fill('[data-test=input]', '');
  await binh.locator('[data-test=input]').blur();
  if (process.env.SKIN_SHOTS) await an.screenshot({ path: `${process.env.SKIN_SHOTS}/jira.png` });
  await an.click('[data-menu=Filters]');
  if (process.env.SKIN_SHOTS) await an.screenshot({ path: `${process.env.SKIN_SHOTS}/jira-menu.png` });
  await an.click('[data-test=pj-settings]');
  await expect(an.locator('.pj-info')).toBeVisible();
  if (process.env.SKIN_SHOTS) await an.screenshot({ path: `${process.env.SKIN_SHOTS}/jira-settings.png` });
  await an.click('[data-menu=Filters]');
  await an.click('[data-item=Unread]');
  await expect(an.locator('.pj-issue')).toHaveCount(0);
  await an.reload();
  await expect(an.locator('html')).toHaveAttribute('data-skin', 'jira'); // remembered

  // Spreadsheet: its own layout. Formula bar = input, one message per row, ribbon acts on the selected row.
  await an.click('[data-menu=Apps]');
  await an.click('[data-skin-id=sheet]');
  await expect(an.locator('.xl')).toBeVisible();
  await an.fill('.xl [data-test=input]', 'gửi từ thanh công thức');
  await an.press('.xl [data-test=input]', 'Enter');
  const row = an.locator('.xl-msg', { hasText: 'gửi từ thanh công thức' });
  await expect(row).toBeVisible();
  await expect(binh.locator('.msg', { hasText: 'gửi từ thanh công thức' })).toBeVisible();
  // Many rows: the newest message stays in view (the empty rows below it do not push it out).
  for (let i = 1; i <= 25; i++) {
    await an.fill('.xl [data-test=input]', 'dòng ' + i);
    await an.press('.xl [data-test=input]', 'Enter');
  }
  await expect(an.locator('.xl-msg', { hasText: 'dòng 25' })).toBeInViewport();
  const binhRow = an.locator('.xl-msg', { hasText: 'em chuẩn bị slide' });
  await binhRow.locator('td.content').click();
  await expect(an.locator('[data-test=namebox]')).toHaveText(/^D\d+$/);
  await an.click('.xl-reacts button >> nth=0');
  await expect(binhRow).toContainText('1');
  await binh.locator('[data-test=input]').pressSequentially('đang gõ');
  await expect(an.locator('.xl-status [data-test=typing-line]')).toContainText('Binh đang soạn tin');
  if (process.env.SKIN_SHOTS) await an.screenshot({ path: `${process.env.SKIN_SHOTS}/sheet.png` });
  await an.click('[data-test=xl-file]');
  await expect(an.locator('[data-test=backstage]')).toBeVisible();
  if (process.env.SKIN_SHOTS) await an.screenshot({ path: `${process.env.SKIN_SHOTS}/sheet-file.png` });
  await an.click('[data-test=bs-basic]');
  await expect(an.locator('html')).toHaveAttribute('data-skin', 'basic');
  await expect(an.locator('.xl')).toHaveCount(0);

  // Code editor: rooms as files, one message per line, terminal = input, menus run chat commands.
  await an.click('[data-test=skin]');
  await an.click('[data-skin-id=code]');
  await expect(an.locator('.vs')).toBeVisible();
  await an.fill('.vs [data-test=input]', 'gửi từ terminal');
  await an.press('.vs [data-test=input]', 'Enter');
  await expect(an.locator('.vs-msg', { hasText: 'gửi từ terminal' })).toBeInViewport();
  await expect(binh.locator('.msg', { hasText: 'gửi từ terminal' })).toBeVisible();
  const line = an.locator('.vs-msg', { hasText: 'em chuẩn bị slide' });
  await line.click();
  await line.locator('[data-test=vs-reply]').click();
  await expect(an.locator('.vs .compose-bar')).toContainText('Trả lời Binh');
  await an.press('.vs [data-test=input]', 'Escape');
  await expect(an.locator('.vs form.composer [data-test=emoji]')).toBeHidden(); // a terminal line has no buttons
  await an.click('[data-test=vs-emoji]');
  await expect(an.locator('.vs .picker')).toBeVisible();
  if (process.env.SKIN_SHOTS) await an.screenshot({ path: `${process.env.SKIN_SHOTS}/code-emoji.png` });
  await an.click('[data-test=vs-emoji]');
  await binh.locator('[data-test=input]').pressSequentially('gõ tiếp');
  await expect(an.locator('.vs [data-test=typing-line]').first()).toContainText('Binh is typing');
  if (process.env.SKIN_SHOTS) await an.screenshot({ path: `${process.env.SKIN_SHOTS}/code.png` });
  await an.click('[data-menu="File"]');
  if (process.env.SKIN_SHOTS) await an.screenshot({ path: `${process.env.SKIN_SHOTS}/code-menu.png` });
  await an.click('[data-item="Switch to Basic Theme"]');
  await expect(an.locator('html')).toHaveAttribute('data-skin', 'basic');
});
