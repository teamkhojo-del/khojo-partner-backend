import { createServer } from "node:http";
import pg from "pg";
import { config } from "./config.js";
import { makeStore } from "../app/connect-server.js";
import { relay } from "../app/relay.js";
import { validData } from "../app/partnerData.js";
const pool = new pg.Pool({ ...config(), max: 5 });
pool.on("error", (e) =>
  console.error("PostgreSQL connection interrupted", e.code),
);
const rooms = makeStore();
const store = {
  ...rooms,
  async write(key, data, etag) {
    if (!key.startsWith("reports/")) return rooms.write(key, data, etag);
    await pool.query(
      "INSERT INTO partner.reports(id,subject,business,reason,details) VALUES ($1,$2,$3,$4,$5)",
      [data.id, data.subject, data.business, data.reason, data.details],
    );
    return true;
  },
};
const fields =
  "revision,saved_at AS saved,coalesce(jsonb_array_length(payload->'bookings'),0) AS bookings";
const allowed = new Set([
  "https://localhost",
  "capacitor://localhost",
  "http://localhost",
  "http://127.0.0.1:5274",
  "http://localhost:5274",
]);
const app = createServer(async (req, res) => {
  const send = (status, body) =>
    res
      .writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      })
      .end(JSON.stringify(body));
  try {
    if (
      ![
        "127.0.0.1:4317",
        "localhost:4317",
        "localhost:5274",
        "127.0.0.1:5274",
      ].includes(req.headers.host) ||
      (req.headers.origin && !allowed.has(req.headers.origin))
    )
      return send(403, { error: "Local clients only." });
    if (req.method === "GET" && req.url === "/health") {
      const { rows } = await pool.query(
        "SELECT current_database() AS database," +
          fields +
          " FROM partner.workspace",
      );
      if (!rows[0]) throw Error();
      return send(200, { ok: true, service: "khojo-partner", ...rows[0] });
    }
    if (
      req.method !== "POST" ||
      !req.headers["content-type"]?.startsWith("application/json")
    )
      return send(405, { error: "Expected JSON POST." });
    const parts = [];
    let bytes = 0;
    for await (const b of req) {
      bytes += b.length;
      if (bytes > (req.url === "/api/connect" ? 90000 : 8000000))
        return send(413, { error: "Payload too large." });
      parts.push(b);
    }
    let data;
    try {
      data = JSON.parse(Buffer.concat(parts).toString());
    } catch {
      return send(400, { error: "Invalid request." });
    }
    if (req.url === "/api/connect") return send(200, await relay(data, store));
    if (req.url !== "/api/partner")
      return send(404, { error: "Unknown resource." });
    if (data?.op === "status" || data?.op === "load") {
      const { rows } = await pool.query(
        "SELECT " +
          fields +
          (data.op === "load" ? ",payload" : "") +
          " FROM partner.workspace",
      );
      return send(200, rows[0]);
    }
    if (
      data?.op !== "save" ||
      !Number.isInteger(data.revision) ||
      data.revision < 0 ||
      !validData(data.payload)
    )
      return send(422, {
        error: "Check the business, listing and booking fields.",
      });
    const { rows } = await pool.query(
      "UPDATE partner.workspace SET revision=revision+1,saved_at=now(),payload=$1::jsonb WHERE revision=$2 RETURNING " +
        fields,
      [JSON.stringify(data.payload), data.revision],
    );
    if (!rows.length)
      return send(409, {
        error:
          "Another device saved changes. Load the latest version before saving.",
      });
    return send(200, rows[0]);
  } catch (e) {
    console.error("Request failed", e.code || e.name);
    return send(503, {
      error:
        "Partner API could not complete the request. Check PostgreSQL and the backend window.",
    });
  }
});
app.on("error", (e) => {
  console.error("Partner API could not start on 4317.", e.code);
  process.exitCode = 1;
  pool.end();
});
await pool.query("SELECT revision FROM partner.workspace");
app.listen(4317, "127.0.0.1", () =>
  console.log("Khojo Partner API ready at http://127.0.0.1:4317/health"),
);
