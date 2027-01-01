// Our own pictures for the four courses. They take the place of the first stock photos when the website starts.
const PICTURES = [
  ['ielts-reading', '/images/course-4.webp', '/images/ielts-reading.webp'],
  ['ielts-writing', '/images/course-1.webp', '/images/ielts-writing.webp'],
  ['ielts-listening', '/images/course-3.webp', '/images/ielts-listening.webp'],
  ['ielts-speaking', '/images/course-2.webp', '/images/ielts-speaking.webp'],
];

/** A picture that the owner chose in admin is never changed. */
export async function useOwnPictures(db) {
  for (const [slug, old, own] of PICTURES) await db.run('UPDATE courses SET image = ? WHERE slug = ? AND image = ?', [own, slug, old]);
}
