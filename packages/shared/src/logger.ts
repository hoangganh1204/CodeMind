import pino from 'pino';

/** Fields redacted from all log output to prevent leaking secrets */
const REDACTED_PATHS = [
  'MEMWAL_DELEGATE_KEY',
  'JWT_SECRET',
  'ANTHROPIC_API_KEY',
  'GITHUB_WEBHOOK_SECRET',
  '*.signature',
  '*.private_key',
  '*.aes_key',
  '*.encryption_key',
  '*.jwt',
  '*.token',
];

/**
 * Creates a named Pino logger with secret redaction.
 * @param name - Logger name (package/module name)
 * @param useStderr - Write to stderr instead of stdout (required for MCP stdio transport)
 */
export function createLogger(name: string, useStderr = false): pino.Logger {
  const options: pino.LoggerOptions = {
    name,
    level: process.env['LOG_LEVEL'] ?? 'info',
    redact: {
      paths: REDACTED_PATHS,
      censor: '[REDACTED]',
    },
  };

  if (useStderr) {
    return pino(options, process.stderr);
  }
  return pino(options);
}

export type Logger = pino.Logger;
