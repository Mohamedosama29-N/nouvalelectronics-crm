// «بدون فرع»: كانت التذاكر والفواتير بتختفي خالص من الموظف ده
import { test, expect } from '@playwright/test';
import { login, go, watchErrors, confirmDialog } from './helpers.js';

test('مركز صيانة بدون فرع بيشوف تذاكر مركزه', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, 'center');
  await go(page, 'تذاكر الصيانة');
  await expect(page.locator('td:visible', { hasText: 'TKT-1002' }).first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('td:visible', { hasText: 'TKT-1001' })).toHaveCount(0); // مش تذكرته
  expect(errors, errors.join('\n')).toEqual([]);
});

test('بدون فرع + «يشوف المخزن الرئيسي»: بيشوف بيانات الرئيسي بس مايسحبش منه', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, 'nbmain');
  await expect(page.locator('header')).toContainText('بدون فرع · يشوف الرئيسي');
  await go(page, 'أرشيف الفواتير');
  await expect(page.getByText('INV-MAIN-1').first()).toBeVisible({ timeout: 15000 });
  await go(page, 'تذاكر الصيانة');
  await expect(page.locator('td:visible', { hasText: 'TKT-1001' }).first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('td:visible', { hasText: 'TKT-1002' })).toHaveCount(0); // تذكرة فرع المعادي
  await go(page, 'إدارة المخزون');
  await expect(page.getByText('غطاء غلاية').first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('كارت تكييف')).toHaveCount(0); // مخزون فرع المعادي
  // عرض بس: السيرفر بيرفض أي سحب من المخزن الرئيسي (لازم طلب تحويل)
  const res = await page.evaluate(async () => {
    const F = await import('/src/firebase/turso/firestore.js');
    try { await F.updateDoc(F.doc({}, 'inventory', 'i1'), { quantity: 9 }); return 'allowed'; } catch (e) { return `${e.code} ${e.message}`; }
  });
  expect(res).toContain('طلب تحويل');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('مركز صيانة بدون فرع: إجراءات التذكرة (حالة + تعليق + قطعة + دفعة)', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, 'center');
  await go(page, 'تذاكر الصيانة');
  const row = page.locator('tr:visible', { hasText: 'TKT-1002' }).first();
  await expect(row).toBeVisible({ timeout: 15000 });
  await row.locator('select').first().selectOption('received_maintenance');
  await confirmDialog(page);
  await page.waitForTimeout(1500);
  await expect(page.locator('.swal2-popup')).toHaveCount(0);
  await row.locator('td', { hasText: 'TKT-1002' }).click();
  await page.getByRole('tab', { name: /المتابعة والتعليقات/ }).click();
  await page.locator('input[placeholder*="أضف تعليق"]').fill('تعليق المركز');
  await page.getByRole('button', { name: 'إضافة', exact: true }).click();
  await expect(page.getByText('تعليق المركز')).toBeVisible();
  await page.getByRole('tab', { name: /القطع والحساب/ }).click();
  await page.getByRole('button', { name: /^قطع الغيار/ }).click();
  await page.locator('summary').filter({ hasText: 'يدوي' }).first().click();
  await page.locator('#partName').fill('قطعة المركز');
  await page.locator('#partPrice').fill('300');
  await page.getByRole('button', { name: /إضافة يدوية/ }).click();
  await confirmDialog(page);
  await page.waitForTimeout(1200);
  await page.locator('#paymentAmount').fill('100');
  await page.locator('#paymentAmount').locator('xpath=following-sibling::button').click();
  await page.waitForTimeout(1500);
  await expect(page.locator('.swal2-popup')).not.toContainText('فشل');
  await expect(page.locator('.swal2-popup')).not.toContainText('مش عندك');
  await confirmDialog(page);
  expect(errors, errors.join('\n')).toEqual([]);
});
