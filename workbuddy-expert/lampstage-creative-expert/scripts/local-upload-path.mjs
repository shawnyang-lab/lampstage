import path from "node:path";

// 仅检查字符串，不解析当前目录、不扫描文件，也不返回替代路径。
export function isExactAbsoluteFilePath(value, platform = process.platform) {
  if (typeof value !== "string" || !value || /[\u0000-\u001f\u007f]/.test(value)) return false;
  if (platform !== "win32") return path.posix.isAbsolute(value) && path.posix.normalize(value) === value;

  // Windows 允许两种分隔符；仅统一比较副本，实际 IO 必须使用原输入。
  const comparison = value.replaceAll("/", "\\");
  if (/^\\\\[?.]\\/.test(comparison)) return false;
  const driveRoot = /^[A-Za-z]:\\/.test(comparison);
  const uncRoot = /^\\\\[^\\]+\\[^\\]+\\/.test(comparison);
  if (!driveRoot && !uncRoot) return false;
  const tail = comparison.slice(driveRoot ? 3 : 2);
  // 拒绝备用数据流、通配符及 Win32 会隐式改写的尾随点/空格别名。
  if (/[<>:"|?*]/.test(tail) || tail.split("\\").some(part => /[. ]$/.test(part))) return false;
  return path.win32.isAbsolute(comparison) && path.win32.normalize(comparison) === comparison;
}
