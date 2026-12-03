// Vercel Serverless Function: POST /api/fn  { name, data } — وظايف السيرفر (دخول، ETA، نسخ احتياطي...)
import { handleFnRequest } from '../server/functions.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); res.status(405).end(); return; }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const out = await handleFnRequest(body, req.headers.authorization);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(out.status).send(out.body);
}
