import { describe, expect, it } from 'vitest';
import { maizeDiseaseLibrary } from './maizeDiseaseLibrary';

describe('maize disease learning library', () => {
  it('contains the existing AI classes and learning-only entries', () => {
    const aiIds = maizeDiseaseLibrary
      .filter((disease) => disease.aiStatus === 'ai')
      .map((disease) => disease.id);

    expect(aiIds).toEqual(
      expect.arrayContaining([
        'northern-leaf-blight',
        'common-rust',
        'gray-leaf-spot',
        'healthy',
      ]),
    );
    expect(maizeDiseaseLibrary.some((disease) =>
      disease.aiStatus === 'learning' && disease.id === 'maize-lethal-necrosis'
    )).toBe(true);
  });

  it('provides bilingual core content and sources', () => {
    for (const disease of maizeDiseaseLibrary) {
      expect(disease.name.en.trim().length).toBeGreaterThan(0);
      expect(disease.name.am.trim().length).toBeGreaterThan(0);
      expect(disease.symptoms.en.trim().length).toBeGreaterThan(0);
      expect(disease.symptoms.am.trim().length).toBeGreaterThan(0);
      expect(disease.sources.length).toBeGreaterThan(0);
    }
  });
});
