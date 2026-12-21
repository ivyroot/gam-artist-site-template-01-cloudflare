import { localSync } from './configuration/local-sync';
import { loadSite } from './configuration/site.ts';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';
const site = loadSite();
const local = new URL(site.localOrigin || 'http://localhost:5173');
// The pinned runtime exposes scheduled dispatch through its local-only Explorer API.
process.env.X_LOCAL_EXPLORER = 'true';
export default defineConfig({
  plugins: [
    react(),
    cloudflare(),
    localSync(site),
    {
      name: 'site-title',
      transformIndexHtml(html) {
        const title = site.name
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;');
        return html.replace(/<title>.*?<\/title>/, () => `<title>${title}</title>`);
      },
    },
  ],
  server: {
    // Keep the server on loopback even when using a custom browser hostname.
    host: local.hostname === 'localhost' ? 'localhost' : '127.0.0.1',
    port: Number(local.port || 80),
    strictPort: true,
  },
  build: { sourcemap: false },
  environments: { ssr: { build: { sourcemap: true } } },
});
