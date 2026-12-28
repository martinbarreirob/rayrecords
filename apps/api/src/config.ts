import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  MONGO_URI: z.string().min(1).optional(),
  MONGO_DB: z.string().min(1).optional(),
  // Extra origins accepted on state-changing requests (comma-separated). Usually empty.
  ALLOWED_ORIGINS: z.string().default(''),
  // Which peers may set X-Forwarded-For: `true`, `false` or comma-separated addresses/CIDRs.
  // Empty means the loopback and private networks (see DEFAULT_TRUSTED_PROXIES).
  TRUST_PROXY: z.string().default(''),
  // How emails leave: `log` only writes that one would have been sent, `resend` sends it.
  MAIL_DRIVER: z.enum(['log', 'resend']).default('log'),
  RESEND_API_KEY: z.string().default(''),
  // The sender (`Name <address>`), of a domain verified in Resend.
  MAIL_FROM: z.string().default(''),
  // Where the app is reached from outside, for the links in the emails (`https://…`, no slash).
  PUBLIC_URL: z.string().default('http://localhost:4300'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  host: string;
  mongoUri: string;
  mongoDb: string;
  logLevel: string;
  allowedOrigins: string[];
  trustProxy: TrustProxy;
  mail: MailConfig;
  publicUrl: string;
}

export type MailConfig = { driver: 'log' } | { driver: 'resend'; apiKey: string; from: string };

/** `true` trusts every peer, `false` none, a list only those addresses or CIDR ranges. */
export type TrustProxy = boolean | string[];

/**
 * The proxies trusted by default: loopback and private networks. In production the request goes
 * cloudflared -> nginx -> API over a Docker network, and nginx overwrites X-Forwarded-For with the
 * real client; a peer outside these ranges is the client itself and its header is ignored. Trusting
 * every peer (`true`) would let anyone reaching the API write their own address and dodge the
 * per-IP rate limits.
 */
export const DEFAULT_TRUSTED_PROXIES: readonly string[] = [
  '127.0.0.0/8',
  '::1',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  'fc00::/7',
];

export function parseTrustProxy(raw: string): TrustProxy {
  const value = raw.trim();
  if (value === '') return [...DEFAULT_TRUSTED_PROXIES];
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Validates the environment. In production the Mongo connection has no defaults and is required. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.parse(env);
  const isProd = parsed.NODE_ENV === 'production';

  const mongoUri = parsed.MONGO_URI ?? (isProd ? undefined : 'mongodb://127.0.0.1:27017');
  const mongoDb = parsed.MONGO_DB ?? (isProd ? undefined : 'rayrecords_dev');
  if (!mongoUri || !mongoDb) {
    throw new Error('MONGO_URI and MONGO_DB are required in production');
  }

  // Half a configuration would lose every email in silence: better not to start.
  if (
    parsed.MAIL_DRIVER === 'resend' &&
    !(parsed.RESEND_API_KEY && parsed.MAIL_FROM && env.PUBLIC_URL)
  ) {
    throw new Error('MAIL_DRIVER=resend needs RESEND_API_KEY, MAIL_FROM and PUBLIC_URL');
  }

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    host: parsed.HOST,
    mongoUri,
    mongoDb,
    logLevel: parsed.LOG_LEVEL,
    allowedOrigins: parsed.ALLOWED_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    trustProxy: parseTrustProxy(parsed.TRUST_PROXY),
    mail:
      parsed.MAIL_DRIVER === 'resend'
        ? { driver: 'resend', apiKey: parsed.RESEND_API_KEY, from: parsed.MAIL_FROM }
        : { driver: 'log' },
    publicUrl: parsed.PUBLIC_URL.replace(/\/+$/, ''),
  };
}
