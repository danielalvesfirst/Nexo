import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { NEXO_NAMESPACE, uuidV5, uuidV7 } from '../../src/lib/ids.ts';
import { sha1 } from '../../src/lib/sha1.ts';
import { isIsoDatetime as clientIsoDatetime, isUuid as clientIsUuid } from '../../src/lib/validate.ts';
import { isIsoDatetime, isUuid } from '../src/lib/formats.ts';
import { NEXO_NAMESPACE as SERVER_NAMESPACE, uuidV5 as serverUuidV5 } from '../src/lib/uuid.ts';

describe('ids do cliente', () => {
  it('o SHA-1 em JS puro bate com o do Node para entradas de vários tamanhos', () => {
    for (let len = 0; len <= 200; len += 7) {
      const data = randomBytes(len);
      expect(Buffer.from(sha1(data)).toString('hex')).toBe(createHash('sha1').update(data).digest('hex'));
    }
  });

  it('uuidV5 do cliente e do servidor são idênticos (inclusive com acentos), e o namespace é o mesmo', () => {
    expect(NEXO_NAMESPACE).toBe(SERVER_NAMESPACE);
    for (const name of ['task_tag:a:b', 'habit_entry:h:2026-11-28', 'conflito:xyz', 'ação ✓ 日本語']) {
      expect(uuidV5(name)).toBe(serverUuidV5(name));
    }
    expect(uuidV5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });

  it('uuidV7 é um UUID válido (versão 7), carrega o tempo e cresce mesmo no mesmo milissegundo', () => {
    const ms = Date.now() + 10_000_000;
    const ids = Array.from({ length: 2000 }, () => uuidV7(ms));
    expect(ids.every((id) => isUuid(id) && id[14] === '7')).toBe(true);
    expect(ids.slice(1).every((id, i) => id > ids[i])).toBe(true);
    expect(ids[0].replace(/-/g, '').slice(0, 12)).toBe(ms.toString(16).padStart(12, '0'));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('os validadores do cliente concordam com os do servidor', () => {
    const samples = ['018f0000-0000-7000-8000-00000000000a', 'nao-e-uuid', '2026-11-28T12:00:00.000Z', '2026-11-28T12:00:00Z', '2026-13-01T00:00:00.000Z', '', '886313e1-3b8a-5372-9b90-0c9aee199e5d'];
    for (const s of samples) {
      expect(clientIsUuid(s)).toBe(isUuid(s));
      expect(clientIsoDatetime(s)).toBe(isIsoDatetime(s));
    }
  });
});
