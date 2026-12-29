import pg from "pg";
import { config } from "./config.js";
const db = new pg.Client(config());
await db.connect();
try {
  console.table(
    (
      await db.query(
        "SELECT current_database() AS database,current_user AS login,revision,saved_at,(SELECT count(*) FROM partner.businesses) AS businesses,(SELECT count(*) FROM partner.listings) AS listings,(SELECT count(*) FROM partner.bookings) AS bookings FROM partner.workspace",
      )
    ).rows,
  );
  console.table(
    (
      await db.query(
        "SELECT booking_id,booking_date::text,amount_inr,paid,status FROM partner.bookings ORDER BY booking_id DESC LIMIT 5",
      )
    ).rows,
  );
} finally {
  await db.end();
}
