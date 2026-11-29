import type { Accent } from '@/app/theme';

/** The PDF in each of the app's accents (as in styles/tokens.css). */
export interface PdfTheme {
  /** Header band, left to right: always dark enough for white text. */
  bandFrom: string;
  bandTo: string;
  /** Text on the band. */
  bandText: string;
  /** Accent fill (badges, bars) and what reads on it. */
  accent: string;
  on: string;
  /** Accent text on white paper, and the deep shade for handwriting. */
  text: string;
  title: string;
  /** Neutral greys: ink, secondary, muted, faint. */
  greys: [string, string, string, string];
}

const ZINC: PdfTheme['greys'] = ['#18181b', '#3f3f46', '#71717a', '#a1a1aa'];

export const PDF_THEMES: Record<Accent, PdfTheme> = {
  violeta: { bandFrom: '#240c5a', bandTo: '#7c3aed', bandText: '#c4b5fd', accent: '#8b5cf6', on: '#ffffff', text: '#6a2ad6', title: '#3b1678', greys: ['#1b1530', '#4a4361', '#7b7393', '#a49dbb'] },
  rojo: { bandFrom: '#3a0a14', bandTo: '#c92a37', bandText: '#ffb3b9', accent: '#e53945', on: '#ffffff', text: '#b4202e', title: '#8f182b', greys: ZINC },
  naranja: { bandFrom: '#3a1404', bandTo: '#c2410c', bandText: '#ffc49e', accent: '#ff6a1a', on: '#160800', text: '#b23c00', title: '#8f2f0c', greys: ZINC },
  volt: { bandFrom: '#0b0d04', bandTo: '#3d5700', bandText: '#cdf65a', accent: '#c3f032', on: '#0a0d00', text: '#3f5c00', title: '#10120c', greys: ZINC },
  cian: { bandFrom: '#04222b', bandTo: '#0e7490', bandText: '#b5f3fd', accent: '#22d3ee', on: '#03161b', text: '#0a6b85', title: '#0b4f63', greys: ZINC },
  fucsia: { bandFrom: '#3a0620', bandTo: '#c0135f', bandText: '#ffb5d2', accent: '#f0287a', on: '#ffffff', text: '#b8125a', title: '#8a1048', greys: ZINC },
};
