// The draft of a visitor's suggestion, kept in this browser (localStorage) until it is sent: one per project and one of a
// new project. It holds the difference from the catalog, as the suggestion itself does, so it fits the form even when
// the project has changed since. Not checked by the rules of suggestions.ts: an address may be half typed.
import { cleanText, type SuggestionChanges } from './suggestions.ts';

export type SuggestionDraft = { savedAt: string; changes: SuggestionChanges; comment: string; author: string };

/** An abandoned draft does not wait for ever: the page is of an 18+ catalog and the browser may be shared. */
export const draftDays = 30;
const prefix = 'khuk:suggestion:';

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Something to keep: a change or a comment; a signature alone is not. */
export const worthKeeping = ({ changes, comment }: Pick<SuggestionDraft, 'changes' | 'comment'>) => Object.keys(changes).length > 0 || cleanText(comment) !== '';

/** The place of one form's draft (`project`: the id, or «new»). Every call survives a storage that is full or turned off. */
export function suggestionDraft(project: string, getStorage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = () => localStorage) {
  const key = prefix + project;
  const attempt = <T>(action: (storage: ReturnType<typeof getStorage>) => T, otherwise: T): T => {
    try { return action(getStorage()); } catch { return otherwise; }
  };
  const remove = () => attempt(storage => { storage.removeItem(key); return true; }, false);
  return {
    remove,
    get: (now = new Date()): SuggestionDraft | null => {
      const draft = attempt<unknown>(storage => JSON.parse(storage.getItem(key) ?? 'null'), null);
      if (!isObject(draft) || draft.schema !== 1 || !isObject(draft.changes) || typeof draft.savedAt !== 'string') return null;
      if (!(now.getTime() - Date.parse(draft.savedAt) < draftDays * 86_400_000)) { remove(); return null; }
      const text = (value: unknown) => (typeof value === 'string' ? value : '');
      return { savedAt: draft.savedAt, changes: draft.changes as SuggestionChanges, comment: text(draft.comment), author: text(draft.author) };
    },
    put: (draft: SuggestionDraft) => attempt(storage => { storage.setItem(key, JSON.stringify({ schema: 1, ...draft })); return true; }, false),
  };
}
