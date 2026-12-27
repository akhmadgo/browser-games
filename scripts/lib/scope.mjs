import { isSlug } from './rules.mjs';
import { short } from './text.mjs';

/**
 * What a change touches. `before(slug)` and `after(slug)` give author.github, or null when the listing is absent.
 * `slugs` holds only changed listings that still exist. `author` is the person who opened the pull request, if any.
 */
export function scopeOf({ files, author, before, after }) {
  const outside = files.filter((f) => !/^games\/[^/]+\/[^/]+$/.test(f));
  const touched = [...new Set(files.filter((f) => /^games\/[^/]+\//.test(f)).map((f) => f.split('/')[1]))];
  const valid = touched.filter(isSlug);
  const notices = [];
  const some = (names) => `${names.slice(0, 10).map((n) => short(n, 80)).join(', ')}${names.length > 10 ? ' and more' : ''}`;
  if (outside.length) {
    notices.push(`This changes ${outside.length} ${outside.length === 1 ? 'file' : 'files'} outside the listings: ${some(outside)}.`);
    // Any file that is not a document can end up in the site, the checks or the tests. Coding agents follow AGENTS.md.
    if (outside.some((f) => !/\.md$|^LICENSE$/.test(f) || /(^|\/)AGENTS\.md$/i.test(f))) notices.push('It changes more than listings and documents. This can change the site or what the checks do, so a green result is not enough. Read the change.');
  }
  const odd = touched.filter((slug) => !isSlug(slug));
  if (odd.length) notices.push(`These folders in games/ do not have a valid name: ${some(odd)}. Read what is in them.`);
  if (touched.length > 1) notices.push(`This touches ${touched.length} listings: ${some(touched)}.`);
  if (author) {
    const same = (name) => name?.toLowerCase() === author.toLowerCase();
    for (const slug of valid) {
      const old = before(slug);
      const now = after(slug);
      if (old && !same(old)) notices.push(`${slug} belongs to ${old}, but ${author} opened this pull request.`);
      else if (now && !same(now)) notices.push(`${slug} names ${now} as the author, but ${author} opened this pull request.`);
      if (old && now === null) notices.push(`This removes ${slug}.`);
    }
  }
  return { slugs: valid.filter((slug) => after(slug) !== null), notices };
}
