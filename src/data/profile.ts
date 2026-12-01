import { authorName, englishName } from './author-name.mjs';

interface Profile {
  name: string;
  nameEn: string;
  github: string;
  introduction?: string;
  email?: string;
  /** Path to a published PDF inside public/, relative to the site root. */
  resumePath?: string;
}

export const profile: Profile = {
  name: authorName,
  nameEn: englishName,
  github: 'https://github.com/Pigassooo',
};
