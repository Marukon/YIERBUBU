import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist/frontend',
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          const path = id.replace(/\\/g, '/');
          if (path.endsWith('/src/switchPoses.ts')) return 'handoff';
          if (path.endsWith('/src/nuzzleFrames.ts') || path.endsWith('/src/cheekKissFrames.ts')) return 'pair-frames';
        },
      },
      input: ['index.html', 'settings.html', 'pet-menu.html', 'update.html'],
    },
  },
  server: {
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**', '**/KuroCat/**', '**/study/**'],
    },
  },
});
