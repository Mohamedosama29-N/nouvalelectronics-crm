// Vercel Cron: GET /api/cron (vercel.json › crons). Vercel بيبعت Authorization: Bearer <CRON_SECRET>.
import { runDailyJobs } from '../server/cron.js';

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) { res.status(401).json({ error: 'unauthorized' }); return; }
  const out = await runDailyJobs();
  res.status(200).json(out);
}
