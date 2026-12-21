import { expect } from '@playwright/test';

export const USERS = {
  admin: 'admin@test.local',
  cashier: 'cashier@test.local',
  tech: 'tech@test.local', // بدون فرع + مالوش مخزن
  center: 'center@test.local', // مركز صيانة بدون فرع
  nbmain: 'nbmain@test.local', // بدون فرع + يشوف المخزن الرئيسي
  wh: 'wh@test.local',
  badr: 'badr@test.local', // مسؤول مخزن بدر (مخزن طلبات القطع)
};

/** بيجمع أخطاء الصفحة (JS errors + console.error) عشان كل اختبار يتأكد إنها فاضية */
export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Failed to load resource|ERR_|googleapis|gstatic/.test(t)) return; // خطوط/خدمات خارجية مش متاحة في الاختبار
    errors.push(t);
  });
  return errors;
}

export async function login(page, who) {
  await page.route(/googleapis\.com|gstatic\.com/, (r) => r.abort());
  await page.goto('/');
  await page.locator('form input').first().fill(USERS[who] || who);
  await page.locator('input[type=password]').fill('Test#1234');
  await page.keyboard.press('Enter');
  await expect(page.locator('nav[aria-label="القائمة الرئيسية"]')).toBeVisible();
}

export async function go(page, label) {
  await page.locator('nav button:not([aria-expanded])').filter({ hasText: label }).first().click();
  await page.waitForTimeout(1200);
}

/** تأكيد نافذة SweetAlert لو ظهرت */
export async function confirmDialog(page) {
  const btn = page.locator('.swal2-confirm:visible');
  if (await btn.count()) await btn.first().click();
}
