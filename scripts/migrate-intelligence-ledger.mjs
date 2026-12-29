import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const DATABASE_ID = process.env.INTELLIGENCE_D1_DATABASE_ID || "05db4f5b-6f31-4447-afff-d30712436d29";
const API_BASE = "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID;
if (!ACCOUNT_ID || !API_TOKEN) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");

async function request(path, options = {}) {
  const response = await fetch(API_BASE + path, {
    method: options.method || "GET",
    headers: {
      Authorization: "Bearer " + API_TOKEN,
      "Content-Type": "application/json",
      ...(options.headers || {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw new Error("Cloudflare returned non-JSON: " + raw.slice(0, 500)); }
  if (!response.ok || data.success === false) throw new Error("Cloudflare D1 API failed (" + response.status + "): " + JSON.stringify(data.errors || data).slice(0, 1600));
  return data.result;
}

async function query(sql) {
  const result = await request("/d1/database/" + DATABASE_ID + "/query", { method: "POST", body: { sql } });
  if (!Array.isArray(result) || !result.length || result.some((step) => !step?.success)) throw new Error("D1 query failed: " + JSON.stringify(result).slice(0, 1200));
  return result[0];
}

const folder = new URL("../migrations/", import.meta.url);
const allowedMigrations = new Set([
  "0003_intelligence_ledger.sql",
  "0004_intelligence_ledger_receipts.sql",
  "0005_intelligence_ledger_snapshot_evidence.sql"
]);
const entries = (await readdir(folder)).filter((name) => allowedMigrations.has(name)).sort();

// Safe-by-default gate (repo standard): migrations mutate the database, so
// they require the explicit APPLY_MIGRATIONS=1 opt-in. Plan mode performs
// NO network calls at all — it only lists the migrations under consideration.
if (process.env.APPLY_MIGRATIONS !== "1") {
  console.log(JSON.stringify({
    validateOnly: true,
    databaseId: DATABASE_ID,
    migrations: entries,
    note: "Plan only: no database changes were made. Set APPLY_MIGRATIONS=1 to apply."
  }, null, 2));
  process.exit(0);
}

await query("CREATE TABLE IF NOT EXISTS crytoedge_schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
for (const name of entries) {
  const version = name.slice(0, 4);
  const known = await query("SELECT version FROM crytoedge_schema_migrations WHERE version='" + version + "'");
  if (known.results.length) {
    console.log("Migration " + name + " already recorded.");
    continue;
  }

  // The initial v1/v1.1 migrations were applied during the production bootstrap.
  // Detect those exact schema markers before recording them, so replays stay safe.
  if (version === "0003") {
    const tables = await query("SELECT name FROM sqlite_master WHERE type='table' AND name='intel_entities'");
    if (tables.results.length) {
      await query("INSERT OR IGNORE INTO crytoedge_schema_migrations(version) VALUES('0003')");
      console.log("Migration " + name + " detected as already applied.");
      continue;
    }
  }
  if (version === "0004") {
    const columns = await query("PRAGMA table_info(intel_observations)");
    const snapshotColumns = await query("PRAGMA table_info(intel_snapshots)");
    if (columns.results.some((column) => column.name === "content_hash") &&
        snapshotColumns.results.some((column) => column.name === "evidence_json")) {
      await query("INSERT OR IGNORE INTO crytoedge_schema_migrations(version) VALUES('0004')");
      console.log("Migration " + name + " detected as already applied.");
      continue;
    }
  }

  const sql = await readFile(new URL(name, folder), "utf8");
  await query(sql);
  await query("INSERT INTO crytoedge_schema_migrations(version) VALUES('" + version + "')");
  console.log("Applied " + name + ".");
}
const verified = await query("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'intel_%' ORDER BY name");
if (verified.results.length < 9) throw new Error("Intelligence Ledger schema is incomplete; found " + verified.results.length + " intel tables.");
console.log("Intelligence Ledger migrations verified: " + verified.results.length + " tables in " + DATABASE_ID + ".");
