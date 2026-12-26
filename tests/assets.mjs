import assert from 'node:assert/strict';
import legacy from './book-v0.11.0.json' with { type: 'json' };

/** @param {string[]} paths @param {(path:string)=>Buffer} source @param {(path:string)=>Buffer} output */
export function currentAssets(paths, source, output) {
  for (const path of Object.keys(legacy.sha256)) {
    if (path.startsWith('docs/')) assert(paths.includes(path), `Missing legacy asset destination: ${path}`);
  }
  for (const path of paths) assert(output(path).equals(source(path)), `Stale asset: ${path}`);
}
