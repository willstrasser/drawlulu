#!/usr/bin/env node
/**
 * One-off backfill: copy every prompt image still hosted on fal.ai into the
 * drawlulu-images Vercel Blob store and point prompts.image_url at the copy.
 * fal only guarantees media for 7 days; new images already go to Blob.
 *
 *   # dry run (default): checks every image, writes nothing
 *   DATABASE_URL=... BLOB_READ_WRITE_TOKEN=... npx tsx scripts/backfill-images-to-blob.ts
 *
 *   # apply: uploads and updates rows, writes an undo log
 *   ... npx tsx scripts/backfill-images-to-blob.ts --apply --log ./backfill-log.json
 *
 * Safe to re-run: only rows whose image_url is still on fal are touched, and
 * each update only lands if the row still has the URL that was copied. Dead
 * fal links are reported and left as they are. The log maps prompt id → old
 * and new URL, so the change can be reverted.
 *
 * Reads DATABASE_URL and BLOB_READ_WRITE_TOKEN from the environment only (no
 * .env loading), so the target database is always chosen explicitly.
 */

import { writeFileSync } from "fs";
import { neon } from "@neondatabase/serverless";
import { put } from "@vercel/blob";

const CONCURRENCY = 5;
const FAL_URL = /^https:\/\/([a-z0-9-]+\.)*fal\.(media|ai)\//i;

type Row = { id: string; image_url: string };
type Outcome =
  | { id: string; status: "moved"; from: string; to: string; bytes: number }
  | { id: string; status: "would-move"; from: string; bytes: number }
  | { id: string; status: "dead"; from: string; httpStatus: number | string }
  | { id: string; status: "changed"; from: string; to: string };

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

async function main() {
  const apply = process.argv.includes("--apply");
  const logPath = arg("--log");
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Set DATABASE_URL");
  if (apply && !process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error("Set BLOB_READ_WRITE_TOKEN to apply");
  }
  if (apply && !logPath) throw new Error("Pass --log <file> when applying");

  const host = new URL(databaseUrl).host;
  console.log(`${apply ? "APPLY" : "DRY RUN"} against ${host}`);

  const sql = neon(databaseUrl);
  const rows = (
    (await sql.query(
      `select id, image_url from prompts where image_url is not null order by created_at`,
    )) as Row[]
  ).filter((r) => FAL_URL.test(r.image_url));
  console.log(`${rows.length} prompt images on fal`);

  const outcomes: Outcome[] = [];
  let next = 0;
  async function worker() {
    while (next < rows.length) {
      const row = rows[next++]!;
      outcomes.push(await backfill(row));
      const done = outcomes.length;
      if (done % 25 === 0 || done === rows.length) {
        console.log(`  ${done}/${rows.length}`);
      }
    }
  }

  async function backfill(row: Row): Promise<Outcome> {
    const res = await fetch(row.image_url).catch((e: Error) => e);
    if (res instanceof Error || !res.ok) {
      const httpStatus = res instanceof Error ? res.message : res.status;
      return { id: row.id, status: "dead", from: row.image_url, httpStatus };
    }
    const body = Buffer.from(await res.arrayBuffer());
    if (!apply) {
      return {
        id: row.id,
        status: "would-move",
        from: row.image_url,
        bytes: body.length,
      };
    }

    const contentType = res.headers.get("content-type") ?? "image/png";
    const ext = contentType.split("/")[1]?.split(";")[0] ?? "png";
    const blob = await put(`prompts/${row.id}.${ext}`, body, {
      access: "public",
      contentType,
      addRandomSuffix: true,
    });
    // Only replace the URL we copied; skip rows changed since we read them.
    const updated = (await sql.query(
      `update prompts set image_url = $1 where id = $2 and image_url = $3 returning id`,
      [blob.url, row.id, row.image_url],
    )) as { id: string }[];
    if (updated.length === 0) {
      return {
        id: row.id,
        status: "changed",
        from: row.image_url,
        to: blob.url,
      };
    }
    return {
      id: row.id,
      status: "moved",
      from: row.image_url,
      to: blob.url,
      bytes: body.length,
    };
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const count = (s: Outcome["status"]) =>
    outcomes.filter((o) => o.status === s).length;
  const bytes = outcomes.reduce(
    (sum, o) => sum + ("bytes" in o ? o.bytes : 0),
    0,
  );
  console.log(
    apply
      ? `moved ${count("moved")}, dead ${count("dead")}, changed since read ${count("changed")}`
      : `would move ${count("would-move")}, dead ${count("dead")}`,
  );
  console.log(`total ${(bytes / 1024 / 1024).toFixed(1)} MB`);
  for (const o of outcomes.filter((o) => o.status === "dead")) {
    console.log(`  dead: ${o.id} (${"httpStatus" in o ? o.httpStatus : ""})`);
  }

  if (logPath) {
    writeFileSync(logPath, JSON.stringify(outcomes, null, 2));
    console.log(`log written to ${logPath}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
