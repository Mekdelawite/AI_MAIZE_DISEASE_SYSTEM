type AdminDivision = {
  id: string;
  name_en: string;
  name_local?: string | null;
  parent_id?: string | null;
};

import { apiRequest } from './api';

export type WoredaOption = { value: string; label: string };
export type GeographyOption = { id: string; value: string; label: string; parent_id?: string };
export type LocationRegion = { id: string; name_en: string; name_local?: string | null };

const geographyRequests = new Map<string, Promise<AdminDivision[]>>();

// Open Admin Data's woreda names are mostly written in Latin characters, even
// in its `name_local` field. Provide a readable Amharic-script rendering for
// those names while retaining the canonical English value for account storage.
const FIDEL_ROWS: Record<string, string[]> = {
  h: ['ሀ','ሁ','ሂ','ሃ','ሄ','ህ','ሆ'], l: ['ለ','ሉ','ሊ','ላ','ሌ','ል','ሎ'],
  m: ['መ','ሙ','ሚ','ማ','ሜ','ም','ሞ'], s: ['ሰ','ሱ','ሲ','ሳ','ሴ','ስ','ሶ'],
  r: ['ረ','ሩ','ሪ','ራ','ሬ','ር','ሮ'], q: ['ቀ','ቁ','ቂ','ቃ','ቄ','ቅ','ቆ'],
  b: ['በ','ቡ','ቢ','ባ','ቤ','ብ','ቦ'], t: ['ተ','ቱ','ቲ','ታ','ቴ','ት','ቶ'],
  c: ['ቸ','ቹ','ቺ','ቻ','ቼ','ች','ቾ'], n: ['ነ','ኑ','ኒ','ና','ኔ','ን','ኖ'],
  k: ['ከ','ኩ','ኪ','ካ','ኬ','ክ','ኮ'], w: ['ወ','ዉ','ዊ','ዋ','ዌ','ው','ዎ'],
  z: ['ዘ','ዙ','ዚ','ዛ','ዜ','ዝ','ዞ'], y: ['የ','ዩ','ዪ','ያ','ዬ','ይ','ዮ'],
  d: ['ደ','ዱ','ዲ','ዳ','ዴ','ድ','ዶ'], j: ['ጀ','ጁ','ጂ','ጃ','ጄ','ጅ','ጆ'],
  g: ['ገ','ጉ','ጊ','ጋ','ጌ','ግ','ጎ'], x: ['ጠ','ጡ','ጢ','ጣ','ጤ','ጥ','ጦ'],
  C: ['ጨ','ጩ','ጪ','ጫ','ጬ','ጭ','ጮ'], T: ['ጸ','ጹ','ጺ','ጻ','ጼ','ጽ','ጾ'],
  f: ['ፈ','ፉ','ፊ','ፋ','ፌ','ፍ','ፎ'], p: ['ፐ','ፑ','ፒ','ፓ','ፔ','ፕ','ፖ'],
  v: ['ቨ','ቩ','ቪ','ቫ','ቬ','ቭ','ቮ'],
};
const VOWEL_INDEX: Record<string, number> = { a: 0, u: 1, i: 2, o: 6, e: 4 };
function toAmharicScript(name: string): string {
  if (/[\u1200-\u137F]/.test(name)) return name;
  const text = name.toLowerCase();
  const digraphs: Record<string, string> = { sh: 's', ch: 'c', ny: 'n', ts: 'T', kh: 'h', zh: 'z' };
  let result = '';
  for (let i = 0; i < text.length;) {
    const pair = text.slice(i, i + 2);
    if (digraphs[pair]) { result += FIDEL_ROWS[digraphs[pair]][0]; i += 2; continue; }
    const char = text[i];
    if (char === ' ') { result += ' '; i += 1; continue; }
    if (/[aeiou]/.test(char)) { if (char === 'a' && !result.trim()) result += 'አ'; i += 1; continue; }
    const row = FIDEL_ROWS[char === 't' ? 't' : char === 'c' ? 'c' : char];
    if (!row) { i += 1; continue; }
    const next = text[i + 1];
    if (next === char) {
      const vowelAfterDouble = text[i + 2];
      result += row[VOWEL_INDEX[vowelAfterDouble] ?? 5];
      i += 2;
      if (/[aeiou]/.test(vowelAfterDouble || '')) i += 1;
      continue;
    }
    result += row[VOWEL_INDEX[next] ?? 5];
    i += 1;
    if (/[aeiou]/.test(next || '')) i += 1;
  }
  return result || name;
}

export const locationService = {
  async getDatabaseLevel(level: 'regions' | 'zones' | 'woredas' | 'kebeles', parentId?: string): Promise<AdminDivision[]> {
    if (level !== 'regions' && !parentId) throw new Error(`A parent ID is required to load ${level}.`);
    const key = `${level}:${parentId ?? ''}`;
    let request = geographyRequests.get(key);
    if (!request) {
      request = apiRequest<AdminDivision[]>('/api/auth/geography', {
        method: 'GET',
        params: { level, parent_id: parentId },
        skipAuth: true,
      }).then((items) => {
        if (!Array.isArray(items) || items.some((item) => !item || typeof item.id !== 'string' || typeof item.name_en !== 'string')) {
          throw new Error('The geography service returned an unexpected response.');
        }
        return items;
      }).catch((error: unknown) => {
        geographyRequests.delete(key);
        throw error;
      });
      geographyRequests.set(key, request);
    }
    return request;
  },
  clearCache() {
    geographyRequests.clear();
  },
  toOptions(items: AdminDivision[], language: 'en' | 'am', transliterate = false): GeographyOption[] {
    return items.map((item) => {
      const value = item.name_en.trim();
      const localName = item.name_local?.trim() || '';
      const label = language !== 'am'
        ? value
        : localName && /[\u1200-\u137F]/.test(localName)
          ? localName
          : transliterate
            ? `${toAmharicScript(value)} (${value})`
            : value;
      return { id: item.id, value, label, ...(item.parent_id ? { parent_id: item.parent_id } : {}) };
    }).filter((item) => item.id && item.value).sort((a, b) => a.label.localeCompare(b.label));
  },
  async getRegions(language: 'en' | 'am' = 'en'): Promise<GeographyOption[]> {
    return this.toOptions(await this.getDatabaseLevel('regions'), language);
  },
  async getZones(regionId: string, language: 'en' | 'am' = 'en'): Promise<GeographyOption[]> {
    return this.toOptions(await this.getDatabaseLevel('zones', regionId), language);
  },
  async getWoredas(zoneId: string, language: 'en' | 'am' = 'en'): Promise<GeographyOption[]> {
    return this.toOptions(await this.getDatabaseLevel('woredas', zoneId), language, true);
  },
  async getKebeles(woredaId: string, language: 'en' | 'am' = 'en'): Promise<GeographyOption[]> {
    return this.toOptions(await this.getDatabaseLevel('kebeles', woredaId), language, true);
  },
};
