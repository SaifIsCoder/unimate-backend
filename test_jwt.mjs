import jwt from "jsonwebtoken";
import https from "https";
import pg from "pg";

const secret = "***REDACTED***";
const pool = new pg.Pool({
  connectionString: "***REDACTED***ql://***REDACTED***.jtrdbbpocosccpykndjk:***REDACTED***@aws-1-ap-northeast-2.pooler.supabase.com:5432/***REDACTED***"
});

async function run() {
  try {
    const res = await pool.query("SELECT id, email, role, is_active FROM users LIMIT 5");
    console.log("Users from DB:", res.rows);
    if (res.rows.length > 0) {
      const user = res.rows.find(u => u.role === "student") || res.rows[0];
      const token = jwt.sign({ id: user.id, role: user.role }, secret, { expiresIn: "1h" });
      console.log("Testing token for user:", user.email, user.role);

      const options = {
        hostname: "unimate-backend-ii19.onrender.com",
        path: "/api/v1/courses",
        method: "GET",
        headers: {
          "Authorization": "Bearer " + token
        }
      };

      const req = https.request(options, (apiRes) => {
        let body = "";
        apiRes.on("data", (chunk) => body += chunk);
        apiRes.on("end", () => {
          console.log("Status:", apiRes.statusCode);
          console.log("Response:", body);
          pool.end();
        });
      });
      req.end();
    }
  } catch (err) {
    console.error("DB error:", err);
    pool.end();
  }
}

run();
