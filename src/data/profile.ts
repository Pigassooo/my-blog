interface Profile {
  name: string;
  github: string;
  introduction?: string;
  email?: string;
  /** Path to a published PDF inside public/, relative to the site root. */
  resumePath?: string;
}

export const profile: Profile = {
  name: 'Orion Pigasso',
  github: 'https://github.com/Pigassooo',
};
