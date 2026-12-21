// 📸 صور الجهاز + ✍️ توقيع العميل + 💬 رسايل واتساب جاهزة — جوه شاشة التذكرة
// الصور والتوقيعات بتتحفظ في collection اسمها ticketMedia (صورة مضغوطة ~100 كيلو)
import React, { useEffect, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, setDoc, query, serverTimestamp, where } from 'firebase/firestore';
import { Camera, Loader2, MessageCircle, PenLine, Trash2, X } from 'lucide-react';
import { db } from '../../firebase/config';
import { showError, showSuccess } from '../../utils/alerts';
import { showUndo } from '../../utils/undo';

const btn = 'flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-50';
const STAGES = { intake: 'عند الاستلام', delivery: 'عند التسليم', repair: 'أثناء الصيانة' };

async function compress(file, max = 1280, quality = 0.62) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  } finally { URL.revokeObjectURL(url); }
}

/** @param {Record<string, any>} props */
function SignaturePad({ onSave, onClose }) {
  const ref = useRef(null); const drawing = useRef(false); const [empty, setEmpty] = useState(true);
  useEffect(() => {
    const c = ref.current; const ctx = c.getContext('2d');
    c.width = c.offsetWidth * 2; c.height = c.offsetHeight * 2; ctx.scale(2, 2);
    ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#0f172a'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  }, []);
  const pos = (e) => { const r = ref.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e) => { drawing.current = true; const ctx = ref.current.getContext('2d'); ctx.beginPath(); ctx.moveTo(...pos(e)); ref.current.setPointerCapture(e.pointerId); };
  const move = (e) => { if (!drawing.current) return; const ctx = ref.current.getContext('2d'); ctx.lineTo(...pos(e)); ctx.stroke(); setEmpty(false); };
  const up = () => { drawing.current = false; };
  return (
    <div className="fixed inset-0 z-[130] bg-black/60 flex items-center justify-center p-4" dir="rtl">
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 w-full max-w-lg space-y-3">
        <div className="flex items-center justify-between"><b>توقيع العميل</b><button type="button" onClick={onClose} aria-label="إغلاق"><X size={18} /></button></div>
        <canvas ref={ref} className="w-full h-48 border-2 border-dashed border-slate-300 rounded-xl touch-none bg-white" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
        <div className="flex gap-2">
          <button type="button" disabled={empty} onClick={() => onSave(ref.current.toDataURL('image/png'))} className={`${btn} bg-teal-600 text-white flex-1 justify-center`}>حفظ التوقيع</button>
          <button type="button" onClick={() => { const c = ref.current; c.getContext('2d').fillRect(0, 0, c.width, c.height); setEmpty(true); }} className={`${btn} bg-slate-100 dark:bg-slate-700`}>مسح</button>
        </div>
      </div>
    </div>
  );
}

const waLink = (phone, text) => {
  let p = String(phone || '').replace(/\D/g, '');
  if (p.startsWith('0')) p = `2${p}`;
  if (p.length === 10 && p.startsWith('1')) p = `20${p}`;
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
};

/** @param {Record<string, any>} props */
export function TicketExtras({ ticket, appUser, systemSettings }) {
  const [media, setMedia] = useState(null);
  const [stage, setStage] = useState('intake');
  const [busy, setBusy] = useState(false);
  const [sign, setSign] = useState(false);
  const [view, setView] = useState(null);
  const fileRef = useRef(null);
  const load = () => getDocs(query(collection(db, 'ticketMedia'), where('ticketId', '==', ticket.id))).then((s) => setMedia(s.docs.map((d) => ({ id: d.id, ...d.data() })))).catch(() => setMedia([]));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- لكل تذكرة
  useEffect(() => { load(); }, [ticket.id]);

  const save = async (kind, dataUrl) => {
    await addDoc(collection(db, 'ticketMedia'), { ticketId: ticket.id, ticketNumber: ticket.ticketNumber || '', kind, stage, dataUrl, by: appUser?.name || '', at: serverTimestamp() });
  };
  const addPhotos = async (files) => {
    setBusy(true);
    try { for (const f of [...files].slice(0, 6)) await save('photo', await compress(f)); showSuccess('الصور اتحفظت'); load(); } catch (e) { showError(`معرفتش أحفظ الصور: ${e.message}`); }
    setBusy(false);
  };
  const saveSign = async (dataUrl) => { setSign(false); setBusy(true); try { await save('signature', dataUrl); showSuccess('التوقيع اتحفظ'); load(); } catch (e) { showError(e.message); } setBusy(false); };
  // ↩️ بتتمسح على طول ومعاها «تراجع»
  const remove = async (m) => {
    try {
      const ref = doc(db, 'ticketMedia', m.id);
      const data = (await getDoc(ref)).data();
      await deleteDoc(ref); load();
      showUndo('الصورة اتمسحت', async () => { if (data) { await setDoc(ref, data); load(); } });
    } catch (e) { showError(e.message); }
  };

  const company = systemSettings?.companyName || '';
  const dev = [ticket.device, ticket.deviceModel].filter(Boolean).join(' ');
  const templates = [
    ['استلمنا الجهاز', `أهلاً ${ticket.customerName || ''}، استلمنا جهازك (${dev}) برقم تذكرة ${ticket.ticketNumber || ''}. هنبلغك أول ما يخلص. ${company}`],
    ['الجهاز جاهز', `أهلاً ${ticket.customerName || ''}، جهازك (${dev}) تذكرة ${ticket.ticketNumber || ''} جاهز للاستلام${ticket.totalCost ? ` — المطلوب ${(Number(ticket.totalCost) - (Number(ticket.totalPaid) || 0)).toLocaleString('en-US')} ج` : ''}. ${company}`],
    ['تأخير', `أهلاً ${ticket.customerName || ''}، بنعتذر عن التأخير في جهازك (${dev}) تذكرة ${ticket.ticketNumber || ''}. بنستنى قطعة غيار وهنبلغك أول ما يخلص. ${company}`],
  ];

  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 p-4 space-y-3" dir="rtl">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-sm flex items-center gap-1.5"><Camera size={16} className="text-teal-600" /> صور الجهاز والتوقيع</b>
        <select value={stage} onChange={(e) => setStage(e.target.value)} className="border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs bg-white dark:bg-slate-900">
          {Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} />
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className={`${btn} bg-teal-600 text-white`}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />} صوّر الجهاز</button>
        <button type="button" disabled={busy} onClick={() => setSign(true)} className={`${btn} bg-slate-800 text-white`}><PenLine size={14} /> توقيع العميل</button>
      </div>
      {!media ? <Loader2 className="animate-spin text-teal-600" size={18} /> : media.length === 0 ? <p className="text-xs text-slate-400">مفيش صور لسه. صوّر الجهاز قدام العميل عند الاستلام (الخدوش والكسر) عشان أي خلاف بعدين.</p> : (
        <div className="flex flex-wrap gap-2">
          {media.map((m) => (
            <div key={m.id} className="relative group">
              <button type="button" onClick={() => setView(m)} className="block"><img src={m.dataUrl} alt={m.kind === 'signature' ? 'توقيع' : 'صورة'} className={`h-20 w-20 object-cover rounded-lg border ${m.kind === 'signature' ? 'bg-white object-contain' : ''}`} /></button>
              <span className="absolute bottom-0 inset-x-0 text-[11px] text-center bg-black/50 text-white rounded-b-lg">{m.kind === 'signature' ? 'توقيع' : ''} {STAGES[m.stage] || ''}</span>
              <button type="button" onClick={() => remove(m)} aria-label="حذف" className="absolute -top-1 -left-1 hidden group-hover:block bg-rose-600 text-white rounded-full p-0.5"><Trash2 size={10} /></button>
            </div>
          ))}
        </div>
      )}
      {ticket.customerPhone && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 dark:border-slate-700 pt-2">
          <span className="text-xs font-bold flex items-center gap-1"><MessageCircle size={14} className="text-emerald-600" /> رسالة واتساب:</span>
          {templates.map(([label, text]) => <a key={label} href={waLink(ticket.customerPhone, text)} target="_blank" rel="noopener noreferrer" className={`${btn} bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300`}>{label}</a>)}
        </div>
      )}
      {sign && <SignaturePad onSave={saveSign} onClose={() => setSign(false)} />}
      {view && (
        <div className="fixed inset-0 z-[130] bg-black/80 flex items-center justify-center p-4" onClick={() => setView(null)} role="presentation">
          <img src={view.dataUrl} alt="" className="max-h-[90vh] max-w-full rounded-xl bg-white" />
        </div>
      )}
    </div>
  );
}
