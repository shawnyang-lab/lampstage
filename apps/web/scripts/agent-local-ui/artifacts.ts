import { lstat, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const uiArtifactParent = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../.codex-tmp/commerce-agent/image/w4c");
const fail = () => new Error("offline_ui_artifact_unavailable");

/** 只操作本次独占证据目录；浏览器 URL 从不参与磁盘路径构造。 */
export async function createUiArtifacts() {
  await mkdir(uiArtifactParent, { recursive: true });
  const parent = await realpath(uiArtifactParent);
  if (parent !== uiArtifactParent || (await lstat(parent)).isSymbolicLink()) throw fail();
  const directory = await mkdtemp(path.join(parent, "ui-run-"));
  const identity = await lstat(directory, { bigint: true });
  async function verify() {
    const current = await lstat(directory, { bigint: true });
    if (!path.isAbsolute(directory) || path.dirname(path.resolve(directory)) !== parent || !path.basename(directory).startsWith("ui-run-") ||
      !current.isDirectory() || current.isSymbolicLink() || await realpath(directory) !== directory ||
      current.dev !== identity.dev || current.ino !== identity.ino || await realpath(parent) !== parent) throw fail();
  }
  async function newFile(name: string) {
    if (!/^[a-z][a-z0-9-]*\.(png|json|txt)$/.test(name)) throw fail();
    await verify();
    const target = path.join(directory, name);
    try { await lstat(target); throw fail(); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw fail(); }
    return target;
  }
  return {
    directory, verify, newFile,
    async write(name: string, contents: string | Buffer) { const target = await newFile(name); await writeFile(target, contents, { flag: "wx" }); },
    /** 仅供本批纯测试清理自己创建的空/构建目录，正式证据保留。 */
    async remove() { await verify(); await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); },
  };
}
export type UiArtifacts = Awaited<ReturnType<typeof createUiArtifacts>>;
