import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { file, config, user, database } from "./config.js";
// PowerShell sends a single base64-encoded UTF-8 password over stdin. It is never an argument, file or environment variable.
const password = Buffer.from(readFileSync(0, "utf8").trim(), "base64").toString(
  "utf8",
);
const port = Number(process.argv[2] || 5432);
const admin = {
  host: "127.0.0.1",
  port,
  user: process.argv[3] || "postgres",
  password,
  connectionTimeoutMillis: 6000,
  ssl: false,
};
async function run() {
  if (!password || !Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("Check PostgreSQL port and password.");
  const conn = new pg.Client({ ...admin, database: "postgres" });
  await conn.connect();
  try {
    const has = async (sql, params) =>
      (await conn.query(sql, params)).rowCount > 0;
    const hasRole = await has("SELECT 1 FROM pg_roles WHERE rolname=$1", [
      user,
    ]);
    const hasDb = await has("SELECT 1 FROM pg_database WHERE datname=$1", [
      database,
    ]);
    if (!existsSync(file)) {
      if (hasRole || hasDb)
        throw Error(
          "Name already exists. Reuse the original Partner folder with its backend/.local/connection.json. No existing database or login was changed.",
        );
      mkdirSync(new URL("./.local/", import.meta.url), {
        recursive: true,
        mode: 0o700,
      });
      writeFileSync(
        file,
        JSON.stringify({ port, password: randomBytes(32).toString("hex") }),
        { mode: 0o600, flag: "wx" },
      );
    }
    const app = config();
    if (app.port !== port)
      throw Error("This folder is already set up for another port.");
    if (hasDb && !hasRole)
      throw Error("Unexpected existing database. Stopping without changes.");
    if (!hasRole)
      await conn.query(
        "CREATE ROLE khojo_partner_local LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '" +
          app.password +
          "'",
      );
    if (hasRole) {
      const check = new pg.Client({
        ...app,
        database: hasDb ? database : "postgres",
      });
      await check.connect();
      try {
        if (hasDb) {
          const r = await check.query(
            "SELECT to_regclass('partner.workspace') IS NOT NULL AS ready",
          );
          if (!r.rows[0].ready)
            throw Error("Unrecognized database. Stopping without changes.");
        }
      } finally {
        await check.end();
      }
    }
    if (!hasDb) {
      await conn.query(
        "CREATE DATABASE khojo_partner_dev TEMPLATE template0 ENCODING 'UTF8'",
      );
      await conn.query("REVOKE ALL ON DATABASE khojo_partner_dev FROM PUBLIC");
      await conn.query(
        "GRANT CONNECT ON DATABASE khojo_partner_dev TO khojo_partner_local",
      );
    }
  } finally {
    await conn.end();
  }
  const db = new pg.Client({ ...admin, database });
  await db.connect();
  try {
    await db.query(
      readFileSync(new URL("./schema.sql", import.meta.url), "utf8"),
    );
  } finally {
    await db.end();
  }
  const probe = new pg.Client(config());
  await probe.connect();
  try {
    const { rows } = await probe.query(
      "SELECT current_database() AS db, current_user AS login,revision FROM partner.workspace",
    );
    console.log("PostgreSQL connected:", rows[0]);
  } finally {
    await probe.end();
  }
}
run().catch((e) => {
  console.error(
    "Partner setup stopped:",
    e.code || "",
    String(e.message).replaceAll(password || "___", "[hidden]"),
  );
  process.exitCode = 1;
});
