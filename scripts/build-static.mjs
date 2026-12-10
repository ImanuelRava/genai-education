import fs from 'fs';
import path from 'path';

const rootDir = process.cwd();
const targets = [
  path.resolve(rootDir, 'dist'),
  path.resolve(rootDir, 'public'),
];

const staticDirs = [
  'AI',
  'TMC',
  'virus',
  'reductive-coupling',
  'technical-modules',
  'logic_flow',
  'css',
];

for (const outDir of targets) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.copyFileSync(path.resolve(rootDir, 'index.html'), path.join(outDir, 'index.html'));

  for (const dir of staticDirs) {
    const src = path.resolve(rootDir, dir);
    if (fs.existsSync(src)) {
      fs.cpSync(src, path.join(outDir, dir), { recursive: true });
    }
  }
}

console.log('Copied static site assets to dist/ and public/');
