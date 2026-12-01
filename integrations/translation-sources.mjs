import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { annotatePage } from './translation-segments.mjs';

export default function translationSources() {
  let base;
  return {
    name: 'public-translation-sources',
    hooks: {
      'astro:config:setup'({ config, command, addMiddleware, injectRoute }) {
        base = config.base.replace(/\/$/, '');
        if (command !== 'dev') return;
        const entrypoint = fileURLToPath(new URL('./translation-dev.mjs', import.meta.url));
        addMiddleware({ entrypoint, order: 'pre' });
        injectRoute({ pattern: '/_translations/[revision].json', entrypoint, prerender: false });
      },
      async 'astro:build:done'({ dir, assets }) {
        const manifestDir = new URL('_translations/', dir);
        const pages = new Set([...assets.values()].flat().map((file) => file.href));
        for (const url of pages) {
          if (!url.endsWith('.html')) continue;
          const file = fileURLToPath(url);
          const path = relative(fileURLToPath(dir), file).split(sep).map(encodeURIComponent).join('/');
          const page = base + '/' + path.replace(/(^|\/)index\.html$/, '$1');
          const { html, manifest } = annotatePage(await readFile(file, 'utf8'), page);
          if (manifest) {
            await mkdir(manifestDir, { recursive: true });
            await writeFile(new URL(manifest.revision + '.json', manifestDir), JSON.stringify(manifest));
          }
          await writeFile(file, html);
        }
      },
    },
  };
}
