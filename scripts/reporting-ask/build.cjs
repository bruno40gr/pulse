/* eslint-disable @typescript-eslint/no-require-imports */
const esbuild = require('esbuild')
const path = require('node:path')
process.chdir(__dirname)
const root = path.resolve('../..')
esbuild.buildSync({
  entryPoints: ['client.jsx'], bundle: true, minify: true, jsx: 'automatic', outfile: 'dist/ask.js',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  tsconfig: path.join(root, 'tsconfig.json'),
})
esbuild.buildSync({
  entryPoints: [path.join(root, 'lib/reporting-ask.ts')], bundle: true, platform: 'node', format: 'esm',
  outfile: 'dist/reports.mjs',
})
