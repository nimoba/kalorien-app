import type { NextApiRequest, NextApiResponse } from 'next';
import { loadKantine } from '../../lib/kantine';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const dateStr =
      (typeof req.query.date === 'string' && req.query.date) ||
      new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
    if (isNaN(new Date(`${dateStr}T12:00:00+02:00`).getTime())) return res.status(400).json({ error: 'invalid date' });

    const { year, week, dishes } = await loadKantine(dateStr);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=21600');
    return res.status(200).json({ date: dateStr, year, week, dishes });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}
