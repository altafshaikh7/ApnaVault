import type { Metadata } from '../services/queue.js';
type TextReader = new () => { detect: (b: ImageBitmap) => Promise<{ rawValue: string }[]> };
const Reader = (globalThis as typeof globalThis & { TextDetector?: TextReader }).TextDetector;
export const available = !!Reader;
const rules: [RegExp, string, string][] = [
  [/aadhaar|आधार/i, 'Aadhaar card', 'identity'],
  [/passport|पासपोर्ट/i, 'Passport', 'identity'],
  [/permanent account number|pan card/i, 'PAN card', 'identity'],
  [/driving licen[cs]e/i, 'Driving licence', 'identity'],
  [/insurance|बीमा|विमा/i, 'Insurance policy', 'insurance'],
  [/marksheet|mark sheet|गुणपत्रिका/i, 'Marksheet', 'education'],
  [/degree certificate/i, 'Degree certificate', 'education'],
  [/prescription|hospital|medical report/i, 'Medical record', 'medical'],
  [/bank statement/i, 'Bank statement', 'financial'],
  [/property tax|electricity bill/i, 'Property record', 'property'],
];
export function suggest(text: string) {
  const out: Partial<Metadata> = {};
  const matches = rules.filter(([pattern]) => pattern.test(text));
  if (matches.length === 1) {
    out.title = matches[0][1];
    out.category = matches[0][2];
  }
  for (const [field, pattern] of [
    ['issueDate', /(?:issued on|date of issue|issue date)\s*:?\s*(\d{2})[-/](\d{2})[-/](\d{4})/i],
    [
      'expiryDate',
      /(?:expiry date|date of expiry|valid until|valid till)\s*:?\s*(\d{2})[-/](\d{2})[-/](\d{4})/i,
    ],
  ] as const) {
    const m = pattern.exec(text);
    if (m) {
      const iso = m[3] + '-' + m[2] + '-' + m[1];
      if (Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso))
        out[field] = iso;
    }
  }
  return out;
}
export async function suggestions(blob: Blob) {
  if (!Reader) throw Error('Local OCR unavailable.');
  const bitmap = await createImageBitmap(blob);
  try {
    return suggest((await new Reader().detect(bitmap)).map((item) => item.rawValue).join(' '));
  } catch {
    throw Error('Text recognition failed. Enter details manually.');
  } finally {
    bitmap.close();
  }
}
