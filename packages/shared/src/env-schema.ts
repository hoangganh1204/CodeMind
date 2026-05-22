import { z } from 'zod';

const EnvSchema = z.object({
  // Required
  DEEPSEEK_API_KEY: z.string().min(1, 'DEEPSEEK_API_KEY is required'),
  GITHUB_WEBHOOK_SECRET: z.string().min(1, 'GITHUB_WEBHOOK_SECRET is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  MEMWAL_DELEGATE_KEY: z.string().min(1, 'MEMWAL_DELEGATE_KEY is required'),
  MEMWAL_ACCOUNT_ID: z.string().min(1, 'MEMWAL_ACCOUNT_ID is required'),

  // Optional with defaults
  MEMWAL_SERVER_URL: z
    .string()
    .url()
    .default('https://relayer.staging.memwal.ai'),
  SUI_NETWORK: z.enum(['testnet', 'mainnet']).default('testnet'),
  SUI_FULLNODE_URL: z
    .string()
    .url()
    .default('https://fullnode.testnet.sui.io:443'),
  WALRUS_PUBLISHER_URL: z
    .string()
    .url()
    .default('https://publisher.walrus-testnet.walrus.space'),
  WALRUS_AGGREGATOR_URL: z
    .string()
    .url()
    .default('https://aggregator.walrus-testnet.walrus.space'),
  PORT: z.coerce.number().int().positive().default(3001),
  MCP_SSE_PORT: z.coerce.number().int().positive().default(3002),
  DASHBOARD_URL: z.string().url().default('http://localhost:3000'),
  LOG_LEVEL: z
    .enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal'])
    .default('info'),
  CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.7),
  SQLITE_PATH: z.string().default('./data/codemind.db'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),
  GITHUB_TOKEN: z.string().optional(),
});

export type Env = z.infer<typeof EnvSchema>;

/**
 * Validates process.env against the required schema.
 * Calls process.exit(1) with a clear error if any required key is missing.
 * Call once at server startup before any other initialization.
 */
export function validateEnv(): Env {
  const result = EnvSchema.safeParse(process.env);
  if (!result.success) {
    // eslint-disable-next-line no-console
    console.error(
      '[CodeMind] Invalid environment variables:\n',
      JSON.stringify(result.error.flatten().fieldErrors, null, 2)
    );
    process.exit(1);
  }
  return result.data;
}
