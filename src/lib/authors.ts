/**
 * Authors: the people, groups and studios behind the projects (docs/authors-and-projects.md). An author is optional:
 * one is made when a person has several projects, resources shared by them (Patreon, a link hub, a personal account)
 * or a developer page in KKHUI. Authors have no pages of their own: they are named on the pages of their projects (authorship),
 * with their resources and the texts of these (withAuthorResources); the catalog's filter «Автор» shows all the projects of one.
 */
import { channelFacets, type Channel, type ChannelLink, type SourceDescription } from './channels.ts';
import { sortLinks } from './platforms.ts';

export const authorTypes = { person: 'Людина', group: 'Група', studio: 'Студія' } as const;
export type AuthorType = keyof typeof authorTypes;

export type Author = {
  /** «au-» and eight hex digits, made when the author is added. */
  id: string;
  slug: string;
  name: string;
  /** Other names the author is known by (a Latin spelling, an old name). */
  aliases: string[];
  type: AuthorType;
  /** The author's own resources, shared by the projects: personal accounts, link hubs, Patreon and the like. */
  links: ChannelLink[];
  description: string | null;
  sourceDescriptions: SourceDescription[];
  /** An image address (https) or null. */
  avatar: string | null;
  /** The slug of the developer's page in KKHUI: `npm run sync:kkhui` brings the resources the author lacks. */
  kkhuiDeveloper: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

/** The projects of an author, by name. */
export function authorProjects<T extends { authorIds: string[]; name: string }>(author: Pick<Author, 'id'>, projects: readonly T[]) {
  return projects.filter(project => project.authorIds.includes(author.id)).toSorted((a, b) => a.name.localeCompare(b.name, 'uk'));
}

/**
 * A project as its page shows it: with all the resources of its authors, whether or not anything explicit is there. For
 * showing and finding only (the page, the search, the filter by platform): its audience, activity and corners are
 * worked out from its own links, and the data keeps an address in one place.
 */
export function withAuthorResources<T extends Pick<Channel, 'authorIds' | 'links' | 'sourceDescriptions'>>(channel: T, authors: readonly Pick<Author, 'id' | 'links' | 'sourceDescriptions'>[]): T {
  const own = authors.filter(author => channel.authorIds.includes(author.id) && author.links.length);
  if (!own.length) return channel;
  return {
    ...channel,
    links: sortLinks([...channel.links, ...own.flatMap(author => author.links)]),
    sourceDescriptions: [...channel.sourceDescriptions, ...own.flatMap(author => author.sourceDescriptions)],
  };
}

/** The names of the project's authors, in the order of the project. */
export const authorNames = (channel: Pick<Channel, 'authorIds'>, authors: readonly Pick<Author, 'id' | 'name'>[]) =>
  channel.authorIds.flatMap(id => authors.find(author => author.id === id)?.name ?? []);

/**
 * The authors as the project's page names them, each with the number of their projects among the given ones. One of this project
 * only, called as the project is, says nothing new and is left out.
 */
export function authorship(channel: Pick<Channel, 'authorIds' | 'name' | 'aliases'>, authors: readonly Pick<Author, 'id' | 'name' | 'aliases'>[], projects: readonly Pick<Channel, 'authorIds'>[]) {
  const plain = (name: string) => name.trim().toLocaleLowerCase('uk');
  const own = new Set([channel.name, ...(channel.aliases ?? [])].map(plain));
  return channel.authorIds.flatMap(id => authors.find(author => author.id === id) ?? [])
    .map(author => ({ author, count: projects.filter(project => project.authorIds.includes(author.id)).length }))
    .filter(({ author, count }) => count > 1 || ![author.name, ...author.aliases].some(name => own.has(plain(name))))
    .map(({ author, count }) => ({ name: author.name, count }));
}

/** The values of the filters for a project in a list: the platforms are those its page shows. */
export const projectFacets = (channel: Channel, authors: readonly Author[]) => ({
  ...channelFacets(channel),
  platform: channelFacets(withAuthorResources(channel, authors)).platform,
  author: authorNames(channel, authors),
});

/** KKHUI, the catalog of games next to this one. */
export const kkhuiSite = 'https://khtyva-ihroteka.saik0.workers.dev';

/** The pages of the project's authors in KKHUI, which are not kept among its links: the authors' `kkhuiDeveloper` tells them. */
export const kkhuiPagesOf = (channel: { authorIds: string[]; links: { url: string }[] }, authors: readonly Pick<Author, 'id' | 'kkhuiDeveloper'>[]) =>
  authors.filter(author => author.kkhuiDeveloper && channel.authorIds.includes(author.id))
    .map(author => ({ name: 'Хтива ігротека', url: `${kkhuiSite}/developers/${author.kkhuiDeveloper}/` }))
    .filter(page => !channel.links.some(link => link.url === page.url));
