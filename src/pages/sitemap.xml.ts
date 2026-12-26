// sitemap.xml: the main pages, the corners, the published projects with the day of their last change. Empty without SITE_URL.
import type { APIRoute } from 'astro';
import rawAuthors from '../data/authors.json';
import rawChannels from '../data/channels.json';
import type { Author } from '../lib/authors';
import { publishedChannels, type Channel } from '../lib/channels';
import { cornerPath, cornersPath, livingCorners } from '../lib/corners';
import { aboutPath, rightsPath } from '../lib/project-contact';

export const GET: APIRoute = ({ site }) => {
  const pages: { path: string; changed?: string | null }[] = [
    ...['/', '/projects/', cornersPath, '/guide/', aboutPath, rightsPath].map(path => ({ path })),
    ...livingCorners(rawChannels as Channel[], rawAuthors as Author[]).map(({ corner }) => ({ path: cornerPath(corner) })),
    ...publishedChannels(rawChannels as Channel[]).map(channel => ({ path: `/projects/${channel.slug}/`, changed: channel.updatedAt })),
  ];
  const urls = site ? pages.map(({ path, changed }) => `  <url><loc>${new URL(path, site).href}</loc>${changed ? `<lastmod>${changed.slice(0, 10)}</lastmod>` : ''}</url>`) : [];
  return new Response(['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>', ''].join('\n'),
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
