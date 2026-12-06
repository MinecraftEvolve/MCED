import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { readFileSync } from 'fs';

const pkg = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'));

// Strict CSP for production builds only (dev needs inline scripts for React Fast Refresh and HMR).
const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: https:",
  "connect-src 'self' https://api.modrinth.com https://api.curseforge.com https://api.github.com https://raw.githubusercontent.com https://github.com https://cdn.jsdelivr.net",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "font-src 'self' data: https:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ') + ';';

const strictCspPlugin = () => ({
  name: 'mced-strict-csp',
  apply: 'build' as const,
  transformIndexHtml(html: string) {
    return html.replace(
      /(<meta http-equiv="Content-Security-Policy" content=")[^"]*(")/,
      `$1${PROD_CSP}$2`
    );
  },
});

export default defineConfig({
  plugins: [react(), strictCspPlugin()],
  base: process.env.NODE_ENV === 'production' ? './' : '/',
  define: {
    global: 'globalThis',
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src/renderer'),
    },
  },
  build: {
    outDir: 'dist/renderer',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          'monaco-editor': ['@monaco-editor/react', 'monaco-editor'],
          'recipe-editors': [
            './src/renderer/components/KubeJS/RecipeEditor/CraftingShapedEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CraftingShapelessEditor',
            './src/renderer/components/KubeJS/RecipeEditor/SmeltingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/BlastingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/SmokingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CampfireCookingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/StonecuttingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/SmithingEditor',
          ],
          'create-editors': [
            './src/renderer/components/KubeJS/RecipeEditor/CreateCrushingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CreateMixingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CreatePressingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CreateCuttingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CreateMillingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CreateDeployingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CreateFillingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CreateEmptyingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CreateCompactingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CreateMechanicalCraftingEditor',
            './src/renderer/components/KubeJS/RecipeEditor/CreateSequencedAssemblyEditor',
          ],
          'vendor': ['react', 'react-dom', 'react-window', 'zustand', 'framer-motion'],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  optimizeDeps: {
    exclude: ['electron'],
  },
});
