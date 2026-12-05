import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const testFiles = [
  "academic_calculations.test.js",
  "academic-rules.test.js",
  "ai-summaries.test.js",
  "relational_db_integrity.test.js",
  "security_rbac_and_isolation.test.js",
  "security_hardening.test.js",
  "live_backend_e2e.test.js",
  "production-readiness.test.js",
];

const results = [];

async function runTestFile(file) {
  const filePath = path.join(__dirname, file);
  console.log(`\n==================================================`);
  console.log(`Running Suite: ${file}`);
  console.log(`==================================================`);

  const start = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--test", filePath], {
      cwd: path.resolve(__dirname, ".."),
      stdio: "inherit",
      env: { ...process.env, NODE_ENV: "test" },
    });

    child.on("close", (code) => {
      const duration = Date.now() - start;
      const passed = code === 0;
      results.push({ file, passed, code, duration });
      resolve({ file, passed, code, duration });
    });
  });
}

async function main() {
  const overallStart = Date.now();

  for (const file of testFiles) {
    await runTestFile(file);
  }

  const overallDuration = Date.now() - overallStart;

  console.log(`\n==================================================`);
  console.log(`OVERALL TEST EXECUTION SUMMARY`);
  console.log(`==================================================`);
  console.table(
    results.map((r) => ({
      "Test Suite": r.file,
      Status: r.passed ? "PASSED" : "FAILED",
      "Exit Code": r.code,
      "Duration (ms)": r.duration,
    }))
  );

  const allPassed = results.every((r) => r.passed);
  console.log(`Total Suites: ${results.length} | Passed: ${results.filter((r) => r.passed).length} | Failed: ${results.filter((r) => !r.passed).length}`);
  console.log(`Overall Execution Time: ${(overallDuration / 1000).toFixed(2)}s`);

  if (!allPassed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Runner encountered fatal error:", err);
  process.exit(1);
});
