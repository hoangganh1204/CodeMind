import { validateEnv } from '@codemind/shared';
import { buildApp } from './server.js';

async function main(): Promise<void> {
  const env = validateEnv();
  const app = await buildApp({ env });
  try {
    await app.listen({ port: env.PORT, host: '0.0.0.0' });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

void main();
