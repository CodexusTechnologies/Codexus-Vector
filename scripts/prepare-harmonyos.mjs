// Copies the single file web build into the HarmonyOS rawfile folder.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
const target = resolve(root, 'harmonyos/entry/src/main/resources/rawfile');
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error('Run "npm run build" first.');
  process.exit(1);
}
mkdirSync(target, { recursive: true });
cpSync(dist, target, { recursive: true });
console.log('HarmonyOS rawfile updated:', target);
