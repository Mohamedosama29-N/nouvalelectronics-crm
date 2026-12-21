// منطق مطابقة "كود المنتج" (المربوط بكود العطل) مع أصناف المخزون.
// دوال نقية بدون Firebase عشان تتختبر. القاعدة: مفيش تخمين - لو مش متأكدين من
// صنف واحد بالظبط، بنرجّع "ambiguous" والمستخدم يختار بنفسه.

import { normalizeSearch } from './search';

// كلمات مطبّعة للمقارنة: أ/إ/آ→ا، ة→ه، ى→ي، بدون "ال" في الأول، وبدون علامات
export const wordsOf = (v) => normalizeSearch(String(v ?? ''))
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .split(/[\s\-_/.,()+]+/)
  .map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w))
  .filter(Boolean);

// كل كلمات الكود موجودة ككلمات كاملة في النص (مش جزء من كلمة:
// "4403" مبقاش يطابق "14403"، و"فرشة" مبقتش تطابق "فرشة2")
export const containsAllWords = (text, code) => {
  const want = wordsOf(code);
  if (!want.length) return false;
  const have = new Set(wordsOf(text));
  return want.every((w) => have.has(w));
};

// الكلمات الوصفية في الكود (اللي مش شكلها سيريال) — بنستخدمها نتأكد إن اسم الصنف من نفس النوع
export const descriptiveWords = (raw) => wordsOf(raw).filter((w) => !/\d/.test(w) && w.length >= 3);

// صيغ السيريال المحتملة (حالة الأحرف والمسافات)
export const serialVariants = (raw) => {
  const r = String(raw ?? '').trim();
  if (!r) return [];
  return [...new Set([r, r.toUpperCase(), r.toLowerCase(), r.replace(/\s+/g, '')])].filter(Boolean);
};

// قيم الاستعلام: صيغ السيريال + الصيغة الرقمية لو الكود أرقام بس
// (السيريال اللي اتخزن كرقم 4403 مكانش بيطابق النص "4403" في قاعدة البيانات)
export const serialQueryValues = (raw) => {
  /** @type {(string|number)[]} */
  const v = serialVariants(raw);
  const r = String(raw ?? '').trim();
  if (/^\d{1,15}$/.test(r) && String(Number(r)) === r) v.push(Number(r));
  return v;
};

// كود المنتج ساعات بيبقى "وصف + سيريال" (مثلاً "الفرشة كبيرة -4403A"): نطلع الأجزاء
// اللي شكلها سيريال (فيها أرقام) وطولها 3+ ونجربها كتطابق تام
export const codeLikeTokens = (raw) => {
  const r = String(raw ?? '').trim();
  const found = r.match(/[A-Za-z0-9][A-Za-z0-9._/-]*\d[A-Za-z0-9._/-]*|\d[A-Za-z0-9._/-]*/g) || [];
  // أجزاء قصيرة زي "220" كانت بتطابق سيريال صنف تاني خالص، فالحد الأدنى 4 حروف…
  // 🛠️ …إلا لو الكود فيه وصف ("غطاء الغلاية -920"): ساعتها سيريال 3 أرقام مقبول، لأن اسم الصنف
  // لازم يطابق الوصف قبل الربط (resolveProductCode) — قبل كده الكود ده مكانش بيتربط خالص.
  const min = descriptiveWords(r).length ? 3 : 4;
  return [...new Set(found.map((t) => t.replace(/^[-_./]+|[-_./]+$/g, '')))].filter((t) => t.length >= min && t !== r);
};

// اختيار أنسب نسخة من نفس الصنف (نفس السيريال) عبر المخازن:
// مخزن المستخدم وفيه كمية > الرئيسي وفيه كمية > أي مخزن فيه كمية > نفس الترتيب بدون شرط الكمية
export const pickBestStock = (docs, myWarehouse = 'main') => {
  if (!docs || !docs.length) return null;
  const inStock = (d) => Number(d.quantity) > 0;
  return (
    docs.find((d) => d.warehouseId === myWarehouse && inStock(d)) ||
    docs.find((d) => d.warehouseId === 'main' && inStock(d)) ||
    docs.find(inStock) ||
    docs.find((d) => d.warehouseId === myWarehouse) ||
    docs.find((d) => d.warehouseId === 'main') ||
    docs[0]
  );
};

const groupBySerial = (docs) => {
  const m = new Map();
  docs.forEach((d) => {
    const k = d.serialNumber || d.id;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(d);
  });
  return [...m.values()];
};

// نتيجة المطابقة النصية (الاسم/السيريال) على مرشحين جايين من بحث الـ tokens
// - تطابق تام (اسم أو سيريال == الكود) على صنف واحد → exact
// - الكود جزء من اسم/سيريال صنف واحد فقط (والبحث مش مقصوص بالحد) → unique
// - غير كده → ambiguous (فيه مرشحين) أو none
export const classifyTextMatches = (candidates, rawCode, { truncated = false, myWarehouse = 'main' } = {}) => {
  const term = normalizeSearch(rawCode);
  const same = (v) => normalizeSearch(v || '') === term;
  const has = (v) => containsAllWords(v, rawCode);

  const exact = groupBySerial(candidates.filter((d) => same(d.name) || same(d.serialNumber)));
  if (exact.length === 1) return { status: 'exact', item: pickBestStock(exact[0], myWarehouse), candidates: [] };
  if (exact.length > 1) return { status: 'ambiguous', item: null, candidates: exact.map((g) => g[0]) };

  if (term.length >= 3) {
    // 🛠️ الكلمات بتتدوّر في الاسم والسيريال مع بعض: "غطاء الغلاية 920" = اسم "غطاء غلاية" + سيريال 920
    const containing = groupBySerial(candidates.filter((d) => has(`${d.name || ''} ${d.serialNumber ?? ''}`)));
    // لو الكود فيه رقم وكل كلماته (والرقم) طابقت كلمات كاملة في صنف واحد بس → ده تطابق مؤكد
    if (containing.length === 1 && !truncated && /\d/.test(term)) return { status: 'exact', item: pickBestStock(containing[0], myWarehouse), candidates: [] };
    if (containing.length === 1 && !truncated) return { status: 'unique', item: pickBestStock(containing[0], myWarehouse), candidates: [] };
    if (containing.length >= 1) return { status: 'ambiguous', item: null, candidates: containing.map((g) => g[0]) };
  }
  return { status: 'none', item: null, candidates: [] };
};

// نص موحّد لرسالة المستخدم
export const describeMatchResult = (result, code, warehouseName = (id) => id, opts = {}) => {
  if (result.status === 'elsewhere') {
    const where = [...new Set(result.candidates.map((c) => `${warehouseName(c.warehouseId || 'main')}${Number(c.quantity) > 0 ? ` (${c.quantity})` : ''}`))].slice(0, 4).join('، ');
    const name = result.candidates[0]?.name || code;
    // الموظف «مالوش مخزن» بيطلب من مخزن الطلبات بس (مثلاً بدر) — فالرسالة لازم تقول كده
    if (opts.sourceName) return `القطعة «${name}» مش موجودة في ${opts.sourceName} (المخزن اللي بتطلب منه) — موجودة في: ${where}. كلّم الإدارة يحوّلوها لـ${opts.sourceName} الأول.`;
    return `القطعة «${name}» مش موجودة في مخزنك — موجودة في: ${where}. اطلبها من «طلب قطع غيار» جوه التذكرة.`;
  }
  if (result.linkedMissing) {
    return `الصنف المربوط بكود العطل ده (في الإعدادات) مش موجود في المخزون دلوقتي — ابحث عن القطعة واختارها بنفسك، وراجع ربط الكود من الإعدادات.`;
  }
  if (result.status === 'unique') {
    const c = result.candidates?.[0] || result.item || {};
    return `لقينا صنف قريب من كود المنتج "${code}": ${c.name || '-'} (${c.serialNumber || '-'}). اتأكد إنه هو واختاره من النتايج.`;
  }
  if (result.status === 'ambiguous') {
    const names = result.candidates.slice(0, 4).map((c) => `${c.name || '-'} (${c.serialNumber || '-'})`).join('، ');
    return `كود المنتج "${code}" ينطبق على أكتر من صنف: ${names}. ابحث عن القطعة واختارها بنفسك.`;
  }
  return `كود المنتج "${code}" مش مطابق بشكل مؤكد لصنف في المخزون - ابحث عن القطعة يدويًا واختارها بنفسك`;
};
