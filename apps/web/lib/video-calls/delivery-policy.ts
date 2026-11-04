/** 已受理请求的策略不可变；新版本不能扩大旧请求授权。 */
export type DeliveryPolicy = "bounded_retry@1" | "bounded_retry@2";
export const DELIVERY_POLICIES = [
  { id: "bounded_retry@1", max_provider_attempts: 3, backoff_seconds: [30, 120] },
  { id: "bounded_retry@2", max_provider_attempts: 8, backoff_seconds: [30, 120, 120, 120, 120, 120, 120] },
] as const;
export function isDeliveryPolicy(value: unknown): value is DeliveryPolicy {
  return value === "bounded_retry@1" || value === "bounded_retry@2";
}
export function deliveryPolicy(value: unknown) {
  return DELIVERY_POLICIES.find(policy => policy.id === value);
}
