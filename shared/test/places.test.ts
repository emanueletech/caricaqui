import { describe, expect, it } from 'vitest';
import { fold, indexPlaces, type Place, searchPlaces } from '../places.ts';

const PLACES: Place[] = [
  ['Roma', 'RM', 41.89, 12.48],
  ['Romano di Lombardia', 'BG', 45.52, 9.75],
  ['Bolzano', 'BZ', 46.5, 11.35, 'Bolzano - Bozen'],
  ['Cagliari', 'CA', 39.22, 9.11, 'Casteddu/Cagliari'],
  ["Sant'Agata de' Goti", 'BN', 41.09, 14.5],
  ['Fiumicino', 'RM', 41.77, 12.23],
  ['Castel Gandolfo', 'RM', 41.75, 12.65],
];
const search = (q: string) => searchPlaces(indexPlaces(PLACES), q).map((p) => p[0]);

describe('searchPlaces', () => {
  it('folds accents, case and punctuation', () => {
    expect(fold("Sant'Agata de' Goti")).toBe('sant agata de goti');
    expect(fold('Àllai')).toBe('allai');
  });

  it('puts the exact name before longer names', () => {
    expect(search('roma')).toEqual(['Roma', 'Romano di Lombardia']);
  });

  it('finds local names and words inside the name', () => {
    expect(search('bozen')).toEqual(['Bolzano']);
    expect(search('casteddu')).toEqual(['Cagliari']);
    expect(search('gandolfo')).toEqual(['Castel Gandolfo']);
    expect(search('santagata')).toEqual(["Sant'Agata de' Goti"]);
  });

  it('needs at least two letters', () => {
    expect(search('r')).toEqual([]);
  });
});
