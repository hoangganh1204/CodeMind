import { startStdio } from './server.js';

startStdio().catch((err) => {
  console.error('[codemind-mcp] fatal:', err);
  process.exit(1);
});
