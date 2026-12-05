// @ts-check
import { defineConfig } from 'astro/config';

import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

// Production URL, used for canonical links, Open Graph images and RSS. Override with the
// SITE_URL environment variable (e.g. in Cloudflare's build settings) once there's a domain.
const SITE_URL = process.env.SITE_URL || 'https://abundance-cornucopia.workers.dev';

// https://astro.build/config
export default defineConfig({
  site: SITE_URL,
  trailingSlash: 'ignore',
  integrations: [react()],

  vite: {
    plugins: [tailwindcss()]
  }
});
