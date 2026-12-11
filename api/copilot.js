// Vercel serverless function: POST /api/copilot  { contents: [...] } -> { text }
import { askGemini } from './_gemini.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const { status, data } = await askGemini(req.body);
    res.status(status).json(data);
  } catch (error) {
    console.error('Gemini error:', error);
    res.status(502).json({ error: 'Gagal menghubungi Gemini.' });
  }
}
