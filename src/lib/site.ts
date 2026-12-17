// The project's name: the header, the end of every page title, the first line of a link preview.
export const siteName = 'Хтивий каталог';
export const siteDescription = 'Каталог хтивого українського контенту: канали, автори та спільноти.';

/** The <title> of a page: its own title and the site's name; the home page gives the name alone. */
export const documentTitle = (title?: string) => (title ? `${title} — ${siteName}` : siteName);
