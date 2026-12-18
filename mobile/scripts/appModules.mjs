import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

let hooked = false;

export function appModule(path) {
  if (!hooked) {
    hooked = true;
    registerHooks({
      resolve(specifier, context, next) {
        if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts') && !/\.\w+$/.test(specifier)) {
          for (const suffix of ['.ts', '/index.ts']) {
            const url = new URL(specifier + suffix, context.parentURL);
            if (existsSync(fileURLToPath(url))) {
              return { url: url.href, shortCircuit: true };
            }
          }
        }
        return next(specifier, context);
      },
      load(url, context, next) {
        if (url.startsWith('file:') && url.endsWith('.json')) {
          return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')};`, shortCircuit: true };
        }
        return next(url, context);
      },
    });
  }
  return import(new URL(`../src/${path}`, import.meta.url).href);
}

export function fixture(name) {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}
