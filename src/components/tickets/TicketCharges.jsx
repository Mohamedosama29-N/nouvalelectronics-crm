// 🧾 حساب العميل جوه التذكرة: قطع الغيار + فك وتركيب / رسوم + ضريبة = الإجمالي اللي هيتدفع
import React, { useMemo, useState } from 'react';
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { Plus, Receipt, Save, Trash2 } from 'lucide-react';
import { db } from '../../firebase/config';
import { showError, showSuccess } from '../../utils/alerts';
import { hasPerm, requirePerm } from '../../utils/permissions';
import { TICKET_TERMINAL_STATUSES } from '../../constants/tickets';
import { ticketMoneyPatch, ticketTotals } from '../../utils/ticketTotals';

const fmt = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US');
const sameCharges = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const chargesOf = (t) => ({
  fees: (Array.isArray(t?.fees) ? t.fees : []).map((f) => ({ id: f.id, label: f.label || '', amount: Number(f.amount) || 0 })),
  taxEnabled: !!t?.taxEnabled,
  taxOnFees: !!t?.taxOnFees,
});

/** @param {Record<string, any>} props */
export function TicketCharges({ ticket, systemSettings = {}, appUser, onSaved }) {
  // المسودة بترجع لحالة التذكرة لما التذكرة نفسها تتغير (تذكرة تانية، أو حد تاني عدّل الحساب)
  const sig = `${ticket?.id}|${JSON.stringify(chargesOf(ticket))}`;
  const [state, setState] = useState(() => ({ sig, draft: chargesOf(ticket) }));
  if (state.sig !== sig) setState({ sig, draft: chargesOf(ticket) });
  const draft = state.sig === sig ? state.draft : chargesOf(ticket);
  const setDraft = (fn) => setState((st) => ({ ...st, draft: typeof fn === 'function' ? fn(st.draft) : fn }));
  const [saving, setSaving] = useState(false);

  const presets = (systemSettings.installationFees || []).filter((f) => f && (f.label || f.name) && Number(f.value) > 0);
  const settingsRate = systemSettings.taxRate === undefined || systemSettings.taxRate === null || systemSettings.taxRate === '' ? 14 : Number(systemSettings.taxRate);
  const preview = useMemo(() => ticketTotals({ ...ticket, ...draft, taxRate: draft.taxEnabled ? (ticket?.taxRate ?? settingsRate) : ticket?.taxRate }, systemSettings), [ticket, draft, systemSettings, settingsRate]);
  const paid = Number(ticket?.totalPaid) || 0;
  const remaining = Math.max(0, preview.grandTotal - paid);
  const dirty = !sameCharges(draft, chargesOf(ticket));
  const closed = TICKET_TERMINAL_STATUSES.includes(ticket?.status);
  const locked = closed && !hasPerm(appUser, 'editClosedTickets');

  const setFee = (i, patch) => setDraft((d) => ({ ...d, fees: d.fees.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));
  const addFee = (label = '', amount = 0) => setDraft((d) => ({ ...d, fees: [...d.fees, { id: `fee-${Date.now()}-${d.fees.length}`, label, amount }] }));
  const removeFee = (i) => setDraft((d) => ({ ...d, fees: d.fees.filter((_, j) => j !== i) }));

  const save = async () => {
    if (locked) { showError('التذكرة مقفولة، ومش مسموح لك تعدّل حسابها.'); return; }
    if (!requirePerm(appUser, 'editTicket')) return;
    const fees = draft.fees
      .map((f) => ({ id: f.id, label: String(f.label || '').trim() || 'رسوم', amount: Math.round((Number(f.amount) || 0) * 100) / 100 }))
      .filter((f) => f.amount > 0);
    if (draft.fees.some((f) => Number(f.amount) < 0)) { showError('المبالغ لازم تكون موجبة'); return; }
    setSaving(true);
    try {
      const by = appUser?.name || appUser?.email || '';
      const ref = doc(db, 'tickets', ticket.id);
      const patch = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('التذكرة مش موجودة');
        const cur = snap.data();
        const charges = {
          fees,
          taxEnabled: draft.taxEnabled,
          taxOnFees: draft.taxEnabled && draft.taxOnFees,
          // نسبة الضريبة بتتثبت على التذكرة وقت ما تتفعّل (لو الإعدادات اتغيرت بعدين، التذكرة متتغيرش)
          taxRate: draft.taxEnabled ? (cur.taxRate ?? settingsRate) : (cur.taxRate ?? null),
        };
        const next = { ...cur, ...charges };
        const money = ticketMoneyPatch({ ...next, grandTotal: next.grandTotal ?? 0 }, systemSettings);
        const t = ticketTotals(next, systemSettings);
        const desc = [
          fees.length ? fees.map((f) => `${f.label} ${f.amount} ج`).join(' + ') : 'من غير رسوم',
          charges.taxEnabled ? `ضريبة ${charges.taxRate}%${charges.taxOnFees ? ' (على القطع والرسوم)' : ' (على القطع)'}` : 'من غير ضريبة',
        ].join(' · ');
        const history = [...(cur.history || []), { action: `تعديل حساب العميل: ${desc} — الإجمالي ${t.grandTotal} ج`, timestamp: new Date().toISOString(), by }];
        const out = { ...charges, ...money, history, updatedAt: serverTimestamp() };
        tx.update(ref, out);
        return { ...charges, ...money, history };
      });
      showSuccess('اتحفظ حساب العميل');
      onSaved?.(patch);
    } catch (e) {
      showError('مقدرناش نحفظ الحساب: ' + (e?.message || e));
    }
    setSaving(false);
  };

  const inp = 'border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-sm bg-white dark:bg-slate-900';
  return (
    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-4">
      <div className="flex items-center gap-2">
        <Receipt size={18} className="text-teal-600" />
        <h4 className="font-black">حساب العميل</h4>
        {locked && <span className="text-[11px] text-rose-600 mr-auto">التذكرة مقفولة — للعرض بس</span>}
      </div>

      {/* قطع الغيار */}
      <div className="flex justify-between text-sm bg-slate-50 dark:bg-slate-900/50 rounded-xl p-3">
        <span className="text-slate-500">قطع الغيار ({(ticket?.spareParts || []).length})</span>
        <b>{fmt(preview.parts)} ج</b>
      </div>

      {/* فك وتركيب / رسوم */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold">فك وتركيب / رسوم</span>
          {!locked && presets.map((f) => (
            <button key={f.id || f.label} type="button" onClick={() => addFee(f.label || f.name, Number(f.value))}
              className="text-xs px-2.5 py-1 rounded-full bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 font-bold">
              + {f.label || f.name} {fmt(f.value)} ج
            </button>
          ))}
          {!locked && (
            <button type="button" onClick={() => addFee(presets.length ? '' : 'فك وتركيب', 0)}
              className="text-xs px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-700 font-bold flex items-center gap-1">
              <Plus size={12} /> {presets.length ? 'رسوم تانية' : 'فك وتركيب'}
            </button>
          )}
        </div>
        {draft.fees.length === 0 && <p className="text-xs text-slate-400">مفيش رسوم — دوس على زرار فوق عشان تضيف.</p>}
        {draft.fees.map((f, i) => (
          <div key={f.id || i} className="flex items-center gap-2">
            <input className={`${inp} flex-1`} placeholder="البيان (مثلاً فك وتركيب)" value={f.label} disabled={locked}
              onChange={(e) => setFee(i, { label: e.target.value })} aria-label="بيان الرسوم" />
            <input className={`${inp} w-28 text-center`} type="number" min="0" step="0.01" value={f.amount} disabled={locked}
              onChange={(e) => setFee(i, { amount: e.target.value === '' ? '' : Number(e.target.value) })} aria-label="المبلغ" />
            <span className="text-xs text-slate-400">ج</span>
            {!locked && <button type="button" onClick={() => removeFee(i)} className="p-2 text-rose-500" aria-label="شيل"><Trash2 size={14} /></button>}
          </div>
        ))}
      </div>

      {/* الضريبة */}
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" className="w-4 h-4 accent-teal-600" checked={draft.taxEnabled} disabled={locked}
            onChange={(e) => setDraft((d) => ({ ...d, taxEnabled: e.target.checked }))} />
          <span className="font-bold">ضريبة {preview.taxRate}%</span>
        </label>
        {draft.taxEnabled && (
          <label className="flex items-center gap-2 cursor-pointer text-xs">
            <input type="checkbox" className="w-4 h-4 accent-teal-600" checked={draft.taxOnFees} disabled={locked}
              onChange={(e) => setDraft((d) => ({ ...d, taxOnFees: e.target.checked }))} />
            على الفك والتركيب كمان (مش على القطع بس)
          </label>
        )}
      </div>

      {/* الملخص */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-center text-sm">
        <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl p-2"><p className="text-[11px] text-slate-500">قطع</p><b>{fmt(preview.parts)} ج</b></div>
        <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl p-2"><p className="text-[11px] text-slate-500">فك وتركيب / رسوم</p><b>{fmt(preview.feesTotal)} ج</b></div>
        <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl p-2"><p className="text-[11px] text-slate-500">ضريبة</p><b>{fmt(preview.taxAmount)} ج</b></div>
        <div className="bg-teal-600 text-white rounded-xl p-3 col-span-2 sm:col-span-1"><p className="text-[11px] opacity-80">الإجمالي للعميل</p><b className="text-xl">{fmt(preview.grandTotal)} ج</b></div>
        <div className="bg-emerald-50 dark:bg-emerald-900/30 rounded-xl p-3"><p className="text-[11px] text-slate-500">المدفوع</p><b className="text-lg">{fmt(paid)} ج</b></div>
        <div className="bg-amber-50 dark:bg-amber-900/30 rounded-xl p-3"><p className="text-[11px] text-slate-500">المتبقي</p><b className="text-lg">{fmt(remaining)} ج</b></div>
      </div>
      {paid > preview.grandTotal + 0.01 && <p className="text-xs text-rose-600">العميل دافع {fmt(paid - preview.grandTotal)} ج زيادة عن الإجمالي.</p>}

      {!locked && (
        <button type="button" disabled={!dirty || saving} onClick={save}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-teal-600 text-white font-bold disabled:opacity-40">
          <Save size={16} /> {saving ? 'بيتحفظ…' : dirty ? 'احفظ الحساب' : 'الحساب محفوظ'}
        </button>
      )}
    </div>
  );
}
