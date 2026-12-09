import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function normalizeLf(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function collectFilesRecursive(baseDir: string, currentDir: string, out: string[]): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(baseDir, full, out);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).split(path.sep).join('/');
      out.push(rel);
    }
  }
}

function ablationDatasetPlugin(): Plugin {
  const virtualId = 'virtual:ablation-dataset';
  const resolvedId = '\0' + virtualId;

  return {
    name: 'ablation-dataset-plugin',
    resolveId(id) {
      if (id === virtualId) {
        return resolvedId;
      }
      return null;
    },
    load(id) {
      if (id !== resolvedId) {
        return null;
      }

      const tasksPath = path.join(REPO_ROOT, 'fixtures', 'tasks.json');
      const goldPath = path.join(REPO_ROOT, 'fixtures', 'gold_labels.json');
      const promptPath = path.join(REPO_ROOT, 'fixtures', 'prompt_template.txt');
      const replayPath = path.join(
        REPO_ROOT,
        'examples',
        'fixture-replay.json',
      );
      const liveReplayPath = path.join(
        REPO_ROOT,
        'examples',
        'live_osp_gen1_report.json',
      );
      const synthRoot = path.join(REPO_ROOT, 'fixtures', 'synthetic_repo');

      const tasksManifest = JSON.parse(fs.readFileSync(tasksPath, 'utf-8'));
      const goldLabels = JSON.parse(fs.readFileSync(goldPath, 'utf-8'));
      const promptTemplate = normalizeLf(fs.readFileSync(promptPath, 'utf-8'));
      const replay = JSON.parse(fs.readFileSync(replayPath, 'utf-8'));
      const liveReplay = JSON.parse(fs.readFileSync(liveReplayPath, 'utf-8'));

      const relPaths: string[] = [];
      collectFilesRecursive(synthRoot, synthRoot, relPaths);
      relPaths.sort();

      const repoFiles: Array<{
        path: string;
        text: string;
        sha256: string;
        codePointLength: number;
        utf8ByteLength: number;
        isLegacyDecoy: boolean;
      }> = relPaths.map((relPath) => {
        const text = normalizeLf(fs.readFileSync(path.join(synthRoot, relPath), 'utf-8'));
        const sha256 = crypto.createHash('sha256').update(text, 'utf-8').digest('hex');
        const codePointLength = Array.from(text).length;
        const utf8ByteLength = Buffer.byteLength(text, 'utf-8');
        const isLegacyDecoy =
          relPath === 'config/legacy_v1.toml' || relPath === 'docs/changelog_v1.md';
        return {
          path: relPath,
          text,
          sha256,
          codePointLength,
          utf8ByteLength,
          isLegacyDecoy,
        };
      });

      const payload = {
        tasksManifest,
        goldLabels,
        promptTemplate,
        replay,
        liveReplay,
        repoFiles,
      };

      return `export const ABLATION_DATASET = ${JSON.stringify(payload)};\n`;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), ablationDatasetPlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/recharts') ||
            id.includes('node_modules/d3-') ||
            id.includes('node_modules/victory-vendor')
          ) {
            return 'charts';
          }
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
