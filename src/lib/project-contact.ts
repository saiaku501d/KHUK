/**
 * Where to write to the catalog's editors: the page for rights holders and any other place that needs it. Null — there is
 * none: the page then leads to the form of edits. Public, so never a personal address.
 */
export type ProjectContact = { label: string; url: string };
export const projectContact = { label: 'Telegram: @username94848423', url: 'https://t.me/username94848423' } as ProjectContact | null;

/** Where the catalog itself is on the web: the footer and «Про каталог». The group is shared with the KKHUI catalog. */
export const projectGroup = { label: 'Група в Telegram', url: 'https://t.me/name26626' };
export const projectRepository = { label: 'GitHub', url: 'https://github.com/saiaku501d/KHUK' };

export const aboutPath = '/about/';
export const rightsPath = '/rights-holders/';
