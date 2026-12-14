import { hash, verify } from '@node-rs/argon2';

export const MIN_PASSWORD_LENGTH = 10;

/** Argon2id com os parâmetros padrão da biblioteca (recomendação mínima da OWASP). */
export const hashPassword = (password: string): Promise<string> => hash(password);

export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | undefined;
/** Hash descartável: gasta o mesmo tempo quando o e-mail não existe, para não revelar quais existem. */
export const dummyHash = (): Promise<string> => (dummy ??= hash('nexo-senha-descartavel'));
