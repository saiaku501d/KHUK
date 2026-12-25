/**
 * Where to write to the catalog's editors: the page for rights holders and any other place that needs it. Null until the address
 * is chosen (docs/roadmap.md): the page then says so. Public, so never a personal address.
 */
export type ProjectContact = { label: string; url: string };
export const projectContact = null as ProjectContact | null;

export const rightsPath = '/rights-holders/';
