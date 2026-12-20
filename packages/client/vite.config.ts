import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// BASE_PATH: Unterordner, unter dem die Seite liegt (GitHub Pages: /NTCG/). Sonst die Wurzel.
export default defineConfig({
  plugins: [react()],
  base: process.env.BASE_PATH ?? '/',
});
