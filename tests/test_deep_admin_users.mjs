// test_deep_admin_users.mjs
// Full matrix testing of Users, Profiles & Administration:
// Auth enforcement (401/403), Parameter/ID validation (400), 404 handling, and response schema checks.

process.env.DATABASE_URL = '***REDACTED***ql://***REDACTED***.jtrdbbpocosccpykndjk:***REDACTED***@aws-1-ap-northeast-2.pooler.supabase.com:5432/***REDACTED***';
process.env.JWT_SECRET = '***REDACTED***';
process.env.NODE_ENV = 'development';

const jwt = (await import('jsonwebtoken')).default;
const app = (await import('../src/app.js')).default;

let server;
let baseUrl;

// Known user IDs from database
const USERS = {
  admin: {
    id: '10000000-0000-0000-0000-000000000002',
    email: 'admin@unimate.com',
    role: 'admin',
  },
  teacher: {
    id: '10000000-0000-0000-0000-000000000004',
    email: 'teacher2@unimate.com',
    role: 'teacher',
  },
  student: {
    id: '10000000-0000-0000-0000-000000000005',
    email: 'student1@unimate.com',
    role: 'student',
  },
  superadmin: {
    id: '10000000-0000-0000-0000-000000000001', // hypothetical or synthetic super_admin
    email: 'superadmin@unimate.com',
    role: 'super_admin',
  }
};

function makeToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

const tokens = {
  admin: makeToken(USERS.admin),
  teacher: makeToken(USERS.teacher),
  student: makeToken(USERS.student),
  superadmin: makeToken(USERS.superadmin),
};

const results = [];

async function callApi(label, method, path, roleOrToken, body, expectedStatus) {
  let token = null;
  if (roleOrToken) {
    token = tokens[roleOrToken] || roleOrToken;
  }

  const url = `${baseUrl}${path}`;
  const start = performance.now();
  let status = 0;
  let resBody = null;
  let error = null;

  try {
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    status = res.status;
    resBody = await res.json().catch(() => null);
  } catch (err) {
    error = err.message;
  }
  const duration = Math.round(performance.now() - start);

  // Schema validation
  let schemaOk = false;
  if (status >= 200 && status < 300) {
    schemaOk = resBody && resBody.success === true && 'data' in resBody;
  } else {
    schemaOk = resBody && resBody.success === false && resBody.error && typeof resBody.error.message === 'string';
  }

  const statusMatch = expectedStatus ? status === expectedStatus : true;

  const item = {
    label,
    method,
    path,
    asRole: roleOrToken || 'unauthenticated',
    status,
    expectedStatus,
    statusMatch,
    duration,
    schemaOk,
    response: resBody,
  };
  results.push(item);

  const statusTag = statusMatch ? `[${status} OK]` : `[${status} EXPECTED ${expectedStatus} FAIL]`;
  console.log(`${statusTag} ${method.padEnd(6)} ${path.padEnd(42)} (${roleOrToken || 'none'}) - ${label} | Schema: ${schemaOk ? 'PASS' : 'FAIL'}`);
  return item;
}

async function run() {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });

  console.log('Test server running at:', baseUrl);

  console.log('\n=== SECTION 1: AUTHENTICATION ENFORCEMENT (401) ===');
  await callApi('Unauthenticated GET /users', 'GET', '/api/v1/users', null, null, 401);
  await callApi('Unauthenticated GET /users/me', 'GET', '/api/v1/users/me', null, null, 401);
  await callApi('Unauthenticated GET /students', 'GET', '/api/v1/students', null, null, 401);
  await callApi('Unauthenticated GET /students/me', 'GET', '/api/v1/students/me', null, null, 401);
  await callApi('Unauthenticated GET /teachers', 'GET', '/api/v1/teachers', null, null, 401);
  await callApi('Unauthenticated GET /teachers/me', 'GET', '/api/v1/teachers/me', null, null, 401);
  await callApi('Unauthenticated GET /admins', 'GET', '/api/v1/admins', null, null, 401);
  await callApi('Unauthenticated GET /departments', 'GET', '/api/v1/departments', null, null, 401);
  await callApi('Malformed token GET /users/me', 'GET', '/api/v1/users/me', 'invalid.token', null, 401);

  console.log('\n=== SECTION 2: ROLE-BASED ACCESS CONTROL (403 FORBIDDEN vs 200 OK) ===');
  // Users endpoints
  await callApi('Student accesses Admin-only GET /users', 'GET', '/api/v1/users', 'student', null, 403);
  await callApi('Teacher accesses Admin-only GET /users', 'GET', '/api/v1/teachers', 'teacher', null, 403);
  await callApi('Admin accesses GET /users', 'GET', '/api/v1/users', 'admin', null, 200);
  await callApi('Any authenticated accesses GET /users/me (Admin)', 'GET', '/api/v1/users/me', 'admin', null, 200);
  await callApi('Any authenticated accesses GET /users/me (Student)', 'GET', '/api/v1/users/me', 'student', null, 200);
  await callApi('Any authenticated accesses GET /users/me (Teacher)', 'GET', '/api/v1/users/me', 'teacher', null, 200);

  // Student endpoints
  await callApi('Student accesses GET /students/me', 'GET', '/api/v1/students/me', 'student', null, 200);
  await callApi('Teacher accesses Student-only GET /students/me', 'GET', '/api/v1/students/me', 'teacher', null, 403);
  await callApi('Admin accesses Student-only GET /students/me', 'GET', '/api/v1/students/me', 'admin', null, 403);
  await callApi('Student accesses Admin-only GET /students', 'GET', '/api/v1/students', 'student', null, 403);
  await callApi('Teacher accesses Admin-only GET /students', 'GET', '/api/v1/students', 'teacher', null, 403);
  await callApi('Admin accesses GET /students', 'GET', '/api/v1/students', 'admin', null, 200);

  // Teacher endpoints
  await callApi('Teacher accesses GET /teachers/me', 'GET', '/api/v1/teachers/me', 'teacher', null, 200);
  await callApi('Student accesses Teacher-only GET /teachers/me', 'GET', '/api/v1/teachers/me', 'student', null, 403);
  await callApi('Admin accesses Teacher-only GET /teachers/me', 'GET', '/api/v1/teachers/me', 'admin', null, 403);
  await callApi('Student accesses Admin-only GET /teachers', 'GET', '/api/v1/teachers', 'student', null, 403);
  await callApi('Admin accesses GET /teachers', 'GET', '/api/v1/teachers', 'admin', null, 200);

  // Admin endpoints
  await callApi('Student accesses Admin-only GET /admins', 'GET', '/api/v1/admins', 'student', null, 403);
  await callApi('Teacher accesses Admin-only GET /admins', 'GET', '/api/v1/admins', 'teacher', null, 403);
  await callApi('Admin accesses GET /admins', 'GET', '/api/v1/admins', 'admin', null, 200);
  await callApi('Admin accesses GET /admins/me', 'GET', '/api/v1/admins/me', 'admin', null, 200);
  await callApi('Admin attempts DELETE /admins/:id (Requires Super Admin)', 'DELETE', '/api/v1/admins/10000000-0000-0000-0000-000000000002', 'admin', null, 403);

  // Department endpoints
  await callApi('Student accesses public authenticated GET /departments', 'GET', '/api/v1/departments', 'student', null, 200);
  await callApi('Teacher accesses public authenticated GET /departments', 'GET', '/api/v1/departments', 'teacher', null, 200);
  await callApi('Admin accesses public authenticated GET /departments', 'GET', '/api/v1/departments', 'admin', null, 200);
  await callApi('Student attempts POST /departments', 'POST', '/api/v1/departments', 'student', { name: "Test Dept", code: "TD" }, 403);
  await callApi('Teacher attempts POST /departments', 'POST', '/api/v1/departments', 'teacher', { name: "Test Dept", code: "TD" }, 403);

  console.log('\n=== SECTION 3: PARAMETER & ID VALIDATION (400 BAD REQUEST) ===');
  await callApi('Invalid UUID parameter GET /users/invalid-uuid', 'GET', '/api/v1/users/invalid-uuid', 'admin', null, 400);
  await callApi('Invalid UUID parameter GET /students/not-a-guid', 'GET', '/api/v1/students/not-a-guid', 'admin', null, 400);
  await callApi('Invalid UUID parameter GET /teachers/12345', 'GET', '/api/v1/teachers/12345', 'admin', null, 400);
  await callApi('Invalid UUID parameter GET /admins/xyz', 'GET', '/api/v1/admins/xyz', 'admin', null, 400);
  await callApi('Non-numeric ID GET /departments/not-a-number', 'GET', '/api/v1/departments/not-a-number', 'admin', null, 400);
  await callApi('Unexpected query param GET /users/me?extra=val', 'GET', '/api/v1/users/me?extra=val', 'admin', null, 400);
  await callApi('Unexpected query param GET /students/me?unexpected=true', 'GET', '/api/v1/students/me?unexpected=true', 'student', null, 400);
  await callApi('Unexpected query param GET /teachers/me?bogus=1', 'GET', '/api/v1/teachers/me?bogus=1', 'teacher', null, 400);

  console.log('\n=== SECTION 4: NON-EXISTENT ENTITY HANDLING (404 NOT FOUND) ===');
  const NON_EXISTENT_UUID = '00000000-0000-0000-0000-000000000000';
  await callApi('Non-existent user GET /users/:id', 'GET', `/api/v1/users/${NON_EXISTENT_UUID}`, 'admin', null, 404);
  await callApi('Non-existent student GET /students/:id', 'GET', `/api/v1/students/${NON_EXISTENT_UUID}`, 'admin', null, 404);
  await callApi('Non-existent teacher GET /teachers/:id', 'GET', `/api/v1/teachers/${NON_EXISTENT_UUID}`, 'admin', null, 404);
  await callApi('Non-existent admin GET /admins/:id', 'GET', `/api/v1/admins/${NON_EXISTENT_UUID}`, 'admin', null, 404);
  await callApi('Non-existent department GET /departments/999999', 'GET', '/api/v1/departments/999999', 'admin', null, 404);

  console.log('\n=== SECTION 5: UNMAPPED ROUTES & CONTRACT DISCREPANCIES ===');
  await callApi('POST /students (documented in swagger but unmapped)', 'POST', '/api/v1/students', 'admin', { user_id: NON_EXISTENT_UUID, roll_number: 'R1' }, 404);
  await callApi('POST /teachers (documented in swagger but unmapped)', 'POST', '/api/v1/teachers', 'admin', { user_id: NON_EXISTENT_UUID, employee_id: 'E1' }, 404);
  await callApi('POST /admins (unmapped method)', 'POST', '/api/v1/admins', 'admin', { user_id: NON_EXISTENT_UUID, admin_id: 'A1' }, 404);

  server.close();
  console.log('\n=== TESTING COMPLETED ===');
  const passed = results.filter(r => r.statusMatch && r.schemaOk).length;
  console.log(`Total tests: ${results.length} | Passed: ${passed} | Failed: ${results.length - passed}`);
  process.exit(0);
}

run();
