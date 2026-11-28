import test, { describe, it, before } from "node:test";
import assert from "node:assert/strict";

const LIVE_BACKEND_URL = process.env.LIVE_BACKEND_URL || "https://unimate-backend-ii19.onrender.com";

describe("Live Backend E2E Health, Security Headers & Response Schema Conformance Suite", () => {
  before(async () => {
    // Warm-up ping to wake Render backend from cold-sleep if needed
    try {
      await fetch(`${LIVE_BACKEND_URL}/health`, { signal: AbortSignal.timeout(30000) });
    } catch {
      // Continue into tests
    }
  });

  async function fetchLive(path, options = {}) {
    const url = `${LIVE_BACKEND_URL}${path}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 30000);

    try {
      const res = await fetch(url, {
        method: options.method || "GET",
        headers: {
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
          ...(options.headers || {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const contentType = res.headers.get("content-type") || "";
      let body = null;
      let text = "";

      if (contentType.includes("application/json")) {
        body = await res.json();
      } else {
        text = await res.text();
      }

      return {
        status: res.status,
        headers: res.headers,
        body,
        text,
        ok: res.ok,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  describe("1. Core & Health Endpoints Live Conformance", () => {
    it("GET / should return 200 OK with standardized info schema", async () => {
      const res = await fetchLive("/");
      assert.equal(res.status, 200);
      assert.ok(res.body);
      assert.equal(res.body.success, true);
      assert.ok(res.body.data.message);
      assert.ok(res.body.data.api);
    });

    it("GET /health should return 200 OK with non-sensitive status payload", async () => {
      const res = await fetchLive("/health");
      assert.equal(res.status, 200);
      assert.ok(res.body);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.status, "ok");
      // Must not leak connection strings or secrets
      assert.equal(res.body.data.databaseUrl, undefined);
      assert.equal(res.body.data.jwtSecret, undefined);
    });

    it("GET /api should return 200 OK with API versioning directory", async () => {
      const res = await fetchLive("/api");
      assert.equal(res.status, 200);
      assert.ok(res.body);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.currentVersion, "v1");
      assert.ok(Array.isArray(res.body.data.versions));
    });

    it("GET /api/v1/health should return 200 OK", async () => {
      const res = await fetchLive("/api/v1/health");
      assert.equal(res.status, 200);
      assert.ok(res.body);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.status, "ok");
    });

    it("GET /api/v1/docs should serve Swagger UI documentation", async () => {
      const res = await fetchLive("/api/v1/docs/");
      assert.equal(res.status, 200);
      assert.ok(res.text.includes("swagger") || res.text.includes("SwaggerUIBundle") || res.text.length > 500);
    });
  });

  describe("2. Security Headers & Proxy Trust on Live Backend", () => {
    it("should serve Helmet security headers on live responses", async () => {
      const res = await fetchLive("/health");
      assert.equal(res.status, 200);

      // Verify security headers
      const xContentType = res.headers.get("x-content-type-options");
      assert.equal(xContentType, "nosniff", "x-content-type-options must be nosniff");

      const xFrame = res.headers.get("x-frame-options");
      assert.ok(xFrame === "DENY" || xFrame === "SAMEORIGIN", "x-frame-options must be configured");
    });

    it("should return rate-limiting headers on API requests", async () => {
      const res = await fetchLive("/api/v1/health");
      assert.equal(res.status, 200);

      // Verify presence of ratelimit headers or standard headers
      const hasRateLimitHeader =
        res.headers.has("ratelimit-limit") ||
        res.headers.has("x-ratelimit-limit") ||
        res.headers.has("ratelimit-remaining");
      assert.ok(hasRateLimitHeader, "Rate limiter headers should be active on live endpoints");
    });
  });

  describe("3. Unauthenticated Route Protection & Error Contract", () => {
    const protectedRoutes = [
      "/api/v1/students/me",
      "/api/v1/grades/my",
      "/api/v1/attendance/my",
      "/api/v1/assignments/my",
      "/api/v1/schedules",
      "/api/v1/users",
      "/api/v1/enrollments/my",
      "/api/v1/notifications/my",
    ];

    for (const route of protectedRoutes) {
      it(`Unauthenticated GET ${route} must reject with 401 and standardized error schema`, async () => {
        const res = await fetchLive(route);
        assert.equal(res.status, 401, `Expected 401 for ${route}`);
        assert.ok(res.body, `Response body must be JSON for ${route}`);
        assert.equal(res.body.success, false, `success must be false for ${route}`);
        assert.ok(res.body.error, `error object must be present for ${route}`);
        assert.equal(typeof res.body.error.message, "string");
        assert.equal(res.body.error.message, "Authentication token is required");
      });
    }

    it("Unmatched route must return 404 with standardized error schema", async () => {
      const res = await fetchLive(`/api/v1/non-existent-e2e-${Date.now()}`);
      assert.equal(res.status, 404);
      assert.ok(res.body);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Route not found");
      assert.ok(res.body.error.type);
    });
  });
});
