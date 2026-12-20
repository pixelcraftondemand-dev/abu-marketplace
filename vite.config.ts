import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import {defineConfig, type HtmlTagDescriptor, type Plugin} from 'vite';
import {getClerkKeys} from './server/clerkKeys.ts';
import {PAGE_META, pageUrl, type PageMeta} from './src/lib/pageMeta.ts';

/**
 * Publishes the resolved Clerk instance to the page.
 *
 * A <meta> tag (rather than a `define`) because Vite only substitutes defines in the
 * client build, not in the dev server's client modules.
 *
 * Clerk also loads clerk-js (plus its UI chunks, ~300 KB) from the instance's
 * frontend API host the moment <ClerkProvider> mounts. Opening a warm connection
 * while the browser is still parsing the page hides that DNS + TLS handshake from
 * the sign-in flow, which otherwise waits for it before the form can render.
 */
function clerkInstance(publishableKey: string): Plugin {
  const encoded = publishableKey?.trim().match(/^pk_(?:test|live)_(.+)$/)?.[1]?.replace(/\$+$/, '');
  let host: string | null = null;
  if (encoded) {
    try {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8').replace(/\$+$/, '');
      host = /^[a-z0-9.-]+$/i.test(decoded) ? decoded : null;
    } catch {
      host = null;
    }
  }

  return {
    name: 'abu-clerk-instance',
    transformIndexHtml() {
      const tags: HtmlTagDescriptor[] = [];
      if (publishableKey) {
        tags.push({ tag: 'meta', attrs: { name: 'clerk-publishable-key', content: publishableKey }, injectTo: 'head' });
      }
      if (host) {
        tags.push(
          { tag: 'link', attrs: { rel: 'preconnect', href: `https://${host}` }, injectTo: 'head-prepend' },
          { tag: 'link', attrs: { rel: 'dns-prefetch', href: `https://${host}` }, injectTo: 'head-prepend' },
        );
      }
      return tags;
    },
  };
}

/**
 * Preloads the one font file the first screen needs (Latin, every weight), so text does not
 * wait for the stylesheet to be parsed before the font request starts.
 */
function preloadFont(): Plugin {
  return {
    name: 'abu-preload-font',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const font = Object.keys(ctx.bundle ?? {}).find((name) =>
          /plus-jakarta-sans-latin-wght-normal.*\.woff2$/.test(name),
        );
        if (!font) return [];
        return [{
          tag: 'link',
          attrs: { rel: 'preload', href: `/${font}`, as: 'font', type: 'font/woff2', crossorigin: '' },
          injectTo: 'head',
        }];
      },
    },
  };
}

const escapeAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** index.html with one page's title, description and address in place of the home page's. */
function withPageMeta(html: string, page: PageMeta): string {
  const title = escapeAttr(page.title);
  const description = escapeAttr(page.description);
  const url = escapeAttr(pageUrl(page.path));
  const tags: Array<[RegExp, string]> = [
    [/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`],
    [/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${description}" />`],
    [/<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${title}" />`],
    [/<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${description}" />`],
    [/<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${url}" />`],
    [/<meta\s+name="twitter:title"[^>]*>/i, `<meta name="twitter:title" content="${title}" />`],
    [/<meta\s+name="twitter:description"[^>]*>/i, `<meta name="twitter:description" content="${description}" />`],
    [/<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${url}" />`],
  ];
  return tags.reduce((out, [pattern, tag]) => {
    if (!pattern.test(out)) throw new Error(`index.html has no tag matching ${pattern}`);
    return out.replace(pattern, tag);
  }, html);
}

/**
 * Writes a copy of index.html for every other page in PAGE_META (services.html,
 * privacy.html, delete-account.html and so on), each the same app with that page's own title,
 * description and canonical address, so search engines and link previews read the right page
 * before any JavaScript runs. vercel.json serves each file at its page's addresses.
 */
function pageCopies(): Plugin {
  let outDir = 'dist';
  return {
    name: 'abu-page-copies',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      const indexFile = path.join(outDir, 'index.html');
      if (!fs.existsSync(indexFile)) return;
      const html = fs.readFileSync(indexFile, 'utf8');
      for (const [name, page] of Object.entries(PAGE_META)) {
        if (page.path === '/') continue;
        fs.writeFileSync(path.join(outDir, `${name}.html`), withPageMeta(html, page));
      }
    },
  };
}

export default defineConfig(() => {
  // main.tsx, the CSP and token verification all read the same keys.
  const {publishableKey} = getClerkKeys();
  return {
    plugins: [react(), tailwindcss(), clerkInstance(publishableKey), preloadFont(), pageCopies()],
    resolve: {
      alias: {
        '@': import.meta.dirname,
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Explicitly configure clientPort: 443 and protocol: 'wss' for stable secure WebSocket connection behind proxy.
      hmr: process.env.DISABLE_HMR === 'true'
        ? false
        : {
            clientPort: 443,
            protocol: 'wss',
          },
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
