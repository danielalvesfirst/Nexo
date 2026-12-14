import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createUser, getFirstUser, revokeAllSessions, setPasswordHash } from '../auth.ts';
import { loadConfig } from '../config.ts';
import { openDatabase } from '../db.ts';
import { runMigrations } from '../migrate.ts';
import { MIN_PASSWORD_LENGTH, hashPassword } from '../password.ts';

// Uso: npm run create-user                      cria o seu usuário (o NEXO é de usuário único)
//      npm run create-user -- --reset-password  troca a senha e desconecta todos os aparelhos

try {
  process.loadEnvFile('.env');
} catch {
  /* sem .env: valem os padrões */
}

if (!process.stdin.isTTY) {
  console.error('Rode em um terminal interativo.');
  process.exit(1);
}

let muted = false;
const output = new Writable({
  write(chunk, _encoding, callback) {
    if (!muted) process.stdout.write(chunk);
    callback();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: true });

async function ask(question: string): Promise<string> {
  return (await rl.question(question)).trim();
}
async function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  muted = true;
  const answer = await rl.question('');
  muted = false;
  process.stdout.write('\n');
  return answer;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const db = openDatabase(cfg.databasePath);
  runMigrations(db, fileURLToPath(new URL('../../migrations', import.meta.url)));
  const reset = process.argv.includes('--reset-password');
  const existing = getFirstUser(db);

  if (existing && !reset) {
    console.log(`Já existe um usuário (${existing.email}). Para trocar a senha: npm run create-user -- --reset-password`);
    return;
  }
  if (!existing && reset) {
    console.log('Ainda não há usuário. Rode sem --reset-password.');
    return;
  }

  const email = existing ? existing.email : await ask('E-mail: ');
  if (!existing && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('E-mail inválido.');
  const password = await askHidden(`Senha (mínimo ${MIN_PASSWORD_LENGTH} caracteres): `);
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`A senha precisa ter ao menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  if (password !== (await askHidden('Repita a senha: '))) throw new Error('As senhas não conferem.');

  const passwordHash = await hashPassword(password);
  const now = new Date();
  if (existing) {
    setPasswordHash(db, existing.id, passwordHash);
    revokeAllSessions(db, existing.id, now);
    console.log('Senha trocada. Todos os aparelhos vão precisar entrar de novo.');
  } else {
    createUser(db, { email, passwordHash, now: now.toISOString() });
    console.log(`Usuário criado: ${email}`);
  }
  db.close();
}

main()
  .catch((err) => {
    console.error(`Erro: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => rl.close());
