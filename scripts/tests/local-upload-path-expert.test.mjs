import assert from 'node:assert/strict';
import test from 'node:test';
import { isExactAbsoluteFilePath } from '../../workbuddy-expert/lampstage-creative-expert/scripts/local-upload-path.mjs';

// 显式指定两种平台；Windows 规则在 POSIX CI 上也必须执行，不能被 path.join 提前规范化。
test('Windows drive and UNC absolute paths accept either or mixed separator without rewriting input', () => {
  for (const value of [String.raw`C:\reviewed\中文 folder\selected.mp4`, 'C:/reviewed/中文 folder/selected.mp4',
    String.raw`c:/reviewed\中文 folder/selected.mp4`, String.raw`\\server\share\reviewed\selected.png`,
    '//server/share/reviewed/selected.png', String.raw`\\server/share\reviewed/selected.png`]) {
    assert.equal(isExactAbsoluteFilePath(value, 'win32'), true, value);
  }
});

test('Windows relative, rooted, dot, namespace and ambiguous file aliases fail before file IO', () => {
  for (const value of ['relative.png', String.raw`C:reviewed\file.png`, '/reviewed/file.png', String.raw`\reviewed\file.png`,
    'C:/reviewed/./file.png', 'C:/reviewed/../file.png', String.raw`C:\reviewed\.\file.png`, String.raw`C:\reviewed\..\file.png`,
    'C:/reviewed//file.png', String.raw`C:\reviewed\\file.png`, '//server/share/../file.png', '//server', '//server/share',
    '//?/C:/reviewed/file.png', String.raw`\\?\C:\reviewed\file.png`, String.raw`\\.\pipe\file.png`,
    'C:/reviewed/file.png:stream', 'C:/reviewed/file.png.', 'C:/reviewed /file.png', 'C:/reviewed/*.png',
    'C:/reviewed/secret\u0000.png', 'C:/reviewed/secret\n.png', 'C:/reviewed/secret\u007f.png']) {
    assert.equal(isExactAbsoluteFilePath(value, 'win32'), false, value);
  }
});

test('POSIX exact absolute paths retain their own semantics and reject unresolved traversal', () => {
  for (const value of ['/reviewed/中文 folder/file.png', '/reviewed/a..b.png', '/reviewed/back\\slash.png']) {
    assert.equal(isExactAbsoluteFilePath(value, 'linux'), true, value);
  }
  for (const value of ['relative.png', 'C:/reviewed/file.png', String.raw`C:\reviewed\file.png`, '//reviewed/file.png',
    '/reviewed/./file.png', '/reviewed/../file.png', '/reviewed//file.png', '/reviewed/a\u0000.png']) {
    assert.equal(isExactAbsoluteFilePath(value, 'linux'), false, value);
  }
});

test('missing and non-string paths are never treated as exact absolute files', () => {
  for (const platform of ['win32', 'linux']) {
    for (const value of [undefined, null, '', {}, [], 4]) assert.equal(isExactAbsoluteFilePath(value, platform), false);
  }
});
