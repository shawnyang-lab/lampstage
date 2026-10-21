import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export function createToken(kind: 'code' | 'access' | 'refresh'): string {
  return { code: 'dca_', access: 'dat_', refresh: 'drt_' }[kind] + randomBytes(32).toString('base64url')
}
export function tokenHash(kind: 'code' | 'access' | 'refresh', token: string): string {
  return createHash('sha256').update(`lampstage-desktop-auth-v1:${kind}\0`).update(token).digest('hex')
}
export function matchesChallenge(verifier: string, challenge: string): boolean {
  const actual = createHash('sha256').update(verifier).digest('base64url')
  const expected = Buffer.from(challenge)
  return expected.length === actual.length && timingSafeEqual(Buffer.from(actual), expected)
}
