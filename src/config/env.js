import dotenv from "dotenv";
import crypto from "crypto";
import { existsSync } from "fs";
import path from "path";

// Load .env file only if it exists (production on Render uses dashboard env vars)
const envPath = path.resolve(process.cwd(), ".env");
if (existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

// ── Required environment variable validation ──────────────────────────────────

const MIN_JWT_SECRET_LENGTH = 32;

const REQUIRED_VARS = ["DATABASE_URL", "JWT_SECRET"];

const missing = REQUIRED_VARS.filter((key) => !process.env[key]);
if (missing.length > 0) {
  // eslint-disable-next-line no-console
  console.error(
    `FATAL: Missing required environment variable(s): ${missing.join(", ")}.\n` +
      "Set them in .env (local) or the Render dashboard (production)."
  );
  process.exit(1);
}

const nodeEnv = process.env.NODE_ENV || "development";
const isProduction = nodeEnv === "production";

/**
 * Validate JWT access and refresh secrets.
 * In production, both secrets are strictly required, must be >= 32 characters,
 * and must be distinct. In non-production, warnings are emitted for weak/missing
 * secrets and a distinct derived refresh secret is used when JWT_REFRESH_SECRET
 * is unset so local dev and tests never share the same signing key.
 */
export function validateJwtSecrets({ nodeEnv: envName, jwtSecret, jwtRefreshSecret }) {
  const prod = envName === "production";
  const errors = [];
  const warnings = [];

  if (!jwtSecret || jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    const msg = `JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters long (generate with: openssl rand -hex 32).`;
    if (prod) errors.push(msg);
    else warnings.push(msg);
  }

  let resolvedRefreshSecret = jwtRefreshSecret;
  if (!resolvedRefreshSecret) {
    const msg =
      "JWT_REFRESH_SECRET is not set. A separate cryptographically strong JWT_REFRESH_SECRET (>= 32 chars) is required in production.";
    if (prod) {
      errors.push(msg);
    } else {
      warnings.push(msg);
      resolvedRefreshSecret = crypto
        .createHmac("sha256", jwtSecret || "unimate-dev")
        .update("unimate-dev-refresh-secret")
        .digest("hex");
    }
  } else {
    if (resolvedRefreshSecret.length < MIN_JWT_SECRET_LENGTH) {
      const msg = `JWT_REFRESH_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters long.`;
      if (prod) errors.push(msg);
      else warnings.push(msg);
    }
    if (jwtSecret && resolvedRefreshSecret === jwtSecret) {
      const msg = "JWT_REFRESH_SECRET must be distinct from JWT_SECRET.";
      if (prod) errors.push(msg);
      else {
        warnings.push(msg);
        resolvedRefreshSecret = crypto
          .createHmac("sha256", jwtSecret)
          .update("unimate-dev-refresh-secret")
          .digest("hex");
      }
    }
  }

  return { errors, warnings, resolvedRefreshSecret };
}

const jwtCheck = validateJwtSecrets({
  nodeEnv,
  jwtSecret: process.env.JWT_SECRET,
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET,
});

if (jwtCheck.errors.length > 0) {
  // eslint-disable-next-line no-console
  console.error(`FATAL: Invalid JWT configuration:\n  - ${jwtCheck.errors.join("\n  - ")}`);
  process.exit(1);
}

if (jwtCheck.warnings.length > 0 && nodeEnv !== "test") {
  for (const w of jwtCheck.warnings) {
    // eslint-disable-next-line no-console
    console.warn(`WARNING: ${w}`);
  }
}

// ── Exported config ───────────────────────────────────────────────────────────

const env = {
  port: Number(process.env.PORT || 5000),
  nodeEnv,
  isProduction,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtRefreshSecret: jwtCheck.resolvedRefreshSecret,
  firebaseCredentialsPath: process.env.FIREBASE_CREDENTIALS_PATH || "",
  firebaseServiceAccountKey: process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:3000",
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
  geminiModel: process.env.GEMINI_MODEL?.trim() || "",
  // CORS: support comma-separated origins for multiple frontends
  corsOrigins: (process.env.CORS_ORIGINS || process.env.FRONTEND_URL || "http://localhost:3000")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};

export default env;
