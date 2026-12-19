// Phase 2 end-to-end: accounts (test sign-in, local only), keys on several
// devices, friends, rooms added to friends, direct chats, owners and removing someone.
import { expect, test, type Browser, type Page } from '@playwright/test';

test.skip(!!process.env.BASE_URL, 'needs the local test sign-in (DEV_LOGIN)');

const run = Date.now().toString(36);
const email = (who: string) => `${who}-${run}@test.local`;

async function device(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('cn_name', 'Khách'));
  await page.goto('./');
  await expect(page.locator('[data-test=status]')).toBeVisible({ timeout: 15_000 });
  return page;
}

async function signIn(page: Page, who: string, name: string) {
  await page.click('[data-test=login]');
  await page.fill('[data-test=dev-email]', email(who));
  await page.fill('[data-test=dev-name]', name);
  await page.click('[data-test=dev-login]');
}

/** First device of an account: note the recovery code shown once. */
async function signUp(browser: Browser, who: string, name: string) {
  const page = await device(browser);
  await signIn(page, who, name);
  const code = (await page.locator('[data-test=recovery-code]').textContent({ timeout: 15_000 }))!.trim();
  await page.check('[data-test=recovery-saved]');
  await page.click('[data-test=recovery-done]');
  await expect(page.locator('.me-name')).toHaveText(name);
  return { page, code };
}

/** What the app does every 20 s and on focus: invites, rooms, friends, new devices. */
async function refresh(...pages: Page[]) {
  for (const p of pages) await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await pages[0].waitForTimeout(1200);
}

const roomItem = (p: Page, name: string) => p.locator('.room', { has: p.locator('.room-name', { hasText: new RegExp('^' + name + '$') }) });
const msg = (p: Page, text: string) => p.locator('.msg', { hasText: text });
async function say(page: Page, text: string) {
  await page.fill('[data-test=input]', text);
  await page.press('[data-test=input]', 'Enter');
}
async function createRoom(page: Page, name: string) {
  await page.click('[data-test=new-room]');
  await page.fill('.dlg input', name);
  await page.click('.dlg button[type=submit]');
  await expect(page.locator('[data-test=room-name]')).toHaveText(name);
}
async function befriend(a: Page, b: Page, bWho: string) {
  await a.click('[data-test=nav-friends]');
  await a.fill('[data-test=friend-email]', email(bWho));
  await a.click('[data-test=friend-add]');
  await refresh(b);
  await b.click('[data-test=nav-friends]');
  await b.click('[data-test=incoming] [data-test=accept]');
  await expect(b.locator(`[data-friend="${email('an')}"]`)).toBeVisible();
  await refresh(a);
}

test('accounts: friends, adding to rooms, direct chats, a second device and the recovery code', async ({ browser }) => {
  const { page: an, code } = await signUp(browser, 'an', 'An Nguyễn');
  const { page: binh } = await signUp(browser, 'binh', 'Bình Trần');

  // A room made while signed in belongs to its maker.
  await an.click('[data-test=nav-chats]');
  await createRoom(an, 'Nhóm học');
  await say(an, 'chào cả nhóm');
  await expect(an.locator('.owner-tag')).toBeVisible();

  // Friends, then add Bình to the room without any link.
  await befriend(an, binh, 'binh');
  await an.click('[data-test=nav-chats]');
  await roomItem(an, 'Nhóm học').click();
  await an.click('[data-test=add-friends]');
  await an.click(`[data-pick="${email('binh')}"]`);
  await an.click('[data-test=pick-done]');
  await refresh(binh);
  await binh.click('[data-test=nav-chats]');
  await roomItem(binh, 'Nhóm học').click();
  await expect(msg(binh, 'chào cả nhóm')).toBeVisible({ timeout: 15_000 });
  await say(binh, 'Bình vào rồi');
  await expect(msg(an, 'Bình vào rồi')).toBeVisible();
  // People with accounts show by their account (same uid on every device).
  await expect(an.locator('[data-test=members] [data-member="Bình Trần"]')).toBeVisible();

  // A direct chat: Bình starts it from the friends list.
  await binh.click('[data-test=nav-friends]');
  await binh.click(`[data-friend="${email('an')}"]`);
  await expect(binh.locator('[data-test=room-name]')).toHaveText('An Nguyễn');
  await say(binh, 'nhắn riêng nè');
  await refresh(an);
  await roomItem(an, 'Bình Trần').click();
  await expect(msg(an, 'nhắn riêng nè')).toBeVisible({ timeout: 15_000 });
  await expect(an.locator('.invite-row', { hasText: 'Copy link mời' })).toHaveCount(0); // a direct chat stays two people

  // A second device for An: approved by the first one, then it has An's rooms.
  const an2 = await device(browser);
  await signIn(an2, 'an', 'An Nguyễn');
  await an2.click('[data-test=link-start]');
  const linkCode = (await an2.locator('[data-test=link-code]').textContent())!.replace(/\s/g, '');
  await refresh(an);
  await expect(an.locator('.dlg p', { hasText: linkCode.slice(0, 3) + ' ' + linkCode.slice(3) })).toBeVisible();
  await an.click('.dlg button[type=submit]');
  await expect(roomItem(an2, 'Nhóm học')).toBeVisible({ timeout: 15_000 });
  await roomItem(an2, 'Nhóm học').click();
  await expect(msg(an2, 'Bình vào rồi')).toBeVisible({ timeout: 15_000 });
  await expect(an2.locator('.msg.mine', { hasText: 'chào cả nhóm' })).toBeVisible(); // same person as device 1

  // A third device, with only the recovery code.
  const an3 = await device(browser);
  await signIn(an3, 'an', 'An Nguyễn');
  await an3.fill('[data-test=recovery-input]', 'WRONG-CODE0-00000-00000');
  await an3.click('[data-test=recovery-go]');
  await expect(an3.locator('.error')).toBeVisible();
  await an3.fill('[data-test=recovery-input]', code.toLowerCase());
  await an3.click('[data-test=recovery-go]');
  await expect(roomItem(an3, 'Nhóm học')).toBeVisible({ timeout: 15_000 });
  await expect(roomItem(an3, 'Bình Trần')).toBeVisible();
  for (const p of [an2, an3]) await p.context().close();

  // The owner removes Bình: the room moves to a new key, Bình loses it.
  await roomItem(an, 'Nhóm học').click();
  await an.locator('[data-member="Bình Trần"] [data-test=kick]').click();
  await an.click('.dlg button[type=submit]');
  await expect(an.locator('.toast')).toContainText('Đã mời Bình Trần ra khỏi phòng', { timeout: 15_000 });
  await say(an, 'tin sau khi đổi khoá');
  await refresh(binh);
  await expect(roomItem(binh, 'Nhóm học')).toHaveCount(0, { timeout: 15_000 });
  await expect(roomItem(an, 'Nhóm học')).toHaveCount(1);
});

test('invite link needs the owner; the owner removes an offline guest; pasted images wait for Send', async ({ browser }) => {
  const { page: owner } = await signUp(browser, 'dung', 'Dũng');
  await owner.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await createRoom(owner, 'Nhóm duyệt');
  await say(owner, 'chào khách');
  await owner.locator('.invite-row', { hasText: 'Copy link mời' }).click();
  await expect(owner.locator('.toast')).toContainText('Đã chép link mời', { timeout: 10_000 });
  const link = await owner.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/#j=[a-z0-9]{16}/);
  expect(link).not.toContain('k=');

  // A guest asks to join; nothing is readable before the owner approves.
  const guest = await device(browser);
  await guest.goto(link);
  await guest.fill('.dlg input', 'Em khách');
  await guest.click('.dlg button[type=submit]');
  await expect(guest.locator('.toast')).toContainText('chờ chủ phòng duyệt');
  await expect(owner.locator('[data-test=join-requests]')).toContainText('Em khách', { timeout: 20_000 });
  await owner.click('[data-test=join-requests] [data-test=approve]');
  await expect(roomItem(guest, 'Nhóm duyệt')).toBeVisible({ timeout: 20_000 });
  await roomItem(guest, 'Nhóm duyệt').click();
  await expect(msg(guest, 'chào khách')).toBeVisible({ timeout: 15_000 });
  await say(guest, 'khách đây');
  await expect(msg(owner, 'khách đây')).toBeVisible();

  // The guest goes offline; the owner can still remove them.
  const guestCtx = guest.context();
  await guest.close();
  const kick = owner.locator('[data-member="Em khách"] [data-test=kick]');
  await expect(owner.locator('[data-member="Em khách"]')).toContainText('offline', { timeout: 15_000 });
  await kick.click();
  await owner.click('.dlg button[type=submit]');
  await expect(owner.locator('.toast')).toContainText('Đã mời Em khách ra khỏi phòng', { timeout: 15_000 });
  const back = await guestCtx.newPage();
  await back.goto('./');
  await expect(roomItem(back, 'Nhóm duyệt')).toHaveCount(0, { timeout: 20_000 });

  // A pasted image waits above the input until Send.
  const imgs = await owner.locator('.msg.mine img').count();
  await owner.locator('[data-test=input]').evaluate(async (el) => {
    const c = Object.assign(document.createElement('canvas'), { width: 40, height: 30 });
    c.getContext('2d')!.fillRect(0, 0, 40, 30);
    const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), 'image/png'));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'a.png', { type: 'image/png' }));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(owner.locator('[data-test=pending] img')).toHaveCount(1);
  await owner.waitForTimeout(800);
  await expect(owner.locator('.msg.mine img')).toHaveCount(imgs);
  await owner.click('[data-test=send]');
  await expect(owner.locator('[data-test=pending]')).toHaveCount(0);
  await expect(owner.locator('.msg.mine img')).toHaveCount(imgs + 1, { timeout: 15_000 });
});

test('profile photo and name', async ({ browser }) => {
  const { page } = await signUp(browser, 'chi', 'Chi');
  await page.click('[data-test=me]');
  await page.fill('[data-test=profile-name]', 'Chi Lê');
  await page.click('[data-test=profile-save]');
  await expect(page.locator('.me-name')).toHaveText('Chi Lê');
  // A tiny red PNG as the photo.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('[data-test=avatar-file]', { name: 'me.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('.topbar .me .avatar img')).toBeVisible({ timeout: 10_000 });
  await page.click('[data-test=logout]');
  await expect(page.locator('[data-test=login]')).toBeVisible({ timeout: 15_000 });
});
