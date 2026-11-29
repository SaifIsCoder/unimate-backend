import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, describe, it, mock } from "node:test";
import jwt from "jsonwebtoken";
import app from "../src/app.js";
import { pool } from "../src/config/db.js";
import env from "../src/config/env.js";

const httpFetch = globalThis.fetch;
const briefingPath = "/ai/briefing";
const announcementsPath = "/ai/announcements/summary";
const originalGeminiKey = env.geminiApiKey;
const originalGeminiModel = env.geminiModel;
const date = new Date();
const day = date.toISOString().slice(0, 10);
const weekday = new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "UTC" }).format(date);
const fixtureKey = randomUUID().slice(0, 8);
const spring = `Spring ${fixtureKey}`;
const fall = `Fall ${fixtureKey}`;

describe("Authenticated AI summaries", () => {
  let client;
  let server;
  let origin;
  let studentA;
  let studentB;
  let noRecords;
  let admin;
  const noticeIds = {};

  const request = (path, user, options = {}) => httpFetch(origin + path, {
    ...options,
    headers: user ? { Authorization: `Bearer ${user.token}`, ...options.headers } : options.headers,
  });

  async function insertOne(sql, values) {
    const { rows: [row] } = await client.query(sql + " RETURNING id", values);
    return row.id;
  }

  const department = (prefix) => insertOne(
    "INSERT INTO departments (name, code) VALUES ($1, $2)",
    [`Test ${prefix} ${fixtureKey}`, prefix + fixtureKey],
  );

  async function createUser(role, departmentId) {
    const email = `ai-${randomUUID()}@example.test`;
    const id = await insertOne(
      "INSERT INTO users (email, password_hash, role, is_active) VALUES ($1, $2, $3, true)",
      [email, "unused-by-token-tests", role],
    );
    const studentId = role === "student" ? await insertOne(
      "INSERT INTO students (user_id, roll_number, batch, department_id) VALUES ($1, $2, 2026, $3)",
      [id, randomUUID(), departmentId],
    ) : null;
    return { id, studentId, token: jwt.sign({ id }, env.jwtSecret, { expiresIn: "10m" }) };
  }

  async function createOffering(student, semester, title) {
    const course = await insertOne(
      "INSERT INTO courses (code, title, credit_hours) VALUES ($1, $2, 3)",
      [randomUUID(), title],
    );
    const offering = await insertOne(
      "INSERT INTO course_offerings (course_id, semester, section, capacity) VALUES ($1, $2, 'A', 30)",
      [course, semester],
    );
    const enrollment = await insertOne(
      "INSERT INTO enrollments (student_id, offering_id, status) VALUES ($1, $2, 'enrolled')",
      [student.studentId, offering],
    );
    return { offering, enrollment };
  }

  const schedule = (offering, start, end, room) => insertOne(
    "INSERT INTO schedules (offering_id, day_of_week, start_time, end_time, room) VALUES ($1, $2, $3, $4, $5)",
    [offering, weekday, start, end, room],
  );

  const exception = (offering, scheduleId, type, start, end, room) => client.query(
    `INSERT INTO schedule_exceptions (offering_id, schedule_id, date, exception_type, new_start_time, new_end_time, new_room)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [offering, scheduleId, day, type, start, end, room],
  );

  async function notice(title, options = {}) {
    const { dept = null, semester = null, offering = null, legacy = null, hoursAgo = 2, type = "general" } = options;
    const id = await insertOne(
      `INSERT INTO announcements (author_id, title, content, department_id, semester, offering_id, type, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW() - $8::int * INTERVAL '1 hour')`,
      [options.authorId, title, `Details for ${title}.`, dept, semester, legacy, type, hoursAgo],
    );
    noticeIds[title] = id;
    if (offering) {
      await client.query("INSERT INTO announcement_offerings (announcement_id, offering_id) VALUES ($1, $2)", [id, offering]);
    }
  }

  before(async () => {
    env.geminiApiKey = "";
    env.geminiModel = "";

    client = await pool.connect();
    await client.query("BEGIN");

    const deptA = await department("A");
    const deptB = await department("B");
    studentA = await createUser("student", deptA);
    studentB = await createUser("student", deptA);
    noRecords = await createUser("student", null);
    admin = await createUser("admin");
    const authorId = admin.id;

    const moved = await createOffering(studentA, spring, "Moved Seminar");
    const cancelled = await createOffering(studentA, spring, "Cancelled Lecture");
    const other = await createOffering(studentB, fall, "Other Student Lab");
    await client.query(
      "INSERT INTO enrollments (student_id, offering_id, status) VALUES ($1, $2, 'dropped')",
      [studentA.studentId, other.offering],
    );

    const originalSlot = await schedule(moved.offering, "09:00", "10:00", "Original Room");
    const cancelledSlot = await schedule(cancelled.offering, "11:00", "12:00", "Cancelled Room");
    await schedule(other.offering, "08:00", "09:00", "Private Room");
    await exception(moved.offering, originalSlot, "rescheduled", "13:00", "14:00", "New Room");
    await exception(cancelled.offering, cancelledSlot, "cancelled", null, null, null);
    // A duplicate effective slot and a separate make-up class for the same offering.
    await exception(moved.offering, null, "extra", "13:00", "14:00", "New Room");
    await exception(moved.offering, null, "extra", "15:00", "16:00", "Extra Room");

    await client.query(
      `INSERT INTO assignments (offering_id, title, due_date, total_points)
       VALUES ($1, 'Student A report', NOW() + INTERVAL '2 days', 100),
              ($2, 'Student B report', NOW() + INTERVAL '2 days', 100)`,
      [moved.offering, other.offering],
    );
    await client.query(
      `INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score)
       VALUES ($1, 'midterm', 'Student A midterm', 24, 30)`,
      [moved.enrollment],
    );

    await notice("Department bulletin", { authorId, dept: deptA });
    await notice("Other department only", { authorId, dept: deptB, hoursAgo: 0, type: "urgent" });
    await notice("Other department despite same offering", {
      authorId, dept: deptB, offering: moved.offering, hoursAgo: 0, type: "urgent",
    });
    await notice("Seminar instructions", {
      authorId, dept: deptA, semester: spring, offering: moved.offering, hoursAgo: 1, type: "academic",
    });
    await notice("Spring semester only", { authorId, semester: spring });
    await notice("Lab instructions", { authorId, offering: other.offering, hoursAgo: 0, type: "urgent" });
    await notice("Fall semester only", { authorId, semester: fall });
    await notice("Legacy seminar notice", { authorId, legacy: moved.offering });
    await notice("Different semester despite same offering", {
      authorId, semester: fall, offering: moved.offering, hoursAgo: 0, type: "urgent",
    });
    await notice("Expired seminar notice", {
      authorId, offering: moved.offering, hoursAgo: 49, type: "urgent",
    });
    await notice("Untargeted notice", { authorId, hoursAgo: 0, type: "urgent" });

    // Use the real schema and queries, including authentication, inside one
    // rollback-only fixture transaction. Serialize queries for this connection.
    let pending = Promise.resolve();
    mock.method(pool, "query", (...args) => {
      const result = pending.then(() => client.query(...args));
      pending = result.catch(() => {});
      return result;
    });

    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    origin = `http://127.0.0.1:${server.address().port}/api/v1`;
  });

  after(async () => {
    env.geminiApiKey = originalGeminiKey;
    env.geminiModel = originalGeminiModel;
    mock.restoreAll();
    if (server) await new Promise((resolve) => server.close(resolve));
    if (client) {
      try {
        await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    }
    await pool.end();
  });

  for (const path of [briefingPath, announcementsPath]) {
    it(`requires student authentication for ${path}`, async () => {
      const unauthenticated = await request(path, null);
      assert.equal(unauthenticated.status, 401);
      assert.equal((await unauthenticated.json()).success, false);
      const forbidden = await request(path, admin);
      assert.equal(forbidden.status, 403);
      assert.equal((await forbidden.json()).success, false);
    });
  }

  it("resolves the effective timetable once and shows the student's own task and grade records", async () => {
    const response = await request(briefingPath, studentA);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const { data } = await response.json();
    assert.equal(data.source, "rules");
    assert.equal(data.sections.attendance, null);
    assert.match(data.sections.grades, /Current CGPA: .*Courses with grades recorded: 1\./);
    assert.match(data.sections.tasks, /Student A report/);
    assert.match(data.briefContent, /Moved Seminar at 13:00–14:00 in New Room/);
    assert.match(data.sections.schedule, /Moved Seminar at 15:00–16:00 in Extra Room/);
    assert.equal(data.sections.schedule.match(/13:00/g).length, 1);
    assert.doesNotMatch(data.briefContent, /09:00|Original Room|Cancelled Lecture|Other Student Lab|Student B report/);

    const timetableResponse = await request("/schedules/my/today", studentA);
    assert.equal(timetableResponse.status, 200);
    const { data: timetable } = await timetableResponse.json();
    assert.deepEqual(
      timetable.filter((slot) => !slot.isCancelled).map((slot) => slot.start_time.slice(0, 5)),
      ["13:00", "15:00"],
    );
  });

  it("ignores supplied student identifiers and keeps briefing data scoped to the JWT", async () => {
    const response = await request(`${briefingPath}?studentId=${studentA.studentId}`, studentB);
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.match(data.briefContent, /Other Student Lab/);
    assert.match(data.sections.tasks, /Student B report/);
    assert.doesNotMatch(data.briefContent, /Moved Seminar|Student A report/);
    assert.equal(data.sections.grades, null);
  });

  it("shares department, offering, and semester visibility with the feed and enforces the 48-hour cutoff", async () => {
    const response = await request(announcementsPath, studentA);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const { data } = await response.json();
    assert.deepEqual(data, {
      summary: "Review “Seminar instructions”. Details for Seminar instructions.",
      source: "rules",
      hasData: true,
    });

    const feedResponse = await request("/announcements", studentA);
    assert.equal(feedResponse.status, 200);
    const { data: feed } = await feedResponse.json();
    assert.deepEqual(new Set(feed.data.map(({ id }) => id)), new Set([
      noticeIds["Department bulletin"],
      noticeIds["Seminar instructions"],
      noticeIds["Spring semester only"],
      noticeIds["Legacy seminar notice"],
      noticeIds["Expired seminar notice"],
    ]));

    const otherResponse = await request(`${announcementsPath}?studentId=${studentA.studentId}`, studentB);
    assert.equal(otherResponse.status, 200);
    const { data: other } = await otherResponse.json();
    assert.match(other.summary, /Lab instructions/);
    assert.doesNotMatch(other.summary, /Seminar|Spring/);
  });

  it("returns honest empty results without a Gemini key or academic records", async () => {
    const brief = await request(briefingPath, noRecords);
    assert.equal(brief.status, 200);
    const { data: daily } = await brief.json();
    assert.equal(daily.source, "rules");
    assert.equal(daily.sections.schedule, "No classes are scheduled today.");
    assert.equal(daily.sections.tasks, "No outstanding assignments.");
    assert.equal(daily.sections.grades, null);
    assert.equal(daily.sections.attendance, null);

    const announcements = await request(announcementsPath, noRecords);
    assert.equal(announcements.status, 200);
    const { data: recent } = await announcements.json();
    assert.equal(recent.source, "rules");
    assert.equal(recent.hasData, false);
  });

  it("lists recorded CGPA and marks GPA projections unavailable without program credits", async () => {
    const response = await request("/ai/grades/projection", studentA, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetCgpa: 3.5 }),
    });
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(typeof data.currentCgpa, "number");
    assert.equal(data.remainingCredits, null);
    assert.equal(data.requiredGpa, null);
  });

  async function withProvider(t, fetchProvider, exercise) {
    env.geminiApiKey = "test-key";
    env.geminiModel = "test-model";
    t.mock.method(globalThis, "fetch", fetchProvider);
    try {
      await exercise();
    } finally {
      env.geminiApiKey = "";
      env.geminiModel = "";
    }
  }

  const providerJson = (value) => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
  }));

  it("falls back on provider errors and invalid provider response shapes", async (t) => {
    const results = [
      new Response(JSON.stringify({ error: { message: "Unavailable" } }), { status: 503 }),
      providerJson({ index: 999, summary: "Unverified provider text" }),
    ];
    await withProvider(t, async () => results.shift(), async () => {
      const brief = await request(briefingPath, studentA);
      assert.equal(brief.status, 200);
      const { data: daily } = await brief.json();
      assert.equal(daily.source, "rules");
      assert.match(daily.briefContent, /Moved Seminar/);

      const announcements = await request(announcementsPath, studentA);
      assert.equal(announcements.status, 200);
      const { data: recent } = await announcements.json();
      assert.equal(recent.source, "rules");
      assert.match(recent.summary, /Seminar instructions/);
      assert.doesNotMatch(recent.summary, /Unverified provider text/);
    });
    assert.equal(results.length, 0);
  });

  it("accepts only a valid highlight from Gemini and keeps the displayed facts server-derived", async (t) => {
    await withProvider(t, async (url, options) => {
      assert.match(url, /models\/test-model:generateContent$/);
      assert.ok(options.signal);
      const prompt = JSON.parse(options.body).contents[0].parts[0].text;
      assert.doesNotMatch(prompt, /Other Student Lab|Student B report|example\.test/);
      return providerJson({ index: 1, briefContent: "Unverified provider text" });
    }, async () => {
      const response = await request(briefingPath, studentA);
      assert.equal(response.status, 200);
      const { data } = await response.json();
      assert.equal(data.source, "gemini");
      assert.ok(data.briefContent.startsWith(data.sections.tasks));
      assert.match(data.briefContent, /Moved Seminar at 13:00/);
      assert.doesNotMatch(data.briefContent, /Unverified provider text/);
    });
  });

  it("sends only visible recent notices to Gemini and renders its validated selection", async (t) => {
    await withProvider(t, async (_url, options) => {
      const prompt = JSON.parse(options.body).contents[0].parts[0].text;
      const notices = JSON.parse(prompt.split("\nItems: ")[1]);
      const titles = notices.map(({ title }) => title);
      assert.deepEqual(new Set(titles), new Set([
        "Department bulletin", "Seminar instructions", "Spring semester only", "Legacy seminar notice",
      ]));
      return providerJson({ index: titles.indexOf("Legacy seminar notice") });
    }, async () => {
      const response = await request(announcementsPath, studentA);
      assert.equal(response.status, 200);
      const { data } = await response.json();
      assert.equal(data.source, "gemini");
      assert.match(data.summary, /Legacy seminar notice/);
    });
  });

  it("bounds provider latency and serves the rule-based briefing on timeout", async (t) => {
    let aborted = false;
    await withProvider(t, (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        aborted = true;
        reject(signal.reason);
      }, { once: true });
    }), async () => {
      const response = await request(briefingPath, studentA);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).data.source, "rules");
      assert.equal(aborted, true);
    });
  });
});
