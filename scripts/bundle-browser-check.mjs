import { buildSync } from 'esbuild';

export function bundleBrowserCheck(entry, outfile, globalName, target = 'esnext') {
  buildSync({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    globalName,
    target,
    outfile,
    logLevel: 'warning',
  });
}
