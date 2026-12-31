import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {readFile, writeFile} from 'node:fs/promises';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

const injectServiceWorkerPrecache = (): Plugin => {
  return {
    name: 'maizecare-service-worker-precache',
    async writeBundle(outputOptions) {
      if (!outputOptions.dir) {
        throw new Error('Vite did not provide an output directory for service-worker precache generation.');
      }
      const outputDirectory = path.resolve(outputOptions.dir);

      const manifestPath = path.join(outputDirectory, '.vite', 'manifest.json');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, {
        src?: string;
        file?: string;
        css?: string[];
        assets?: string[];
        imports?: string[];
        dynamicImports?: string[];
        isEntry?: boolean;
      }>;
      const findManifestKey = (source: string): string | undefined =>
        Object.keys(manifest).find((key) => key === source || manifest[key].src === source);
      const entryKey = findManifestKey('src/main.tsx') ??
        findManifestKey('index.html') ??
        Object.keys(manifest).find((key) => manifest[key].isEntry);
      if (!entryKey) throw new Error('Vite manifest is missing the frontend entry point.');

      const farmerPageSources = [
        'src/pages/LoginPage.tsx',
        'src/pages/FarmerDashboardPage.tsx',
        'src/pages/DiagnosisPage.tsx',
        'src/pages/DiagnosisResultPage.tsx',
        'src/pages/DiagnosisHistoryPage.tsx',
        'src/pages/DiagnosisDetailPage.tsx',
        'src/pages/ProfilePage.tsx',
      ];
      const visit = (
        key: string,
        files: Set<string>,
        visited: Set<string>,
      ): void => {
        if (visited.has(key)) return;
        visited.add(key);
        const asset = manifest[key];
        if (!asset) throw new Error(`Vite manifest is missing an imported asset: ${key}`);
        if (asset.file && /\.(m?js|css)$/.test(asset.file)) files.add(asset.file);
        asset.css?.forEach((fileName) => files.add(fileName));
        asset.assets?.forEach((fileName) => files.add(fileName));
        asset.imports?.forEach((dependency) =>
          visit(dependency, files, visited),
        );
      };

      const coreAssets = new Set<string>();
      visit(entryKey, coreAssets, new Set());
      const loginKey = findManifestKey('src/pages/LoginPage.tsx');
      if (!loginKey) throw new Error('Vite manifest is missing the farmer login page.');
      visit(loginKey, coreAssets, new Set());

      const farmerAssets = new Set<string>();
      for (const source of farmerPageSources.slice(1)) {
        const key = findManifestKey(source);
        if (!key) throw new Error(`Vite manifest is missing an offline farmer page: ${source}`);
        visit(key, farmerAssets, new Set());
      }
      const tensorflowKey = findManifestKey('node_modules/@tensorflow/tfjs/dist/index.js');
      if (!tensorflowKey) throw new Error('Vite manifest is missing TensorFlow.js.');
      visit(tensorflowKey, farmerAssets, new Set());

      const workerPath = path.join(outputDirectory, 'service-worker.js');
      const source = await readFile(workerPath, 'utf8');
      await writeFile(
        workerPath,
        source
          .replace("'__MAIZECARE_CORE_ASSETS__'", JSON.stringify([...coreAssets]))
          .replace("'__MAIZECARE_FARMER_ASSETS__'", JSON.stringify([...farmerAssets])),
      );
      },
    };
};

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), injectServiceWorkerPrecache()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      manifest: true,
    },
  };
});
