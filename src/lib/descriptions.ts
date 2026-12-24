// Descriptions of a channel, as in the KKHUI catalog: the catalog's own text and texts copied from the channel's own
// resources, shown as tabs (DescriptionTabs.astro). Also used by the validator and the local panel.
import type { Channel, ChannelLink, DescriptionLanguage } from './channels.ts';
import { platformName } from './platforms.ts';

/** Longest text of one description, in characters. */
export const descriptionLimit = 8000;

export const descriptionLanguages: Record<DescriptionLanguage, string> = {
  uk: 'Українська',
  en: 'Англійська',
  ru: 'Російська',
  other: 'Інша',
};

// Common Russian words without the letters ы, э, ъ, ё (Ukrainian has none of them in this form).
const russianWords = new Set(['что', 'чтобы', 'как', 'только', 'когда', 'сейчас', 'здесь', 'нет', 'или', 'пишите', 'создан', 'создано']);

/**
 * A guess at the language of a text: «uk», «ru», «en», «other», or '' when it gives no reliable hint. Addresses and
 * @names are left out (their Latin letters say nothing about the text). Cyrillic with Russian letters (ы, э, ъ, ё) or
 * common Russian words is Russian; any other Cyrillic is taken for Ukrainian, the language of the catalog, and so is
 * a text that is partly Ukrainian and partly English (a line and its translation).
 */
export function detectLanguage(text: string): DescriptionLanguage | '' {
  const plain = String(text ?? '')
    .replace(/(?:https?:\/\/|www\.|t\.me\/)\S+|[\w.-]+\.(?:com|net|org|app|co|me|io|ua|art)\S*|@[\w.]+|#\w+/gi, ' ');
  const letters = plain.match(/\p{L}/gu) ?? [];
  if (letters.length < 3) return '';
  const count = (pattern: RegExp) => letters.filter(letter => pattern.test(letter)).length;
  const cyrillic = count(/\p{Script=Cyrillic}/u);
  const latin = count(/\p{Script=Latin}/u);
  const ukrainian = count(/[іїєґІЇЄҐ]/u);
  if (cyrillic > 0 && (cyrillic >= latin || (ukrainian > 0 && cyrillic >= letters.length * 0.3))) {
    const words = plain.toLocaleLowerCase('ru').match(/\p{Script=Cyrillic}+/gu) ?? [];
    const russian = count(/[ыэъёЫЭЪЁ]/u) + words.filter(word => russianWords.has(word)).length;
    return russian > ukrainian ? 'ru' : 'uk';
  }
  return latin > 0 ? 'en' : 'other';
}

export type DescriptionBlock = { type: 'p'; text: string } | { type: 'ul' | 'ol'; items: string[] };

// Descriptions come with every kind of list marker (-, *, •, ►…); two or more such lines in a row become one list
// with the site's own markers. An em dash «—» is not a marker: in Ukrainian it opens direct speech.
const bullet = /^\s*[-*•·▪●◦►▸‣⁃]\s*(?=\S)(.*)$/u;
const numbered = /^\s*\d{1,3}[.)]\s+(\S.*)$/u;
type Line = { kind: 'ul' | 'ol' | 'text' | 'blank'; text: string };

function classify(line: string): Line {
  if (!line.trim()) return { kind: 'blank', text: '' };
  const listed = numbered.exec(line);
  if (listed) return { kind: 'ol', text: listed[1].trim() };
  const marked = bullet.exec(line);
  // «-Text» without a space is a marker too, but not a negative number.
  if (marked && !/^\s*-\d/.test(line)) return { kind: 'ul', text: marked[1].trim() };
  return { kind: 'text', text: line.trim() };
}

/** A description as blocks for the page: paragraphs and lists (from the KKHUI catalog). */
export function descriptionBlocks(text: string): DescriptionBlock[] {
  const raw = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const lines = raw.map(classify);
  const blocks: DescriptionBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'p', text: paragraph.join('\n') });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.kind === 'blank') { flush(); continue; }
    if (line.kind === 'ul' || line.kind === 'ol') {
      // A list needs two items; blank lines between its items do not end it.
      const items = [line.text];
      let j = i + 1;
      for (; j < lines.length; j++) {
        if (lines[j].kind === line.kind) items.push(lines[j].text);
        else if (lines[j].kind !== 'blank' || lines.slice(j).find(next => next.kind !== 'blank')?.kind !== line.kind) break;
      }
      if (items.length >= 2) {
        flush();
        blocks.push({ type: line.kind, items });
        i = j - 1;
        continue;
      }
    }
    // A single marked line stays as written, inside its paragraph.
    paragraph.push(raw[i].trim());
  }
  flush();
  return blocks;
}

/** The beginning of a description for a card: whole sentences of its first paragraph, as many as fit (the first one always). */
export function shortText(text: string | null | undefined, limit = 220) {
  const [first, ...rest] = (text ?? '').trim().split('\n')[0].split(/(?<=[.!?…])\s+(?=[\p{Lu}«])/u);
  let result = first.trim();
  for (const sentence of rest) {
    if (`${result} ${sentence}`.length > limit) break;
    result += ` ${sentence}`;
  }
  return result;
}

export type DescriptionTab = {
  id: string;
  /** The catalog's own text has none; a source tab has its link (platform, address). */
  link?: ChannelLink;
  /** The tab's name: «Опис каталогу», or the link's label or platform. */
  label: string;
  language: DescriptionLanguage;
  text: string;
  observedOn?: string;
};

/**
 * The tabs of a channel's page: the catalog's own text, then the sources in the order of the links; Russian texts are
 * left out. The first tab in Ukrainian goes first, so the page opens on a text the reader understands.
 */
export function descriptionTabs(channel: Pick<Channel, 'description' | 'sourceDescriptions' | 'links'>): DescriptionTab[] {
  const own: DescriptionTab[] = channel.description?.trim()
    ? [{ id: 'catalog', label: 'Опис каталогу', language: 'uk', text: channel.description.trim() }] : [];
  const sources = (channel.sourceDescriptions ?? [])
    .filter(source => source.language !== 'ru' && source.text.trim())
    .map(source => ({ source, index: channel.links.findIndex(link => link.url === source.url) }))
    .filter(({ index }) => index >= 0)
    .sort((a, b) => a.index - b.index)
    .map(({ source, index }, n): DescriptionTab => {
      const link = channel.links[index];
      return {
        id: `source-${n + 1}`, link, label: link.label || platformName(link.platform), language: source.language,
        text: source.text.trim(), observedOn: source.observedOn,
      };
    });
  const tabs = [...own, ...sources];
  const first = tabs.findIndex(tab => tab.language === 'uk');
  return first > 0 ? [tabs[first], ...tabs.filter((_, i) => i !== first)] : tabs;
}
