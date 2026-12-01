import "server-only";
import { z } from "zod";

/**
 * Server-side environment access. Required variables are validated lazily so a
 * missing optional integration never stops the rest of the application.
 */
const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.string().default("production"),
  NEXT_PUBLIC_APP_URL: optional,
  APP_NAME: optional,
  WORKSPACE_NAME: optional,
  APP_TIMEZONE: optional,
  DEFAULT_COUNTRY: optional,
  DATABASE_HOST: optional,
  DATABASE_PORT: optional,
  DATABASE_NAME: optional,
  DATABASE_USER: optional,
  DATABASE_PASSWORD: z.string().optional(),
  DATABASE_CONNECTION_LIMIT: optional,
  SESSION_SECRET: optional,
  SETUP_TOKEN: optional,
  CRON_SECRET: optional,
  META_APP_ID: optional,
  META_APP_SECRET: optional,
  WHATSAPP_BUSINESS_ACCOUNT_ID: optional,
  WHATSAPP_PHONE_NUMBER_ID: optional,
  WHATSAPP_ACCESS_TOKEN: optional,
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: optional,
  WHATSAPP_GRAPH_API_VERSION: optional,
  RESEND_API_KEY: optional,
  EMAIL_FROM: optional,
  EMAIL_FROM_NAME: optional,
  EMAIL_REPLY_TO: optional,
  RESEND_WEBHOOK_SECRET: optional,
  EMAIL_POSTAL_ADDRESS: optional,
  OPENAI_API_KEY: optional,
  OPENAI_MODEL: optional,
  QUEUE_BATCH_SIZE: optional,
  QUEUE_TIME_BUDGET_SECONDS: optional,
  QUEUE_MAX_ATTEMPTS: optional,
  PROVIDER_MOCK_MODE: optional,
});

export type Env = z.infer<typeof schema>;

export function env(): Env {
  return schema.parse(process.env);
}

export class ConfigError extends Error {
  constructor(
    message: string,
    public readonly missing: string[],
  ) {
    super(message);
    this.name = "ConfigError";
  }
}

export function requireEnv<K extends keyof Env>(keys: K[], purpose: string): { [P in K]: string } {
  const e = env();
  const missing = keys.filter((k) => !e[k]);
  if (missing.length) {
    throw new ConfigError(
      `${purpose} is not configured. Set ${missing.join(", ")} in your environment variables (Hostinger hPanel → Node.js → Environment variables).`,
      missing as string[],
    );
  }
  return Object.fromEntries(keys.map((k) => [k, e[k] as string])) as { [P in K]: string };
}

const num = (v: string | undefined, d: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : d;
};

export const config = {
  appUrl: () => (env().NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, ""),
  appName: () => env().APP_NAME || "Acceltor Outreach",
  workspaceName: () => env().WORKSPACE_NAME || "Man Cave",
  timezone: () => env().APP_TIMEZONE || "UTC",
  defaultCountry: () => (env().DEFAULT_COUNTRY || "").toUpperCase() || undefined,
  isProduction: () => env().NODE_ENV === "production",
  forceMock: () => env().PROVIDER_MOCK_MODE === "true",
  queue: () => ({
    batchSize: num(env().QUEUE_BATCH_SIZE, 40, 1, 200),
    timeBudgetMs: num(env().QUEUE_TIME_BUDGET_SECONDS, 40, 5, 240) * 1000,
    maxAttempts: num(env().QUEUE_MAX_ATTEMPTS, 5, 1, 10),
  }),
  graphVersion: () => env().WHATSAPP_GRAPH_API_VERSION || "v23.0",
  openAiModel: () => env().OPENAI_MODEL || "gpt-4.1-mini",
};

export type IntegrationStatus = {
  database: { configured: boolean; missing: string[] };
  session: { configured: boolean; weak: boolean };
  whatsapp: {
    configured: boolean;
    missing: string[];
    wabaId: boolean;
    phoneNumberId: boolean;
    token: boolean;
    appSecret: boolean;
    verifyToken: boolean;
    mock: boolean;
  };
  email: { configured: boolean; missing: string[]; webhookSecret: boolean; postalAddress: boolean; mock: boolean };
  ai: { configured: boolean };
  cron: { configured: boolean };
};

export function integrationStatus(): IntegrationStatus {
  const e = env();
  const dbMissing = (["DATABASE_HOST", "DATABASE_NAME", "DATABASE_USER"] as const).filter((k) => !e[k]);
  const waKeys = ["WHATSAPP_BUSINESS_ACCOUNT_ID", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN"] as const;
  const waMissing = waKeys.filter((k) => !e[k]);
  const emailMissing = (["RESEND_API_KEY", "EMAIL_FROM"] as const).filter((k) => !e[k]);
  const forceMock = e.PROVIDER_MOCK_MODE === "true";
  return {
    database: { configured: dbMissing.length === 0, missing: [...dbMissing] },
    session: { configured: !!e.SESSION_SECRET, weak: !!e.SESSION_SECRET && e.SESSION_SECRET.length < 32 },
    whatsapp: {
      configured: waMissing.length === 0,
      missing: [...waMissing],
      wabaId: !!e.WHATSAPP_BUSINESS_ACCOUNT_ID,
      phoneNumberId: !!e.WHATSAPP_PHONE_NUMBER_ID,
      token: !!e.WHATSAPP_ACCESS_TOKEN,
      appSecret: !!e.META_APP_SECRET,
      verifyToken: !!e.WHATSAPP_WEBHOOK_VERIFY_TOKEN,
      mock: forceMock || waMissing.length > 0,
    },
    email: {
      configured: emailMissing.length === 0,
      missing: [...emailMissing],
      webhookSecret: !!e.RESEND_WEBHOOK_SECRET,
      postalAddress: !!e.EMAIL_POSTAL_ADDRESS,
      mock: forceMock || emailMissing.length > 0,
    },
    ai: { configured: !!e.OPENAI_API_KEY },
    cron: { configured: !!e.CRON_SECRET },
  };
}

/** Masks a secret for display: shows only that it exists and its last 4 chars. */
export function mask(value: string | undefined): string {
  if (!value) return "Not configured";
  if (value.length <= 8) return "••••••••";
  return `••••••••${value.slice(-4)}`;
}
