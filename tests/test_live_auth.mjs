// test_live_auth.mjs
// Test suite for Core & Auth endpoints on live backend: https://unimate-backend-ii19.onrender.com

const BASE_URL = "https://unimate-backend-ii19.onrender.com";

const results = [];

async function sendRequest(label, path, options = {}) {
  const url = `${BASE_URL}${path}`;
  const start = performance.now();
  let status = 0;
  let headers = {};
  let body = null;
  let text = "";
  let duration = 0;
  let error = null;

  try {
    const fetchOptions = {
      method: options.method || "GET",
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.headers || {}),
      },
      ...(options.body !== undefined ? { body: typeof options.body === "string" ? options.body : JSON.stringify(options.body) } : {}),
    };

    const res = await fetch(url, fetchOptions);
    duration = Math.round(performance.now() - start);
    status = res.status;
    res.headers.forEach((val, key) => { headers[key] = val; });

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      body = await res.json();
    } else {
      text = await res.text();
    }
  } catch (err) {
    duration = Math.round(performance.now() - start);
    error = err.message;
  }

  // Schema check
  let schemaValid = false;
  let schemaNotes = "";

  if (error) {
    schemaValid = false;
    schemaNotes = `Network/Fetch error: ${error}`;
  } else if (status >= 200 && status < 300) {
    if (path.includes("/docs") && !headers["content-type"]?.includes("application/json")) {
      schemaValid = text.includes("swagger") || text.includes("HTML") || text.length > 0;
      schemaNotes = "Swagger UI HTML returned";
    } else if (body && body.success === true && "data" in body) {
      schemaValid = true;
      schemaNotes = "Conforms to {success: true, data: ...}";
    } else {
      schemaValid = false;
      schemaNotes = `Non-conforming 2xx schema: ${JSON.stringify(body || text).slice(0, 100)}`;
    }
  } else {
    // Error responses
    if (body && body.success === false && body.error && typeof body.error.message === "string") {
      schemaValid = true;
      schemaNotes = `Conforms to {success: false, error: {message, type}}`;
    } else {
      schemaValid = false;
      schemaNotes = `Non-conforming error schema: ${JSON.stringify(body || text).slice(0, 100)}`;
    }
  }

  const result = {
    label,
    method: options.method || "GET",
    path,
    status,
    duration,
    schemaValid,
    schemaNotes,
    body: body || (text ? text.slice(0, 150) + "..." : null),
  };

  results.push(result);
  console.log(`[${result.status}] ${result.method} ${result.path} (${result.duration}ms) - ${label} | Schema: ${schemaValid ? "OK" : "FAIL (" + schemaNotes + ")"}`);
  return result;
}

// Small helper delay to prevent aggressive bursts
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  console.log("=== Testing Core Endpoints ===");
  await sendRequest("Root info", "/");
  await sendRequest("Top-level health", "/health");
  await sendRequest("API version index", "/api");
  await sendRequest("Versioned health", "/api/v1/health");
  await sendRequest("Swagger UI Docs", "/api/v1/docs");
  await sendRequest("Swagger UI Docs redirect/slash", "/api/v1/docs/");

  await sleep(200);

  console.log("\n=== Testing POST /api/v1/auth/login/{admin|student|teacher} ===");
  // Missing body
  await sendRequest("Admin login: missing body", "/api/v1/auth/login/admin", { method: "POST" });
  await sendRequest("Admin login: empty JSON body", "/api/v1/auth/login/admin", { method: "POST", body: {} });
  await sendRequest("Admin login: missing password", "/api/v1/auth/login/admin", { method: "POST", body: { email: "admin@unimate.com" } });
  await sendRequest("Admin login: invalid email", "/api/v1/auth/login/admin", { method: "POST", body: { email: "not-an-email", password: "***REDACTED***" } });
  await sendRequest("Admin login: unexpected query parameter", "/api/v1/auth/login/admin?extra=1", { method: "POST", body: { email: "admin@unimate.com", password: "***REDACTED***" } });
  await sendRequest("Admin login: invalid credentials", "/api/v1/auth/login/admin", { method: "POST", body: { email: "nonexistent@unimate.com", password: "wrongpassword" } });

  await sleep(200);

  // Student login
  await sendRequest("Student login: missing body", "/api/v1/auth/login/student", { method: "POST" });
  await sendRequest("Student login: empty JSON body", "/api/v1/auth/login/student", { method: "POST", body: {} });
  await sendRequest("Student login: invalid email", "/api/v1/auth/login/student", { method: "POST", body: { email: "bad-email", password: "pwd" } });
  await sendRequest("Student login: invalid credentials", "/api/v1/auth/login/student", { method: "POST", body: { email: "student_fake@unimate.com", password: "wrong" } });

  await sleep(200);

  // Teacher login
  await sendRequest("Teacher login: missing body", "/api/v1/auth/login/teacher", { method: "POST" });
  await sendRequest("Teacher login: empty JSON body", "/api/v1/auth/login/teacher", { method: "POST", body: {} });
  await sendRequest("Teacher login: invalid credentials", "/api/v1/auth/login/teacher", { method: "POST", body: { email: "teacher_fake@unimate.com", password: "wrong" } });

  await sleep(200);

  // Check valid credentials if possible (attempting seeded accounts)
  console.log("\n=== Testing Live Authentication with Seed Accounts ===");
  let adminToken = null;
  let studentToken = null;
  let teacherToken = null;
  let refreshToken = null;

  const adminAttempt = await sendRequest("Admin login: seeded account", "/api/v1/auth/login/admin", {
    method: "POST",
    body: { email: "admin.it@unimate.com", password: "***REDACTED***" }
  });
  if (adminAttempt.body?.data?.token) {
    adminToken = adminAttempt.body.data.token;
  }

  const studentAttempt = await sendRequest("Student login: seeded account", "/api/v1/auth/login/student", {
    method: "POST",
    body: { email: "student.it@unimate.com", password: "***REDACTED***" }
  });
  if (studentAttempt.body?.data?.token) {
    studentToken = studentAttempt.body.data.token;
  }

  const teacherAttempt = await sendRequest("Teacher login: seeded account", "/api/v1/auth/login/teacher", {
    method: "POST",
    body: { email: "teacher.it@unimate.com", password: "***REDACTED***" }
  });
  if (teacherAttempt.body?.data?.token) {
    teacherToken = teacherAttempt.body.data.token;
  }

  // Also test unified login
  const unifiedAttempt = await sendRequest("Unified login: student account", "/api/v1/auth/login", {
    method: "POST",
    body: { email: "student.it@unimate.com", password: "***REDACTED***" }
  });
  if (unifiedAttempt.body?.data?.refreshToken) {
    refreshToken = unifiedAttempt.body.data.refreshToken;
  }

  await sleep(200);

  console.log("\n=== Testing POST /api/v1/auth/refresh ===");
  await sendRequest("Refresh: missing body", "/api/v1/auth/refresh", { method: "POST" });
  await sendRequest("Refresh: empty JSON body", "/api/v1/auth/refresh", { method: "POST", body: {} });
  await sendRequest("Refresh: malformed token", "/api/v1/auth/refresh", { method: "POST", body: { refreshToken: "invalid.jwt.token" } });
  if (refreshToken) {
    await sendRequest("Refresh: valid refresh token", "/api/v1/auth/refresh", { method: "POST", body: { refreshToken } });
  }
  // Also check /refresh-token endpoint alias
  await sendRequest("Refresh-token alias: empty JSON body", "/api/v1/auth/refresh-token", { method: "POST", body: {} });

  await sleep(200);

  console.log("\n=== Testing POST /api/v1/auth/reset-password ===");
  await sendRequest("Reset password: no auth header", "/api/v1/auth/reset-password", { method: "POST", body: { password: "NewPassword123!" } });
  await sendRequest("Reset password: invalid Bearer token", "/api/v1/auth/reset-password", {
    method: "POST",
    token: "invalid-token",
    body: { password: "NewPassword123!" }
  });

  if (studentToken) {
    await sendRequest("Reset password: authenticated student, missing body", "/api/v1/auth/reset-password", {
      method: "POST",
      token: studentToken,
      body: {}
    });
    await sendRequest("Reset password: authenticated student, weak password", "/api/v1/auth/reset-password", {
      method: "POST",
      token: studentToken,
      body: { password: "weak" }
    });
    // Note: Do not actually reset password to avoid modifying state, but we can test invalid strength:
    await sendRequest("Reset password: authenticated student, password missing special char", "/api/v1/auth/reset-password", {
      method: "POST",
      token: studentToken,
      body: { password: "Password123" }
    });
  }

  if (adminToken) {
    await sendRequest("Reset password: admin forbidden test", "/api/v1/auth/reset-password", {
      method: "POST",
      token: adminToken,
      body: { password: "StrongPassword123!" }
    });
  }

  await sleep(200);

  console.log("\n=== Testing POST /api/v1/auth/first-time-login ===");
  await sendRequest("First time login: POST empty body", "/api/v1/auth/first-time-login", { method: "POST", body: {} });
  await sendRequest("First time login: POST with body", "/api/v1/auth/first-time-login", {
    method: "POST",
    body: { email: "student.it@unimate.com", rollNumber: "R-001" }
  });
  await sendRequest("First time login: GET method", "/api/v1/auth/first-time-login", { method: "GET" });

  await sleep(200);

  console.log("\n=== Testing POST /api/v1/auth/logout ===");
  await sendRequest("Logout: unauthenticated", "/api/v1/auth/logout", { method: "POST" });
  await sendRequest("Logout: with student token", "/api/v1/auth/logout", { method: "POST", token: studentToken || undefined });

  console.log("\n=== Summary Table ===");
  console.log(JSON.stringify(results, null, 2));
}

run().catch(console.error);
