import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

const root = resolve(import.meta.dirname, "../..");
const projection = readFileSync(resolve(root, "lib/video-calls/public-projection.ts"), "utf8");
const route = resolve(root, "app/api/v1/video-calls/[id]/output/route.ts");

test("single-call public projection points to a tracked output route", () => {
  assert.equal(existsSync(route), true);
  assert.match(projection, /`\/api\/v1\/video-calls\/\$\{encodeURIComponent\(job\.id\)\}\/output`/);
  const source = readFileSync(route, "utf8");
  assert.match(source, /singleCallDeliveryKey/);
  assert.match(source, /localMediaResponse/);
});
