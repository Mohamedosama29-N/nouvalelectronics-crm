// إجراءات التذكرة من جوه: تغيير الحالة، تعليق ومسحه و«تراجع»، دفعة، تعديل التذكرة
import { test, expect } from '@playwright/test';
import { login, go, watchErrors, confirmDialog } from './helpers.js';

test('إجراءات التذكرة: حالة + تعليق/تراجع + دفعة + تعديل', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, 'admin');
  await go(page, 'تذاكر الصيانة');
  const row = page.locator('tr', { hasText: 'TKT-1001' }).first();
  // الحالة من الجدول
  await row.locator('select').first().selectOption('received_maintenance');
  await confirmDialog(page);
  await page.waitForTimeout(1500);
  await row.locator('td', { hasText: 'TKT-1001' }).click();

  // تعليق → مسح → تراجع
  await page.getByRole('tab', { name: /المتابعة والتعليقات/ }).click();
  await page.locator('input[placeholder*="أضف تعليق"]').fill('تعليق اختبار');
  await page.getByRole('button', { name: 'إضافة', exact: true }).click();
  await expect(page.getByText('تعليق اختبار')).toBeVisible();
  await page.getByRole('button', { name: 'حذف', exact: true }).last().click();
  await expect(page.getByRole('button', { name: 'تراجع' })).toBeVisible();
  await page.getByRole('button', { name: 'تراجع' }).click();
  await expect(page.getByText('تعليق اختبار')).toBeVisible();

  // قطعة يدوية + دفعة (السيرفر بيتأكد إن المدفوع = سجل الدفعات)
  await page.getByRole('tab', { name: /الحساب والقطع/ }).click();
  await page.getByRole('button', { name: /^قطع الغيار/ }).click();
  await page.locator('summary').filter({ hasText: 'يدوي' }).first().click();
  await page.locator('#partName').fill('قطعة يدوية');
  await page.locator('#partPrice').fill('200');
  await page.getByRole('button', { name: /إضافة يدوية/ }).click();
  await confirmDialog(page);
  await page.waitForTimeout(1200);
  await page.locator('#paymentAmount').fill('150');
  await page.locator('#paymentAmount').locator('xpath=following-sibling::button').click();
  await page.waitForTimeout(1500);
  await expect(page.locator('.swal2-popup')).not.toContainText('مش مطابق');
  await expect(page.locator('.swal2-popup')).not.toContainText('فشل');
  await confirmDialog(page);
  await page.getByRole('button', { name: 'إغلاق', exact: true }).last().click();

  // تعديل التذكرة
  await page.getByRole('button', { name: /تعديل التذكرة/ }).click();
  await expect(page.locator('text=تعديل').first()).toBeVisible();
  await page.keyboard.press('Escape');

  // 🔧 الدفعة اللي اتقبضت على التذكرة لازم تظهر في مبيعات الداشبورد (كانت بتقرا فواتير نقطة البيع بس)
  await page.goto('/#/dashboard');
  const todayCard = page.locator('div', { hasText: 'مبيعات اليوم' }).filter({ hasText: 'ج صيانة' }).last();
  // (اختبار مركز الصيانة ممكن يكون دفع على تذكرة تانية في نفس اليوم، فالمجموع ≥ 150)
  await expect(todayCard).toContainText(/(1[5-9]\d|[2-9]\d\d|\d,\d{3}) ج صيانة/, { timeout: 20000 });
  expect(errors, errors.join('\n')).toEqual([]);
});
