import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Rewrites `import { Foo, Bar as Baz } from 'lucide-react'` during `vite build`
 * to direct icon file imports (`lucide-react/dist/esm/icons/<file>.js`).
 * Avoids Rollup parsing all 1,644 unused icon modules from lucide-react's barrel file,
 * cutting production build time dramatically and preventing deployment build timeouts.
 */
function lucideDirectImportsPlugin(): Plugin {
  const exportMap = new Map<string, string>();
  let loaded = false;

  const loadExportMap = () => {
    if (loaded) return;
    loaded = true;
    const barrelPath = path.resolve(__dirname, 'node_modules/lucide-react/dist/esm/lucide-react.js');
    if (!fs.existsSync(barrelPath)) return;
    const content = fs.readFileSync(barrelPath, 'utf-8');
    const lineRegex = /export\s*\{([^}]+)\}\s*from\s*['"](\.\/[^'"]+)['"]/g;
    let match: RegExpExecArray | null;
    while ((match = lineRegex.exec(content)) !== null) {
      const specifiers = match[1].split(',');
      const relTarget = match[2].replace(/^\.\//, '');
      const pkgTarget = `lucide-react/dist/esm/${relTarget}`;
      for (const spec of specifiers) {
        const asMatch = spec.trim().match(/^default\s+as\s+([A-Za-z0-9_$]+)$/);
        if (asMatch) {
          exportMap.set(asMatch[1], pkgTarget);
        }
      }
    }
  };

  return {
    name: 'lucide-direct-imports',
    apply: 'build',
    buildStart() {
      loadExportMap();
    },
    transform(code, id) {
      if (id.includes('node_modules') || !code.includes('lucide-react')) return null;
      loadExportMap();
      if (exportMap.size === 0) return null;

      let changed = false;
      const rewritten = code.replace(
        /import\s*\{([^}]*)\}\s*from\s*['"]lucide-react['"]\s*;?/g,
        (fullMatch, specBlock: string) => {
          const specs = specBlock
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          if (specs.length === 0) return fullMatch;

          const directLines: string[] = [];
          const fallbackSpecs: string[] = [];

          for (const spec of specs) {
            const parts = spec.split(/\s+as\s+/);
            const imported = parts[0].trim();
            const local = (parts[1] || parts[0]).trim();
            const target = exportMap.get(imported);
            if (target) {
              directLines.push(`import ${local} from '${target}';`);
            } else {
              fallbackSpecs.push(spec);
            }
          }

          if (directLines.length === 0) return fullMatch;
          changed = true;
          if (fallbackSpecs.length > 0) {
            directLines.push(`import { ${fallbackSpecs.join(', ')} } from 'lucide-react';`);
          }
          return directLines.join('\n');
        }
      );

      return changed ? { code: rewritten, map: null } : null;
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), lucideDirectImportsPlugin()],
    resolve: {
      dedupe: ['react', 'react-dom', 'react-router', 'react-router-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      entries: ['index.html'],
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-router-dom',
        '@tanstack/react-query',
        'lucide-react',
        'firebase/analytics',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        'firebase/functions',
        'firebase/messaging',
        'html2canvas',
        'jspdf',
        'jspdf-autotable',
        'motion/react',
        'qrcode.react',
        'recharts',
        '@zxing/browser',
        '@zxing/library',
      ],
    },
    build: {
      sourcemap: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-')) {
              return 'vendor-charts';
            }
            if (id.includes('node_modules/jspdf') || id.includes('node_modules/html2canvas')) {
              return 'vendor-pdf';
            }
            if (id.includes('node_modules/@zxing')) {
              return 'vendor-barcode';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('node_modules/motion') || id.includes('node_modules/framer-motion')) {
              return 'vendor-motion';
            }
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/react-router') ||
              id.includes('node_modules/@tanstack/')
            ) {
              return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
