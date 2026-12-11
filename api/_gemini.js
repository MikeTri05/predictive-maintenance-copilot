// Logika bersama untuk memanggil Gemini dari server.
// API key dibaca dari GEMINI_API_KEY (tanpa awalan VITE_), jadi tidak ikut ke browser.
import { GoogleGenAI } from '@google/genai';

const MODEL = 'gemini-3.5-flash-lite';
const MAX_MESSAGES = 30;
const MAX_CHARS = 60000;

let client = null;
let clientKey = null;

export async function askGemini(body, apiKey = process.env.GEMINI_API_KEY) {
  if (!apiKey) return { status: 503, data: { error: 'GEMINI_API_KEY belum di-set di server.' } };

  const contents = body?.contents;
  if (!Array.isArray(contents) || contents.length === 0 || contents.length > MAX_MESSAGES) {
    return { status: 400, data: { error: 'Format contents tidak valid.' } };
  }
  if (JSON.stringify(contents).length > MAX_CHARS) {
    return { status: 413, data: { error: 'Pesan terlalu panjang.' } };
  }

  if (!client || clientKey !== apiKey) {
    client = new GoogleGenAI({ apiKey, apiVersion: 'v1alpha' });
    clientKey = apiKey;
  }
  const response = await client.models.generateContent({ model: MODEL, contents });
  const parts = response?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || '').join('').trim() || response?.text || '';
  return { status: 200, data: { text } };
}
