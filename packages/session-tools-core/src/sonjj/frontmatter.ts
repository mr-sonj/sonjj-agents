/** Frontmatter of files that come with a folder (AGENTS.md, SKILL.md), which may be someone else's. */

import matter from 'gray-matter';

function refuse(): never {
  throw new Error('Frontmatter must be YAML');
}

/**
 * gray-matter without its JavaScript engine: `---js` makes it run the block as code. Options given also
 * keep it from serving a cached half-parsed result after an error. Throws on frontmatter it cannot read.
 */
export function parseFrontmatter(text: string): { data: Record<string, any>; content: string } {
  return matter(text, { engines: { js: refuse, javascript: refuse } });
}
