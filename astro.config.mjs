import { defineConfig } from 'astro/config';
import translationSources from './integrations/translation-sources.mjs';

export default defineConfig({
  site: 'https://pigassooo.github.io',
  base: '/my-blog',
  output: 'static',
  integrations: [translationSources()],
  trailingSlash: 'always',
  devToolbar: { enabled: false },
  vite: {
    server: {
      fs: {
        // Vite replaces its default deny list when this option is set.
        deny: ['**/drafts/**', '**/.wrangler/**', '.dev.vars', '.dev.vars.*', '.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**'],
      },
      watch: { ignored: ['**/drafts/**'] },
    },
  },
});
