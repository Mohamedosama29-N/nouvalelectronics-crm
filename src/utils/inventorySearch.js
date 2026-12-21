// 🔎 بحث المخزون الموحّد (قطع غيار التذاكر + ربط أكواد المنتج)
// قبل كده بحث قطع الغيار في التذكرة كان بـ searchTokens بس، ولحد 10 نتايج، ومن غير الأصناف القديمة
// (اللي مالهاش isDeleted أو فهارس بحث)، فأصناف ظاهرة في نقطة البيع مكانتش بتظهر في التذكرة.
// دلوقتي: سيريال مطابق بالظبط (بكل صيغه) + بحث بأي جزء من الاسم/السيريال على السيرفر (Turso)،
// والنتايج مترتبة: السيريال المطابق الأول، وبعدين اللي فيه كل كلمات البحث.
import * as FS from 'firebase/firestore';
import { db } from '../firebase/config';
import { DB_IS_TURSO } from './serverSession';
import { buildQueryTokens, normalizeSearch } from './search';
import { containsAllWords, serialQueryValues } from './productCodeMatch';

const { collection, getDocs, limit, query, where } = FS;
const toItem = (d) => ({ id: d.id, ...d.data() });
const alive = (d) => d.isDeleted !== true;
const whOf = (d) => d.warehouseId || 'main';

export async function searchInventory(text, { warehouseId = '', max = 30 } = {}) {
  const raw = String(text ?? '').trim();
  if (!raw) return { items: [], truncated: false };
  const term = normalizeSearch(raw);

  const bySerial = getDocs(query(collection(db, 'inventory'), where('serialNumber', 'in', serialQueryValues(raw).slice(0, 30)), limit(60)))
    .then((s) => s.docs.map(toItem)).catch(() => []);

  let textual; let truncated = false;
  if (DB_IS_TURSO && typeof /** @type {any} */ (FS).tursoSearch === 'function') {
    const LIM = 200;
    textual = /** @type {any} */ (FS).tursoSearch('inventory', raw, { limit: LIM, warehouseId }).then((docs) => {
      truncated = docs.length >= LIM;
      return docs.map(toItem);
    });
  } else {
    const tokens = buildQueryTokens(term);
    const LIM = 60;
    textual = getDocs(query(collection(db, 'inventory'),
      ...(warehouseId ? [where('warehouseId', '==', warehouseId)] : []),
      where('searchTokens', 'array-contains-any', (tokens.length ? tokens : [term]).slice(0, 30)), limit(LIM)))
      .then((s) => { truncated = s.size >= LIM; return s.docs.map(toItem); });
  }

  const [exact, found] = await Promise.all([bySerial, textual]);
  const seen = new Set();
  const all = [...exact, ...found].filter((d) => {
    if (seen.has(d.id) || !alive(d)) return false;
    if (warehouseId && whOf(d) !== warehouseId) return false;
    seen.add(d.id);
    return true;
  });
  const exactIds = new Set(exact.map((d) => d.id));
  const rank = (d) => (exactIds.has(d.id) ? 0 : containsAllWords(`${d.name || ''} ${d.serialNumber ?? ''}`, raw) ? 1 : 2);
  // على غير Turso النتايج ممكن تطابق كلمة واحدة بس — بنسيب اللي فيه كل الكلمات لو موجود
  let items = all.sort((a, b) => rank(a) - rank(b) || (Number(b.quantity) || 0) - (Number(a.quantity) || 0));
  if (items.some((d) => rank(d) < 2)) items = items.filter((d) => rank(d) < 2);
  return { items: items.slice(0, max), truncated: truncated || items.length > max };
}

/**
 * 🔎 صنف بالسيريال بكل صيغه (زي ما اتكتب، صغير، كبير، ورقم لو السيريال متخزن رقم).
 * بديل `where('serialNumber','==', normalizeSerial(x))` اللي كان بيفوّت أي سيريال فيه حروف كبيرة
 * أو متخزن كرقم (أصناف جاية من الاستيراد/التحويل). extra: شروط إضافية [[field, op, value], ...]
 */
export async function getInventoryBySerial(serial, extra = []) {
  const vals = serialQueryValues(serial);
  if (!vals.length) return { docs: [], empty: true };
  const snaps = await Promise.all(vals.map((v) => getDocs(query(collection(db, 'inventory'), where('serialNumber', '==', v), ...extra.map(([f, o, x]) => where(f, o, x))))));
  const seen = new Set();
  const docs = snaps.flatMap((s) => s.docs).filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)));
  return { docs, empty: docs.length === 0, size: docs.length };
}
