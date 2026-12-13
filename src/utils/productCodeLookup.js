import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { searchInventory } from './inventorySearch';
import { db } from '../firebase/config';
import { classifyTextMatches, codeLikeTokens, containsAllWords, descriptiveWords, pickBestStock, serialQueryValues } from './productCodeMatch';

const toItem = (d) => ({ id: d.id, ...d.data() });
// 🛠️ الأصناف القديمة اللي اتضافت من غير حقل isDeleted كانت بتختفي من where('isDeleted','==',false)
// فالربط يقول "مش موجود" والصنف موجود. دلوقتي بنستبعد المحذوف بس.
const alive = (d) => d.isDeleted !== true;
const whOf = (d) => d.warehouseId || 'main';

// بيدوّر على صنف المخزون المطابق لكود منتج. بيرجع { status, item, candidates }:
//  exact/unique → item جاهز للربط التلقائي | ambiguous → candidates للاختيار اليدوي
//  elsewhere → الصنف موجود بس في مخزن تاني (مستخدم الفرع مينفعش يخصم منه) | none
// ownOnly: موظف الفرع بيربط من مخزنه بس (نفس قاعدة البحث اليدوي عن قطع الغيار في التذكرة)
export async function resolveProductCode(productCode, myWarehouse = 'main', { ownOnly = false, linkedSerial = '' } = {}) {
  const raw = String(productCode ?? '').trim();
  const linked = String(linkedSerial ?? '').trim();
  if (!raw && !linked) return { status: 'none', item: null, candidates: [] };
  const mine = (docs) => (ownOnly ? docs.filter((d) => whOf(d) === myWarehouse) : docs);

  const bySerial = async (values) => {
    const vals = [...new Set(values)].slice(0, 30);
    if (!vals.length) return [];
    // 'in' بدل استعلام لكل صيغة، وفيه الصيغة الرقمية كمان (سيريال اتخزن كرقم من الاستيراد)
    const snap = await getDocs(query(collection(db, 'inventory'), where('serialNumber', 'in', vals), limit(60)));
    return snap.docs.map(toItem).filter(alive);
  };

  const decide = (docs) => {
    const serials = new Set(docs.map((d) => String(d.serialNumber)));
    if (serials.size > 1) {
      const own = mine(docs);
      return { status: 'ambiguous', item: null, candidates: own.length ? own : docs };
    }
    const own = mine(docs);
    if (!own.length) return { status: 'elsewhere', item: null, candidates: docs };
    return { status: 'exact', item: pickBestStock(own, myWarehouse), candidates: [] };
  };

  // 0) 🆕 الربط الثابت: الأدمن أكّد الصنف في الإعدادات فاتخزن سيريال الصنف نفسه (linkedSerial)
  //    → بنربط بالسيريال ده بالظبط ومفيش أي تخمين.
  if (linked) {
    const docs = await bySerial(serialQueryValues(linked));
    if (docs.length) return { ...decide(docs), linked: true };
    return { status: 'none', item: null, candidates: [], linked: true, linkedMissing: true };
  }

  // 1) تطابق تام مع السيريال (بكل صيغ الحروف)
  let docs = await bySerial(serialQueryValues(raw));
  if (docs.length) return decide(docs);

  // 1b) الكود "وصف + سيريال": كل جزء شكله سيريال لوحده.
  // 🛠️ قبل كده كل الأجزاء كانت بتتجمع في استعلام واحد، فأي جزء زي "2024" أو "220V"
  // يطابق سيريال صنف تاني كان بيتربط على إنه "مؤكد" — من هنا كان بيتربط منتج مختلف خالص.
  const codeTokens = codeLikeTokens(raw);
  if (codeTokens.length) {
    const hits = [];
    for (const t of codeTokens.slice(0, 5)) {
      const found = await bySerial(serialQueryValues(t));
      if (found.length) hits.push(found);
    }
    const all = hits.flat();
    if (all.length) {
      const desc = descriptiveWords(raw);
      // لو الكود فيه وصف (زي "فرشة كبيرة")، لازم اسم الصنف يكون فيه الوصف ده، وإلا مش هنربط لوحدنا
      if (desc.length) {
        // 🛠️ ممكن نفس السيريال (مثلاً 920) يبقى لصنفين مختلفين — الوصف هو اللي بيحدد مين فيهم
        const fits = all.filter((d) => containsAllWords(d.name, desc.join(' ')));
        if (fits.length && new Set(fits.map((d) => String(d.serialNumber))).size === 1) return decide(fits);
        const pool = fits.length ? fits : all;
        return { status: 'ambiguous', item: null, candidates: mine(pool).length ? mine(pool) : pool };
      }
      if (hits.length === 1) return decide(all);
      const pool = all;
      return { status: 'ambiguous', item: null, candidates: mine(pool).length ? mine(pool) : pool };
    }
  }
  if (!raw) return { status: 'none', item: null, candidates: [] };
  // 2) تطابق نصي (اسم + سيريال) — نفس بحث قطع الغيار (أي جزء من الكلمة على السيرفر)
  // 🛠️ قبل كده كان بـ searchTokens ولحد 30 نتيجة بس، فأصناف موجودة مكانتش بتتلاقي
  const { items: all, truncated } = await searchInventory(raw, { max: 100 });
  if (!ownOnly) return classifyTextMatches(all, raw, { truncated, myWarehouse });
  const res = classifyTextMatches(mine(all), raw, { truncated, myWarehouse });
  if (res.status !== 'none') return res;
  const anywhere = classifyTextMatches(all, raw, { truncated, myWarehouse });
  if (anywhere.status === 'none') return res;
  return { status: 'elsewhere', item: null, candidates: anywhere.item ? all.filter((d) => String(d.serialNumber) === String(anywhere.item.serialNumber)) : anywhere.candidates };
}
