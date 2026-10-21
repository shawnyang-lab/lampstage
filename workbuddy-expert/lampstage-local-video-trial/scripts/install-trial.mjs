import { installTrial } from './trial-runtime.mjs';

const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('用法: 首次安装.cmd [--check | --install-hypit]');
  console.log('--check 只读检查；--install-hypit 明确安装官方 @hypit/hypit@0.2.17 到当前用户目录。');
  process.exit(0);
}
if (args.some((arg) => !['--check', '--install-hypit'].includes(arg)) || (args.includes('--check') && args.includes('--install-hypit'))) {
  console.error('未知或冲突的选项。运行 --help 查看用法。');
  process.exit(2);
}

try {
  const health = await installTrial({ installHypit: args.includes('--install-hypit') });
  console.log(JSON.stringify({
    ok: health.ok,
    installed: health.installed,
    node: health.node,
    hypit: health.hypit,
    ffmpeg: health.ffmpeg,
    ffprobe: health.ffprobe,
    guidance: health.guidance,
  }, null, 2));
  process.exitCode = health.ok ? 0 : 1;
} catch {
  console.error('安装检查未完成。请确认 Node/npm 可用，或手动运行 --check。');
  process.exitCode = 1;
}
