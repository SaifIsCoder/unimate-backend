// test_admin_user_endpoints.mjs
// Comprehensive test suite for Users, Profiles & Administration endpoints

const LIVE_URL = "https://unimate-backend-ii19.onrender.com";

const liveResults = [];

async function testLiveRequest(group, label, path, options = {}) {
  const url = `${LIVE_URL}${path}`;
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

  // Schema verification
  let schemaCompliant = false;
  let schemaReason = "";

  if (error) {
    schemaCompliant = false;
    schemaReason = `Network Error: ${error}`;
  } else if (status >= 200 && status < 300) {
    if (body && body.success === true && "data" in body) {
      schemaCompliant = true;
      schemaReason = "{success: true, data: ...}";
    } else {
      schemaCompliant = false;
      schemaReason = `Invalid 2xx body structure: ${JSON.stringify(body || text).slice(0, 80)}`;
    }
  } else {
    if (body && body.success === false && body.error && typeof body.error.message === "string") {
      schemaCompliant = true;
      schemaReason = "{success: false, error: {message, type}}";
    } else {
      schemaCompliant = false;
      schemaReason = `Invalid error body structure: ${JSON.stringify(body || text).slice(0, 80)}`;
    }
  }

  const result = {
    group,
    label,
    method: options.method || "GET",
    path,
    status,
    duration,
    schemaCompliant,
    schemaReason,
    errorType: body?.error?.type,
    errorMessage: body?.error?.message,
    body: body || text.slice(0, 100),
  };

  liveResults.push(result);
  console.log(`[LIVE] [${result.status}] ${result.method.padEnd(6)} ${result.path.padEnd(42)} (${result.duration}ms) - ${label} | Schema: ${schemaCompliant ? "PASS" : "FAIL (" + schemaReason + ")"}`);
  return result;
}

export async function runLiveTests() {
  console.log("\n========================================================");
  console.log("  PHASE 1: LIVE BACKEND AUTH & ROUTING ENFORCEMENT");
  console.log("  Target: https://unimate-backend-ii19.onrender.com");
  console.log("========================================================\n");

  const endpoints = [
    // 1. Users Module
    { group: "Users", method: "GET", path: "/api/v1/users/me" },
    { group: "Users", method: "GET", path: "/api/v1/users" },
    { group: "Users", method: "POST", path: "/api/v1/users", body: { email: "test@example.com", password: "***REDACTED***", role: "student" } },
    { group: "Users", method: "GET", path: "/api/v1/users/10000000-0000-0000-0000-000000000002" },
    { group: "Users", method: "PATCH", path: "/api/v1/users/10000000-0000-0000-0000-000000000002", body: { is_active: true } },
    { group: "Users", method: "DELETE", path: "/api/v1/users/10000000-0000-0000-0000-000000000002" },

    // 2. Students Module
    { group: "Students", method: "GET", path: "/api/v1/students/me" },
    { group: "Students", method: "GET", path: "/api/v1/students/me/enrollments" },
    { group: "Students", method: "GET", path: "/api/v1/students" },
    { group: "Students", method: "GET", path: "/api/v1/students/semester/Fall2024" },
    { group: "Students", method: "GET", path: "/api/v1/students/10000000-0000-0000-0000-000000000005" },
    { group: "Students", method: "GET", path: "/api/v1/students/10000000-0000-0000-0000-000000000005/enrollments" },
    { group: "Students", method: "POST", path: "/api/v1/students", body: { user_id: "10000000-0000-0000-0000-000000000005", roll_number: "BSIT-99", batch: 2024 } },
    { group: "Students", method: "PATCH", path: "/api/v1/students/10000000-0000-0000-0000-000000000005", body: { batch: 2025 } },
    { group: "Students", method: "DELETE", path: "/api/v1/students/10000000-0000-0000-0000-000000000005" },

    // 3. Teachers Module
    { group: "Teachers", method: "GET", path: "/api/v1/teachers/me" },
    { group: "Teachers", method: "GET", path: "/api/v1/teachers/me/offerings" },
    { group: "Teachers", method: "GET", path: "/api/v1/teachers/me/analytics" },
    { group: "Teachers", method: "GET", path: "/api/v1/teachers" },
    { group: "Teachers", method: "GET", path: "/api/v1/teachers/10000000-0000-0000-0000-000000000004" },
    { group: "Teachers", method: "GET", path: "/api/v1/teachers/10000000-0000-0000-0000-000000000004/offerings" },
    { group: "Teachers", method: "POST", path: "/api/v1/teachers", body: { user_id: "10000000-0000-0000-0000-000000000004", employee_id: "EMP-99" } },
    { group: "Teachers", method: "PATCH", path: "/api/v1/teachers/10000000-0000-0000-0000-000000000004", body: { employee_id: "EMP-100" } },
    { group: "Teachers", method: "DELETE", path: "/api/v1/teachers/10000000-0000-0000-0000-000000000004" },

    // 4. Admins Module
    { group: "Admins", method: "GET", path: "/api/v1/admins/me" },
    { group: "Admins", method: "GET", path: "/api/v1/admins" },
    { group: "Admins", method: "GET", path: "/api/v1/admins/10000000-0000-0000-0000-000000000002" },
    { group: "Admins", method: "POST", path: "/api/v1/admins", body: { user_id: "10000000-0000-0000-0000-000000000002", admin_id: "ADM-99" } },
    { group: "Admins", method: "PATCH", path: "/api/v1/admins/10000000-0000-0000-0000-000000000002", body: { admin_id: "ADM-100" } },
    { group: "Admins", method: "DELETE", path: "/api/v1/admins/10000000-0000-0000-0000-000000000002" },

    // 5. Departments Module
    { group: "Departments", method: "GET", path: "/api/v1/departments" },
    { group: "Departments", method: "GET", path: "/api/v1/departments/1" },
    { group: "Departments", method: "POST", path: "/api/v1/departments", body: { name: "Software Engineering", code: "SE", description: "Dept SE" } },
    { group: "Departments", method: "PATCH", path: "/api/v1/departments/1", body: { name: "SE Updated" } },
    { group: "Departments", method: "DELETE", path: "/api/v1/departments/1" },
  ];

  console.log("--- Test Case A: Unauthenticated Requests (No Token) ---");
  for (const ep of endpoints) {
    await testLiveRequest(ep.group, "Unauthenticated (no auth header)", ep.path, { method: ep.method, body: ep.body });
  }

  console.log("\n--- Test Case B: Malformed Bearer Token ---");
  for (const ep of endpoints) {
    await testLiveRequest(ep.group, "Malformed token (Bearer invalid.token.xyz)", ep.path, {
      method: ep.method,
      token: "invalid.token.xyz",
      body: ep.body,
    });
  }

  console.log("\n--- Test Case C: Wrong Scheme & Empty Headers ---");
  await testLiveRequest("Users", "Wrong auth scheme (Basic)", "/api/v1/users/me", { headers: { Authorization: "Basic dXNlcjpwYXNz" } });
  await testLiveRequest("Users", "Empty Bearer header", "/api/v1/users/me", { headers: { Authorization: "Bearer " } });
  await testLiveRequest("Users", "Empty Authorization header", "/api/v1/users/me", { headers: { Authorization: "" } });
  await testLiveRequest("Departments", "Wrong auth scheme (Basic)", "/api/v1/departments", { headers: { Authorization: "Basic dXNlcjpwYXNz" } });
  await testLiveRequest("Students", "Wrong auth scheme (Token)", "/api/v1/students/me", { headers: { Authorization: "Token abcdef" } });

  console.log("\n--- Test Case D: Parameter Validation & Routing Probing on Live ---");
  // Test invalid UUID in param with malformed token
  await testLiveRequest("Users", "Invalid UUID parameter format '12345'", "/api/v1/users/12345", { token: "bad" });
  await testLiveRequest("Departments", "Non-numeric department ID 'abc'", "/api/v1/departments/abc", { token: "bad" });
  await testLiveRequest("Unknown", "Non-existent route /api/v1/unknown-route", "/api/v1/unknown-route", {});
}

runLiveTests();
