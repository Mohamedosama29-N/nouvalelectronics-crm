// القطع المطلوبة بتظهر في التذكرة من أول ما تتطلب (قبل موافقة المخزن) — عشان الكول سنتر يتابع
import { test, expect } from '@playwright/test';
import { login, go, watchErrors } from './helpers.js';

test('الملخص بيعرض القطعة المطلوبة وحالتها + الخطوة الجاية', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, 'admin');
  await go(page, 'تذاكر الصيانة');
  await page.locator('tr:visible', { hasText: 'TKT-1001' }).first().locator('td', { hasText: 'TKT-1001' }).click();
  const summary = page.getByTestId('ticket-summary');
  await expect(summary).toBeVisible();
  // طلب r1: موتور غسالة من بدر — بيظهر في الملخص سواء لسه مستني («مستنية موافقة المخزن»)
  // أو المخزن وافق في اختبار تاني («اتركّبت»)
  await expect(summary).toContainText('موتور غسالة');
  await expect(summary).toContainText(/مستنية موافقة المخزن|اتركّبت/);
  // الخطوة الجاية بتظهر كزرار (الحالة نفسها ممكن تكون اتغيرت في اختبار تاني على نفس التذكرة)
  await expect(summary).toContainText('الحالة دلوقتي');
  // نفس القطعة في تبويب القطع والحساب
  await page.getByRole('tab', { name: /القطع والحساب/ }).click();
  // تبويب القطع بيعرض سجل الطلبات كله (حتى اللي اتوافق عليها) بالمخزن اللي خارجة منه
  await expect(page.getByTestId('requested-parts').first()).toContainText('موتور غسالة');
  await expect(page.getByTestId('requested-parts').first()).toContainText('بدر');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('اللينك المباشر للتذكرة بيفتح على الملخص وفيه القطعة المطلوبة', async ({ page }) => {
  await login(page, 'admin');
  // ملخص التذكرة بيتفتح باللينك المباشر
  await page.goto('/#/tickets/t1');
  await expect(page.getByTestId('ticket-summary')).toContainText('موتور غسالة', { timeout: 15000 });
});
