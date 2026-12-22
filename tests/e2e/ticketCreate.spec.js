// التذكرة الجديدة: الخانات الإجبارية + الحالة مش «إنشاء» تلقائي
import { test, expect } from '@playwright/test';
import { login, go, watchErrors } from './helpers.js';

test('مايحفظش غير لما الخانات الإجبارية تكمل، والحالة اللي اتختارت هي اللي بتتسجل', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, 'admin');
  await go(page, 'تذاكر الصيانة');
  await page.getByRole('button', { name: /تذكرة جديدة/ }).click();
  const form = page.locator('form').filter({ has: page.locator('label:has-text("مركز الصيانة الأقرب")') });
  // الحالة فاضية في الأول
  const statusSel = form.locator('label:has-text("الحالة *") ~ select');
  await expect(statusSel).toHaveValue('');
  await form.locator('label:has-text("اسم العميل") ~ input').first().fill('عميل إجباري');
  await form.locator('label:has-text("رقم الموبايل") ~ input').first().fill('0109');
  await form.getByRole('button', { name: 'إنشاء التذكرة' }).click();
  const pop = page.locator('.swal2-popup');
  await expect(pop).toContainText('كمّل الخانات');
  for (const t of ['مجموعة المنتج', 'الموديل', 'الجهاز', 'حالة الضمان', 'مركز الصيانة الأقرب', 'الحالة', '11 رقم']) await expect(pop).toContainText(t);
  await page.locator('.swal2-confirm').click();
  await expect(form.locator('label:has-text("مجموعة المنتج") ~ input')).toHaveClass(/border-rose-500/);

  // نكمّل
  await form.locator('label:has-text("رقم الموبايل") ~ input').first().fill('01098765111');
  await form.locator('input[placeholder*="اكتب اسم المنتج"]').fill('غلاية');
  await page.waitForTimeout(600);
  const pick = async (sel, text) => {
    const v = await sel.evaluate((s, t) => [...s.options].find((o) => o.text.includes(t))?.value, text);
    await sel.selectOption(v);
  };
  await pick(form.locator('select:has(option:has-text("اختر الموديل"))').first(), 'غلاية 2');
  await form.locator('label:has-text("الجهاز") ~ input').first().fill('SN-777');
  await pick(form.locator('label:has-text("حالة الضمان") ~ select'), 'خارج الضمان');
  await pick(form.locator('label:has-text("مركز الصيانة الأقرب") ~ select'), 'مركز المعادي');
  await pick(statusSel, 'تم استلام الجهاز');
  await form.getByRole('button', { name: 'إنشاء التذكرة' }).click();
  await page.waitForTimeout(2500);
  await expect(page.locator('.swal2-popup:has-text("كمّل")')).toHaveCount(0);
  const row = page.locator('tr:visible', { hasText: 'عميل إجباري' }).first();
  await expect(row).toBeVisible({ timeout: 15000 });
  await expect(row.locator('select').first()).toHaveValue('received_maintenance');
  expect(errors, errors.join('\n')).toEqual([]);
});
