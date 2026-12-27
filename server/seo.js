// The information about each page that Google and Facebook read before any script runs.
import { BRAND, FACEBOOK, PAGES, PRIVATE } from '../client/src/pageInfo.js';

const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const short = (text) => {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length <= 160 ? s : `${s.slice(0, 157).replace(/\s+\S*$/, '')}...`;
};

export function createSeo(db, env) {
  // One main address, also when the page is opened with www
  const SITE = (env.SITE_URL || 'https://ieltscaptain.com').replace(/\/+$/, '');
  const link = (path) => (/^https:\/\//.test(path) ? path : `${SITE}${path}`);
  const school = { '@type': 'EducationalOrganization', '@id': `${SITE}/#school`, name: BRAND, url: `${SITE}/`, logo: `${SITE}/favicon.png`, sameAs: [FACEBOOK] };

  /** { status, title, description, path, image, data, hidden } for one address */
  async function info(raw) {
    const path = raw.replace(/\/+$/, '') || '/';
    if (Object.hasOwn(PAGES, path)) {
      const [title, description] = PAGES[path];
      // The name above the title in Google comes from here
      const data = path === '/' ? { '@context': 'https://schema.org', '@graph': [
        { '@type': 'WebSite', '@id': `${SITE}/#website`, name: BRAND, alternateName: ['IELTSCaptain', 'ieltscaptain.com'], url: `${SITE}/`, publisher: { '@id': school['@id'] } }, school] } : null;
      return { status: 200, title, description, path, data };
    }
    const hidden = (title, status = 200) => ({ status, title, description: PAGES['/'][1], path, hidden: true });
    if (Object.hasOwn(PRIVATE, path)) return hidden(PRIVATE[path]);
    if (/^\/(admin|checkout|offer|receipt)\/[^/]/.test(path)) return hidden(BRAND);
    const [, kind, slug] = path.match(/^\/(courses|blogs)\/([^/]+)$/) || [];
    let name = '';
    try { name = decodeURIComponent(slug || ''); } catch { /* not a real address */ }
    if (kind === 'courses' && name) {
      const c = await db.get('SELECT title, summary, description, image, published FROM courses WHERE slug = ?', [name]);
      // A hidden course still opens for the students who paid
      if (c && !c.published) return hidden(`${c.title} | ${BRAND}`);
      if (c) {
        const description = short(c.summary || c.description) || PAGES['/courses'][1];
        return { status: 200, title: `${c.title} | ${BRAND}`, description, path, image: c.image,
          data: { '@context': 'https://schema.org', '@type': 'Course', name: c.title, description, url: link(path), provider: school } };
      }
    }
    if (kind === 'blogs' && name) {
      const p = await db.get('SELECT title, summary, body, image FROM posts WHERE slug = ? AND published = 1', [name]);
      if (p) return { status: 200, title: `${p.title} | ${BRAND}`, description: short(p.summary || p.body), path, image: p.image };
    }
    return hidden(`Page not found | ${BRAND}`, 404);
  }

  function fill(html, p) {
    const tags = [
      p.hidden ? '<meta name="robots" content="noindex" />' : `<link rel="canonical" href="${escape(link(p.path))}" />`,
      ...Object.entries({ site_name: BRAND, type: 'website', title: p.title, description: p.description, url: link(p.path), image: link(p.image || '/images/hero.webp') })
        .map(([k, v]) => `<meta property="og:${k}" content="${escape(v)}" />`),
      p.data && `<script type="application/ld+json">${JSON.stringify(p.data).replace(/</g, '\\u003c')}</script>`,
    ].filter(Boolean);
    return html
      .replace(/<title>[^<]*<\/title>/, () => `<title>${escape(p.title)}</title>`)
      .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${escape(p.description)}" />`)
      .replace('</head>', () => `  ${tags.join('\n    ')}\n  </head>`);
  }

  return {
    info, fill,
    /** The main address for a page that was opened with www, so Google sees one website and not two */
    mainAddress: (host, url) => (host === `www.${new URL(SITE).hostname}` ? `${SITE}${url}` : null),
    robots: () => `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`,
    async sitemap() {
      const courses = await db.all('SELECT slug FROM courses WHERE published = 1 ORDER BY id');
      const posts = await db.all('SELECT slug FROM posts WHERE published = 1 ORDER BY id');
      const paths = [...Object.keys(PAGES), ...courses.map((c) => `/courses/${c.slug}`), ...posts.map((p) => `/blogs/${p.slug}`)];
      return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `  <url><loc>${escape(link(p))}</loc></url>`).join('\n')}\n</urlset>\n`;
    },
  };
}
