import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

const NONCE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const AUTH_RATE_LIMIT = { max: 10, timeWindow: '1 minute' };

export interface NonceEntry {
  nonce: string;
  expiresAt: number;
}

export type NonceStore = Map<string, NonceEntry>;

/** Wallet address format: 0x + 64 lowercase hex chars */
export function isValidWallet(address: string): boolean {
  return /^0x[0-9a-fA-F]{64}$/.test(address);
}

/** Builds the canonical sign message for a wallet+nonce pair */
export function buildSignMessage(wallet: string, nonce: string): string {
  return `CodeMind wants you to sign in.\nWallet: ${wallet}\nNonce: ${nonce}`;
}

/**
 * Validates a Sui wallet signature.
 * TODO: Replace with @mysten/sui verifyPersonalMessageSignature() for production.
 * Prototype: accepts any non-empty signature string.
 */
export function verifySuiSignature(
  _wallet: string,
  _message: string,
  signature: string
): boolean {
  return signature.length > 0;
}

export function createAuthRoutes(nonceStore: NonceStore) {
  return async function authPlugin(app: FastifyInstance): Promise<void> {
    /** POST /api/v1/auth/nonce — generate a one-time nonce for the wallet to sign */
    app.post<{ Body: { wallet: string } }>(
      '/nonce',
      {
        config: { rateLimit: AUTH_RATE_LIMIT },
        schema: {
          body: {
            type: 'object',
            required: ['wallet'],
            properties: { wallet: { type: 'string' } },
          },
        },
      },
      async (request, reply) => {
        const { wallet } = request.body;
        if (!isValidWallet(wallet)) {
          return reply.status(400).send({
            type: 'VALIDATION_ERROR',
            title: 'Invalid wallet address',
            detail: 'Wallet must be 0x followed by 64 hex characters',
          });
        }
        const nonce = randomBytes(16).toString('hex');
        nonceStore.set(wallet, { nonce, expiresAt: Date.now() + NONCE_TTL_MS });
        return reply.send({ nonce, message: buildSignMessage(wallet, nonce) });
      }
    );

    /** POST /api/v1/auth/verify — verify signature and issue JWT (TTL 24h) */
    app.post<{ Body: { wallet: string; signature: string } }>(
      '/verify',
      {
        config: { rateLimit: AUTH_RATE_LIMIT },
        schema: {
          body: {
            type: 'object',
            required: ['wallet', 'signature'],
            properties: {
              wallet: { type: 'string' },
              signature: { type: 'string' },
            },
          },
        },
      },
      async (request, reply) => {
        const { wallet, signature } = request.body;
        if (!isValidWallet(wallet)) {
          return reply.status(400).send({
            type: 'VALIDATION_ERROR',
            title: 'Invalid wallet address',
          });
        }

        const stored = nonceStore.get(wallet);
        if (!stored || stored.expiresAt < Date.now()) {
          nonceStore.delete(wallet);
          return reply.status(401).send({
            type: 'UNAUTHORIZED',
            title: 'Nonce expired or not found — call /nonce first',
          });
        }

        const message = buildSignMessage(wallet, stored.nonce);
        if (!verifySuiSignature(wallet, message, signature)) {
          return reply.status(401).send({ type: 'UNAUTHORIZED', title: 'Invalid signature' });
        }

        nonceStore.delete(wallet); // consume nonce
        const token = app.jwt.sign({ wallet }, { expiresIn: '30d' });
        return reply.send({ token });
      }
    );
  };
}
