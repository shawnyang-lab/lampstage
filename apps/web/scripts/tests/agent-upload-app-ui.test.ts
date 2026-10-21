import assert from "node:assert/strict";
import test from "node:test";
import { main } from "../agent-local-upload-ui";
import { createUploadArtifacts } from "../agent-local-upload-ui/artifacts";
import { buildUploadUi } from "../agent-local-upload-ui/build";

test("新上传CLI无参数或help不启动宿主，错误参数拒绝", async () => {
  assert.equal(await main([]), 0); assert.equal(await main(["--help"]), 0);
  assert.equal(await main(["--offline-demo"]), 2);
});
test("新bundle显式上传且证据目录独占W5F，构建不能写旧目录", async () => {
  await assert.rejects(buildUploadUi("C:/outside/ui-run-other"), /UPLOAD_UI_OUTPUT_DIRECTORY_INVALID/);
  const files = await createUploadArtifacts();
  try {
    assert.match(files.directory, /[\\/]image[\\/]w5f[\\/]upload-ui-run-/);
    const bundle = await buildUploadUi(files.directory);
    assert.ok(bundle.js.length > 1000 && bundle.css.length > 100);
    assert.match(bundle.js.toString(), /uploadsEnabled: true/);
    assert.doesNotMatch(bundle.js.toString(), /PrismaClient|DATABASE_URL|createAgentAssetUploadService/);
    await assert.rejects(files.newFile("../escape.png"));
    await files.write("probe.json", "{}"); await assert.rejects(files.write("probe.json", "{}"));
  } finally { await files.remove(); }
});
