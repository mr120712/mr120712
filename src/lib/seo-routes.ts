// @polsia:user-owned — programmatic SEO URLs for /sitemap.xml: dynamic [slug]
// pages (e.g. /champions/[slug]) that aren't in the nav menu. Edit this file,
// never src/app/sitemap.ts (framework-owned). Return one entry per page with an
// app-absolute `path` ('/...'); may be async to fetch data. Return [] if none.
//
//   export async function seoRoutes(): Promise<SeoRoute[]> {
//     const items = await getItems();
//     return items.map((i) => ({ path: `/items/${i.slug}`, priority: 0.6 }));
//   }
import type { MetadataRoute } from 'next';

/** App-absolute `path` (e.g. /items/aatrox) + optional Next sitemap fields. */
export type SeoRoute = { path: string } & Omit<MetadataRoute.Sitemap[number], 'url'>;

export async function seoRoutes(): Promise<SeoRoute[]> {
  // Le pagine dei generi (/generi/<slug>) stanno dietro il muro di login (require-login.tsx): per
  // Google sono solo un invito ad accedere (noindex), quindi non vanno nella sitemap. Se un giorno
  // diventano pubbliche, basta restituirle di nuovo (genreCatalog → /generi/<slug>).
  // Pagine pubbliche senza voce di menu: la vetrina delle radio italiane (/ascolta/radio) e la
  // musica di sottofondo (/ascolta/sottofondo, una sola voce: le sessioni sono un parametro).
  return [
    { path: '/ascolta/radio', priority: 0.8, changeFrequency: 'daily' },
    { path: '/ascolta/sottofondo', priority: 0.7, changeFrequency: 'weekly' },
  ];
}
