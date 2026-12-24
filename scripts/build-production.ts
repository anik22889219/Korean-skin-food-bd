import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import esbuild from 'esbuild';
import { compile as compileTailwind } from '@tailwindcss/node';
import { Scanner as TailwindScanner } from '@tailwindcss/oxide';

dotenv.config();

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

function hashBuffer(content: string | Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 8);
}

function collectViteEnv(): Record<string, string | boolean> {
  const env: Record<string, string | boolean> = {
    MODE: 'production',
    BASE_URL: '/',
    PROD: true,
    DEV: false,
    SSR: false,
  };
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith('VITE_') && typeof value === 'string') {
      env[key] = value;
    }
  }
  return env;
}

async function buildTailwindCss(): Promise<{ fileName: string; bytes: number }> {
  const cssEntryPath = path.join(ROOT_DIR, 'src', 'index.css');
  const cssSource = fs.readFileSync(cssEntryPath, 'utf-8');

  const compiler = await compileTailwind(cssSource, {
    base: path.dirname(cssEntryPath),
    onDependency: () => {},
  });

  const scanner = new TailwindScanner({
    sources: [
      { base: path.join(ROOT_DIR, 'src'), pattern: '**/*', negated: false },
      { base: ROOT_DIR, pattern: 'index.html', negated: false },
    ],
  });

  const candidates = scanner.scan();
  const builtCss = compiler.build(candidates);
  const minified = await esbuild.transform(builtCss, {
    loader: 'css',
    minify: true,
    target: ['chrome87', 'firefox78', 'safari14', 'edge88'],
  });

  const fileName = `index-${hashBuffer(minified.code)}.css`;
  fs.writeFileSync(path.join(ASSETS_DIR, fileName), minified.code, 'utf-8');
  return { fileName, bytes: Buffer.byteLength(minified.code, 'utf-8') };
}

async function buildClientBundle(): Promise<{
  entryJsRelPath: string;
  extraCssRelPaths: string[];
}> {
  const viteEnv = collectViteEnv();
  const serializedEnv = JSON.stringify(viteEnv);
  const srcIndexCssPath = path.resolve(ROOT_DIR, 'src', 'index.css');

  const result = await esbuild.build({
    entryPoints: { main: path.join(ROOT_DIR, 'src', 'main.tsx') },
    bundle: true,
    format: 'esm',
    splitting: true,
    minify: true,
    sourcemap: false,
    treeShaking: true,
    jsx: 'automatic',
    target: ['es2020', 'chrome87', 'firefox78', 'safari14', 'edge88'],
    outdir: ASSETS_DIR,
    publicPath: '/assets',
    entryNames: '[name]-[hash]',
    chunkNames: '[name]-[hash]',
    assetNames: '[name]-[hash]',
    metafile: true,
    alias: {
      '@': ROOT_DIR,
    },
    loader: {
      '.png': 'file',
      '.jpg': 'file',
      '.jpeg': 'file',
      '.webp': 'file',
      '.svg': 'file',
      '.gif': 'file',
      '.woff': 'file',
      '.woff2': 'file',
    },
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.env': serializedEnv,
    },
    plugins: [
      {
        name: 'strip-main-tailwind-css-import',
        setup(build) {
          build.onResolve({ filter: /index\.css$/ }, (args) => {
            const resolved = path.resolve(args.resolveDir, args.path);
            if (resolved === srcIndexCssPath) {
              return { path: resolved, namespace: 'tailwind-css-virtual' };
            }
            return null;
          });
          build.onLoad({ filter: /.*/, namespace: 'tailwind-css-virtual' }, () => ({
            contents: '',
            loader: 'js',
          }));
        },
      },
      {
        name: 'normalize-ts-import-meta-env',
        setup(build) {
          build.onLoad({ filter: /[\\/]src[\\/].*\.(ts|tsx)$/ }, async (args) => {
            const raw = await fs.promises.readFile(args.path, 'utf-8');
            if (!raw.includes('import.meta')) return null;
            const rewritten = raw
              .replace(/\(import\.meta\s+as\s+any\)\s*\?\.\s*env/g, 'import.meta.env')
              .replace(/\(import\.meta\s+as\s+any\)\s*\.\s*env/g, 'import.meta.env');
            return {
              contents: rewritten,
              loader: args.path.endsWith('.tsx') ? 'tsx' : 'ts',
              resolveDir: path.dirname(args.path),
            };
          });
        },
      },
    ],
  });

  const outputs = result.metafile?.outputs || {};
  let entryJsRelPath = '';
  const extraCssRelPaths: string[] = [];

  for (const [outFile, meta] of Object.entries(outputs)) {
    const absOut = path.resolve(ROOT_DIR, outFile);
    const relFromDist = '/' + path.relative(DIST_DIR, absOut).split(path.sep).join('/');
    const entryNorm = (meta.entryPoint || '').replace(/\\/g, '/');
    if (
      (entryNorm === 'src/main.tsx' || entryNorm.endsWith('/src/main.tsx')) &&
      outFile.endsWith('.js')
    ) {
      entryJsRelPath = relFromDist;
    } else if (outFile.endsWith('.css')) {
      extraCssRelPaths.push(relFromDist);
    }
  }

  if (!entryJsRelPath) {
    throw new Error('Failed to resolve compiled client entry bundle from esbuild metafile.');
  }

  return { entryJsRelPath, extraCssRelPaths };
}

function writeDistHtml(
  tailwindCssFile: string,
  entryJsRelPath: string,
  extraCssRelPaths: string[]
): void {
  const indexHtmlPath = path.join(ROOT_DIR, 'index.html');
  const rawHtml = fs.readFileSync(indexHtmlPath, 'utf-8');

  const cssLinks = [
    `<link rel="stylesheet" crossorigin href="/assets/${tailwindCssFile}" />`,
    ...extraCssRelPaths.map((href) => `<link rel="stylesheet" crossorigin href="${href}" />`),
  ].join('\n    ');

  let builtHtml = rawHtml.replace(
    /<script\s+type=["']module["']\s+src=["']\/src\/main\.tsx["']\s*><\/script>/i,
    `<script type="module" crossorigin src="${entryJsRelPath}"></script>`
  );

  if (builtHtml.includes('</head>')) {
    builtHtml = builtHtml.replace('</head>', `    ${cssLinks}\n  </head>`);
  }

  fs.writeFileSync(path.join(DIST_DIR, 'index.html'), builtHtml, 'utf-8');
}

async function buildServerBundle(): Promise<void> {
  await esbuild.build({
    entryPoints: [path.join(ROOT_DIR, 'server.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    outfile: path.join(DIST_DIR, 'server.cjs'),
    logLevel: 'error',
  });
}

async function main() {
  const t0 = Date.now();

  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  if (fs.existsSync(PUBLIC_DIR)) {
    fs.cpSync(PUBLIC_DIR, DIST_DIR, { recursive: true });
  }

  const [cssOut, clientOut] = await Promise.all([
    buildTailwindCss(),
    buildClientBundle(),
    buildServerBundle(),
  ]);

  writeDistHtml(cssOut.fileName, clientOut.entryJsRelPath, clientOut.extraCssRelPaths);

  const elapsedMs = Date.now() - t0;
  console.log(
    `[Build] Production bundle built in ${(elapsedMs / 1000).toFixed(2)}s ` +
      `(CSS: ${(cssOut.bytes / 1024).toFixed(1)} kB, Entry: ${clientOut.entryJsRelPath}, Server: dist/server.cjs)`
  );
}

main().catch((err) => {
  console.error('[Build] Production build failed:', err);
  process.exit(1);
});
