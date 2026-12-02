// 📅 تاريخ «اليوم» بتوقيت الجهاز (مصر)، مش بتوقيت جرينتش.
// 🛠️ FIX: toISOString().slice(0, 10) بيرجّع التاريخ بتوقيت UTC، فمن 12 بالليل لحد 2 (أو 3 في الصيفي)
// كان «النهارده» بيطلع امبارح، وأول الشهر كان بيطلع آخر يوم في الشهر اللي فات.
const pad = (n) => String(n).padStart(2, '0');
export const ymdLocal = (d = new Date()) => {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
};
