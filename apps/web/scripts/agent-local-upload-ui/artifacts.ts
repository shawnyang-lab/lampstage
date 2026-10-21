import { lstat, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const uploadArtifactParent = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../.codex-tmp/commerce-agent/image/w5f");
const fail = () => new Error("upload_ui_artifact_unavailable");
export async function createUploadArtifacts() {
  await mkdir(uploadArtifactParent, { recursive: true });
  const parent = await realpath(uploadArtifactParent);
  if (parent !== uploadArtifactParent || (await lstat(parent)).isSymbolicLink()) throw fail();
  const directory = await mkdtemp(path.join(parent, "upload-ui-run-"));
  const identity = await lstat(directory, { bigint: true });
  async function verify() {
    const current = await lstat(directory, { bigint: true });
    if (path.dirname(path.resolve(directory)) !== parent || !path.basename(directory).startsWith("upload-ui-run-") ||
      !current.isDirectory() || current.isSymbolicLink() || await realpath(directory) !== directory ||
      current.dev !== identity.dev || current.ino !== identity.ino || await realpath(parent) !== parent) throw fail();
  }
  async function newFile(name: string) {
    if (!/^[a-z][a-z0-9-]*\.(png|json|txt|html|js|css)$/.test(name)) throw fail();
    await verify(); const target = path.join(directory, name);
    try { await lstat(target); throw fail(); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw fail(); }
    return target;
  }
  return { directory, verify, newFile,
    async write(name: string, contents: string | Buffer) { await writeFile(await newFile(name), contents, { flag: "wx" }); },
    async remove() { await verify(); await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); },
  };
}
export type UploadArtifacts = Awaited<ReturnType<typeof createUploadArtifacts>>;
