// السيناريوهات الأساسية: بيع، تذكرة بربط كود، طلب قطع ومسؤول بدر يوافق، روابط ورجوع
import { test, expect } from '@playwright/test';
import { login, go, watchErrors, confirmDialog } from './helpers.js';

test('بيع من نقطة البيع بكود فيه حروف كبيرة (AC-77) + ضريبة', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, 'cashier');
  await go(page, 'نقطة البيع');
  const search = page.locator('input[placeholder*="الباركود"]').first();
  await search.fill('AC-77');
  await search.press('Enter');
  await expect(page.getByText('كارت تكييف').first()).toBeVisible();
  await page.locator('input[placeholder*="اسم العميل"]').first().fill('عميل اختبار');
  await page.getByRole('button', { name: /إتمام البيع/ }).click();
  await page.getByRole('button', { name: 'بالظبط' }).click();
  await page.getByRole('button', { name: /تأكيد الدفع/ }).click();
  await confirmDialog(page);
  await go(page, 'أرشيف الفواتير');
  await expect(page.getByText('1,710').first()).toBeVisible(); // 1500 + 14%
  expect(errors).toEqual([]);
});

test('تذكرة جديدة: كود العطل PL0302 بيربط قطعة 920 لوحده', async ({ page }) => {
  await login(page, 'admin');
  await go(page, 'تذاكر الصيانة');
  await page.getByRole('button', { name: /تذكرة جديدة/ }).click();
  await page.locator('label:has-text("اسم العميل") ~ input').first().fill('عميل تذكرة');
  await page.locator('label:has-text("رقم الموبايل") ~ input').first().fill('01098765432');
  await page.locator('input[placeholder*="اكتب اسم المنتج"]').first().fill('غلاية');
  await page.waitForTimeout(800); // خانة المنتج datalist: كتابة الاسم كامل بتختاره
  const pick = async (placeholder, text) => {
    const sel = page.locator(`select:has(option:has-text("${placeholder}"))`).first();
    const value = await sel.evaluate((s, t) => [...s.options].find((o) => o.text.includes(t))?.value, text);
    await sel.selectOption(value);
    await page.waitForTimeout(800);
  };
  await pick('اختر الموديل', 'غلاية 2');
  await pick('اختر الكود الرئيسي', 'PL03');
  await pick('اختر الكود الفرعي', 'PL0302');
  await confirmDialog(page);
  await expect(page.getByText('غطاء غلاية').first()).toBeVisible();
});

test('طلب قطع: الفني «مالوش مخزن» يطلب، ومسؤول بدر بس اللي يوافق', async ({ browser }) => {
  // الطلب r1 متجهّز في البيانات التجريبية (تذكرة TKT-1001 من مخزن بدر)
  const wh = await (await browser.newContext()).newPage();
  await login(wh, 'wh');
  await go(wh, 'التحويلات المخزنية');
  // مسؤول الرئيسي مالوش دعوة بطلبات بدر: صف تذكرة TKT-1001 مش هيظهر عنده أصلاً (أو من غير زرار موافقة)
  await expect(wh.locator('tr:has-text("TKT-1001") button:has-text("موافقة")')).toHaveCount(0);

  const badr = await (await browser.newContext()).newPage();
  await login(badr, 'badr');
  await go(badr, 'التحويلات المخزنية');
  await expect(badr.getByText('بقاله').first()).toBeVisible();
  await expect(badr.getByText('التذكرة اتمسحت').first()).toBeVisible(); // r2 يتيم
  await badr.locator('td button:has-text("موافقة")').first().click();
  await confirmDialog(badr);
  await badr.waitForTimeout(2000);

  const admin = await (await browser.newContext()).newPage();
  await login(admin, 'admin');
  await go(admin, 'تذاكر الصيانة');
  await expect(admin.getByText(/القطع وصلت/).first()).toBeVisible();
});

test('روابط الصفحات وزرار الرجوع ولينك التذكرة', async ({ page }) => {
  await login(page, 'admin');
  await go(page, 'تذاكر الصيانة');
  await expect(page).toHaveURL(/#\/tickets$/);
  await page.locator('td', { hasText: 'TKT-1001' }).first().click();
  await expect(page).toHaveURL(/#\/tickets\/t1$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/tickets$/);
  await page.goto('/#/tickets/t1');
  await page.reload();
  await expect(page.getByRole('button', { name: 'نسخ لينك التذكرة' })).toBeVisible();
});

test('الأمان: الفني مايقدرش يسحب قايمة العملاء ولا مرتبات الموظفين', async ({ page }) => {
  await login(page, 'tech');
  const res = await page.evaluate(async () => {
    const F = await import('/src/firebase/turso/firestore.js');
    const out = {};
    try { await F.getDocs(F.query(F.collection({}, 'customers'))); out.customers = 'allowed'; } catch (e) { out.customers = e.code || e.message; }
    const emps = await F.getDocs(F.collection({}, 'employees'));
    out.salaryVisible = emps.docs.some((d) => d.id !== 'tech' && d.data().salary !== undefined);
    return out;
  });
  expect(res.customers).toBe('permission-denied');
  expect(res.salaryVisible).toBe(false);
});
