import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { target: ['es2022', 'safari16.4'], outDir: 'dist' },
  plugins: [{
    name: 'lightmeter-offline',
    apply: 'build',
    closeBundle() {
      const dir = resolve('dist');
      const output = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(file => file.isFile() && file.name !== 'sw.js' && file.name !== '.nojekyll')
        .map(file => resolve(file.parentPath, file.name).slice(dir.length + 1).replaceAll('\\', '/')).sort();
      const template = readFileSync('src/sw.js', 'utf8');
      const hash = createHash('sha256').update(template);
      for (const name of output) hash.update(name).update(readFileSync(resolve(dir, name)));
      const revision = version + '-' + hash.digest('hex').slice(0, 12);
      writeFileSync(resolve(dir, 'sw.js'), template.replace('__REVISION__', JSON.stringify(revision))
        .replace('__ASSETS__', JSON.stringify(output.map(name => './' + name))));
    },
  }],
});

