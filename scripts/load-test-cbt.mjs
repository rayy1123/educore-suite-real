/**
 * P1 Concurrent Load & Latency Benchmark for EduCore Suite.
 *
 * Exercises concurrent authenticated CBT + Attendance + Dashboard requests against
 * a running Next.js production server (`npx next start`) without modifying real exam data.
 *
 * Usage:
 *   LOAD_BASE_URL=http://127.0.0.1:3100 CONCURRENCY=30 DURATION_SEC=12 node scripts/load-test-cbt.mjs
 */

const baseUrl = (process.env.LOAD_BASE_URL ?? "http://127.0.0.1:3100").replace(/\/+$/, "");
const concurrency = Math.max(1, Number(process.env.CONCURRENCY ?? 30));
const durationMs = Math.max(2000, Number(process.env.DURATION_SEC ?? 12) * 1000);
const demoPassword = process.env.E2E_DEMO_PASSWORD ?? "EduCore2026!";

async function loginSession(roleCode, identifier) {
  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roleCode, identifier, password: demoPassword }),
  });
  if (!res.ok) {
    throw new Error(`Login failed for ${roleCode} (${identifier}): HTTP ${res.status}`);
  }
  const setCookie = res.headers.get("set-cookie") ?? "";
  const match = setCookie.match(/educore_session=([^;]+)/);
  if (!match) {
    throw new Error(`Missing educore_session cookie for ${identifier}`);
  }
  return `educore_session=${match[1]}`;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx] * 10) / 10;
}

async function run() {
  console.log(`Starting EduCore Load Benchmark -> ${baseUrl} (concurrency=${concurrency}, duration=${durationMs / 1000}s)`);

  const [studentCookie, teacherCookie] = await Promise.all([
    loginSession("SISWA", "2026001"),
    loginSession("GURU", "198501012010011001"),
  ]);

  const endpoints = [
    { name: "CBT Exams (Siswa)", path: "/api/v1/cbt/exams?limit=20", cookie: studentCookie },
    { name: "Dashboard Summary (Siswa)", path: "/api/v1/dashboard/summary", cookie: studentCookie },
    { name: "Attendance Scope (Siswa)", path: "/api/v1/attendance/scope", cookie: studentCookie },
    { name: "Tasks Feed (Siswa)", path: "/api/v1/tasks?limit=20", cookie: studentCookie },
    { name: "CBT Exams (Guru)", path: "/api/v1/cbt/exams?limit=20", cookie: teacherCookie },
    { name: "Proctoring Rooms (Guru)", path: "/api/v1/cbt/proctoring/my-rooms", cookie: teacherCookie },
  ];

  const latencies = [];
  const statusCounts = {};
  let totalRequests = 0;
  let errorCount = 0;
  const startedAt = performance.now();
  const endsAt = startedAt + durationMs;

  async function worker(workerId) {
    let i = workerId;
    while (performance.now() < endsAt) {
      const target = endpoints[i % endpoints.length];
      i += 1;
      const reqStart = performance.now();
      try {
        const res = await fetch(`${baseUrl}${target.path}`, {
          headers: { Cookie: target.cookie },
        });
        await res.arrayBuffer();
        const elapsed = performance.now() - reqStart;
        latencies.push(elapsed);
        totalRequests += 1;
        statusCounts[res.status] = (statusCounts[res.status] ?? 0) + 1;
        if (!res.ok) errorCount += 1;
      } catch {
        const elapsed = performance.now() - reqStart;
        latencies.push(elapsed);
        totalRequests += 1;
        errorCount += 1;
        statusCounts.NETWORK_ERR = (statusCounts.NETWORK_ERR ?? 0) + 1;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, (_, idx) => worker(idx)));
  const totalElapsedSec = (performance.now() - startedAt) / 1000;
  latencies.sort((a, b) => a - b);

  const summary = {
    baseUrl,
    concurrency,
    durationSec: Math.round(totalElapsedSec * 100) / 100,
    totalRequests,
    reqPerSec: Math.round((totalRequests / totalElapsedSec) * 10) / 10,
    errorCount,
    errorRatePct: totalRequests > 0 ? Math.round((errorCount / totalRequests) * 10000) / 100 : 0,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    maxMs: latencies.length ? Math.round(latencies[latencies.length - 1] * 10) / 10 : 0,
    statusCounts,
  };

  console.log("LOAD_BENCHMARK_RESULT=" + JSON.stringify(summary, null, 2));
  if (summary.errorCount > 0 || summary.totalRequests === 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
