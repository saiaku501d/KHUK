// The palettes a visitor can choose (src/styles/palettes.css): the default, then the alternatives — a bonus, kept
// complete by tests/palettes.test.mjs but not tuned as carefully. The choice is kept in this browser (localStorage).
export const palettes = [
  { id: 'rose', label: 'Рожева', swatch: '#e0567a' },
  { id: 'amethyst', label: 'Аметист', swatch: '#8b6cf0' },
  { id: 'amber', label: 'Бурштин', swatch: '#e0a24a' },
  { id: 'honey', label: 'Насичений бурштин', swatch: '#f5a524' },
  { id: 'tangerine', label: 'Мандарин', swatch: '#ff8c1a' },
  { id: 'teal', label: 'Бірюза', swatch: '#2fb8a6' },
] as const;

export type PaletteId = typeof palettes[number]['id'];
/** The palette of the bare :root in palettes.css: what a visitor sees before choosing. */
export const defaultPalette: PaletteId = 'rose';
export const paletteKey = 'palette';
