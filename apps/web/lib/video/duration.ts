/** 新请求统一使用连续整数秒；历史4秒只允许持久化读取和恢复。 */
export const VIDEO_DURATIONS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;
export type VideoDuration = typeof VIDEO_DURATIONS[number];
export type StoredVideoDuration = 4 | VideoDuration;
export const isVideoDuration = (value: unknown): value is VideoDuration =>
  Number.isSafeInteger(value) && (value as number) >= 5 && (value as number) <= 15;
export const isStoredVideoDuration = (value: unknown): value is StoredVideoDuration =>
  value === 4 || isVideoDuration(value);
