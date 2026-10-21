import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { AgentError, type ActorContext } from "../../lib/agent/contracts";
import type { ImageAssetReference } from "../../lib/image-reference-contract";
import { createPrismaSessionAssetResolver } from "../../lib/agent-session/assets";

const actor: ActorContext = { userId: "user-a", source: "session", permissions: ["image.generate"] };
const hashA = "a".repeat(64), hashB = "b".repeat(64);
const asset = (id: string, hash: string, user = "user-a") => ({
  id, user_id: user, image_url: `/uploads/${user}/${id}.png`,
  image_content: { id: `content-${id}`, user_id: user, sha256: hash,
    storage_url: `/uploads/${user}/${id}.png`, mime: "image/png", size_bytes: 42 },
});
type Asset = ReturnType<typeof asset>;
type Version = { id: string; character: { archived: boolean }; images: Array<{
  asset_id: string; image_content_id: string; position: number;
  image_content: { user_id: string; sha256: string } }> };
function fixture(assets: Asset[], version: Version | null = null, failure = false) {
  const calls = { assets: 0, versions: 0 };
  const client = {
    uploadedAsset: { findMany: async ({ where }: { where: { user_id: string; id: { in: string[] } } }) => {
      calls.assets++;
      if (failure) throw new Error("private db URL");
      return assets.filter(a => a.user_id === where.user_id && where.id.in.includes(a.id));
    } },
    characterVersion: { findFirst: async () => { calls.versions++; return version; } },
  } as unknown as PrismaClient;
  return { resolve: createPrismaSessionAssetResolver(client), calls };
}
const ref = (id: string, role: ImageAssetReference["role"] = "product", label = id): ImageAssetReference =>
  ({ asset_id: id, role, label });
const unavailable = (error: unknown) => error instanceof AgentError && error.code === "reference_unavailable";

test("按输入顺序固定数据库 SHA 和已验证 label，不读取对象存储", async () => {
  const f = fixture([asset("first", hashA), asset("second", hashB)]);
  const result = await f.resolve.resolve(actor, [ref("second", "scene", " 场景 "), ref("first", "product", " 产品 ")]);
  assert.deepEqual(result, [
    { asset_id: "second", role: "scene", label: "场景", sha256: hashB },
    { asset_id: "first", role: "product", label: "产品", sha256: hashA },
  ]);
  assert.deepEqual(f.calls, { assets: 2, versions: 0 });
  assert.equal(JSON.stringify(result).includes("storage"), false);
});

test("跨账户、缺失及缺少真实内容均不可用", async () => {
  for (const rows of [[asset("one", hashA, "other")], [], [{ ...asset("one", hashA), image_content: null }]]) {
    const f = fixture(rows as Asset[]);
    await assert.rejects(f.resolve.resolve(actor, [ref("one")]), unavailable);
  }
});

test("拒绝同 SHA、伪造 SHA、未知字段和非法引用", async () => {
  const f = fixture([asset("one", hashA), asset("two", hashA)]);
  await assert.rejects(f.resolve.resolve(actor, [ref("one"), ref("two")]), unavailable);
  const forged = { ...ref("one"), sha256: hashB } as unknown as ImageAssetReference;
  await assert.rejects(f.resolve.resolve(actor, [forged]), unavailable);
  await assert.rejects(f.resolve.resolve(actor, [{ ...ref("one"), extra: "x" } as ImageAssetReference]), unavailable);
  await assert.rejects(f.resolve.resolve(actor, [ref("one", "product", "\u0000")]), unavailable);
  await assert.rejects(f.resolve.resolve(actor, []), unavailable);
});

test("人物关系必须仍归属对应素材与真实内容", async () => {
  const version: Version = { id: "version-1", character: { archived: false }, images: [{
    asset_id: "one", image_content_id: "content-one", position: 0,
    image_content: { user_id: "user-a", sha256: hashA },
  }] };
  const reference: ImageAssetReference = { ...ref("one", "character", " 人物 "), character_version_id: "version-1", image_index: 0 };
  const good = fixture([asset("one", hashA)], version);
  assert.deepEqual(await good.resolve.resolve(actor, [reference]), [{ ...reference, label: "人物", sha256: hashA }]);
  for (const changed of [null, { ...version, character: { archived: true } },
    { ...version, images: [{ ...version.images[0], asset_id: "wrong" }] }]) {
    const f = fixture([asset("one", hashA)], changed);
    await assert.rejects(f.resolve.resolve(actor, [reference]), unavailable);
  }
});

test("输入身份错误和数据库异常只给固定错误码", async () => {
  const f = fixture([asset("one", hashA)], null, true);
  await assert.rejects(f.resolve.resolve({ ...actor, source: "worker" }, [ref("one")]), unavailable);
  await assert.rejects(f.resolve.resolve(actor, [ref("one")]),
    (error: unknown) => error instanceof AgentError && error.code === "repository_failure" && !error.message.includes("private"));
});
