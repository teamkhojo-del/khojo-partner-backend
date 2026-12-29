import { readFileSync } from "node:fs";
export const file = new URL("./.local/connection.json", import.meta.url);
export const database = "khojo_partner_dev",
  user = "khojo_partner_local";
export function config() {
  const { port, password } = JSON.parse(readFileSync(file, "utf8"));
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !/^[a-f0-9]{64}$/.test(password)
  )
    throw Error("Invalid local configuration.");
  return {
    host: "127.0.0.1",
    database,
    user,
    port,
    password,
    connectionTimeoutMillis: 5000,
    ssl: false,
  };
}
