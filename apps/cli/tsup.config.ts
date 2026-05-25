import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs'],
  target: 'node18',
  outDir: 'dist',
  splitting: false,
  bundle: true,
  noExternal: ['@codemind/shared', '@codemind/mcp-server', '@mysten/sui'],
});
