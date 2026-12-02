// Vercel Serverless Function: POST /api/db — كل قراءة وكتابة للداتا بيز بتعدي من هنا.
import { handleDbRequest } from '../server/handler.js';

export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); res.status(405).end(); return; }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const out = await handleDbRequest(body, req.headers.authorization);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(out.status).send(out.body);
}
