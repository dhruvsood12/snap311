import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const APP = new URL('../', import.meta.url).href;
const NODE_MODULES = new URL('../node_modules/', import.meta.url).href;
const stubs = new Map();
let hooked = false;

function hook() {
  if (hooked) {
    return;
  }
  hooked = true;
  registerHooks({
    resolve(specifier, context, next) {
      if (stubs.has(specifier)) {
        const names = Object.keys(stubs.get(specifier)).filter((name) => name !== 'default');
        const source = [
          `const stub = globalThis.__appStubs[${JSON.stringify(specifier)}];`,
          'export default stub.default ?? stub;',
          ...names.map((name) => `export const ${name} = stub.${name};`),
        ].join('\n');
        return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
      }
      if (specifier.startsWith('.') && /\.tsx?$/.test(context.parentURL ?? '') && !/\.\w+$/.test(specifier)) {
        for (const suffix of ['.ts', '.tsx', '/index.ts', '/index.tsx']) {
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
      if (url.startsWith(APP) && !url.startsWith(NODE_MODULES) && /\.tsx?(\?\d+)?$/.test(url)) {
        const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
          fileName: fileURLToPath(url),
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
        });
        return { format: 'module', source: outputText, shortCircuit: true };
      }
      return next(url, context);
    },
  });
}

export function stubModule(specifier, exports) {
  globalThis.__appStubs ??= {};
  globalThis.__appStubs[specifier] = exports;
  stubs.set(specifier, exports);
}

export function appModule(path) {
  hook();
  return import(new URL(`../src/${path}`, import.meta.url).href);
}

let starts = 0;

/** The module as it is when the app has just been started: loaded anew, with nothing in it from the tests before. */
export function freshModule(path) {
  starts += 1;
  return appModule(`${path}?${starts}`);
}

export function fixture(name) {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}
