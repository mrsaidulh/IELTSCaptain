// First values for our four courses, set when the website starts. What the owner saves in admin is never changed.
const PICTURES = [
  ['ielts-reading', '/images/course-4.webp', '/images/ielts-reading.webp'],
  ['ielts-writing', '/images/course-1.webp', '/images/ielts-writing.webp'],
  ['ielts-listening', '/images/course-3.webp', '/images/ielts-listening.webp'],
  ['ielts-speaking', '/images/course-2.webp', '/images/ielts-speaking.webp'],
];

/** Our own pictures take the place of the first stock photos. */
export async function useOwnPictures(db) {
  for (const [slug, old, own] of PICTURES) await db.run('UPDATE courses SET image = ? WHERE slug = ? AND image = ?', [own, slug, old]);
}

/** The price before the discount. It is NULL only until it was set once, here or in admin (0 hides it). */
export async function setRegularPrices(db) {
  for (const [slug] of PICTURES) await db.run('UPDATE courses SET regular_price = 3500 WHERE slug = ? AND price = 2999 AND regular_price IS NULL', [slug]);
}
