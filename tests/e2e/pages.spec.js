// كل الصفحات بتفتح لكل دور من غير أخطاء
import { test, expect } from '@playwright/test';
import { login, watchErrors } from './helpers.js';

for (const who of ['admin', 'cashier', 'tech', 'wh', 'badr']) {
  test(`كل صفحات «${who}» بتفتح من غير أخطاء`, async ({ page }) => {
    const errors = watchErrors(page);
    await login(page, who);
    const items = page.locator('nav button:not([aria-expanded])');
    const labels = await items.allInnerTexts();
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      await items.filter({ hasText: label.trim() }).first().click();
      await page.waitForTimeout(900);
      await expect(page.locator('#root')).not.toContainText('مشكلة غير متوقعة');
    }
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

test('الموبايل: مفيش حاجة خارجة عن عرض الشاشة', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await login(page, 'admin');
  for (const view of ['dashboard', 'transactions', 'tickets', 'inventory', 'transfers', 'users']) {
    await page.goto(`/#/${view}`);
    await page.waitForTimeout(1500);
    const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(sw, view).toBeLessThanOrEqual(iw + 2);
  }
  await ctx.close();
});
