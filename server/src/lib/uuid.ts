import { createHash } from 'node:crypto';

/** Namespace fixo do NEXO para UUID v5. O app (cliente) deve usar EXATAMENTE este valor. */
export const NEXO_NAMESPACE = '6e4f1a52-3c0b-5d7e-9a18-2b5c7d9e0f13';

/** UUID v5 (RFC 4122): SHA-1 de namespace + nome. Mesmo nome, mesmo id, em qualquer aparelho. */
export function uuidV5(name: string, namespace: string = NEXO_NAMESPACE): string {
  const ns = Buffer.from(namespace.replace(/-/g, ''), 'hex');
  const h = createHash('sha1').update(ns).update(name, 'utf8').digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}
