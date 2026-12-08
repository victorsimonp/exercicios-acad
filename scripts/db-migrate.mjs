#!/usr/bin/env node
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = path.join(root, 'apps', 'api');
const require = createRequire(path.join(apiDir, 'package.json'));
const dotenv = require('dotenv');

function usage() {
  console.log(`Uso: pnpm db:migrate [--check] [--env-file <caminho>]

Aplica as migrations pendentes com Prisma Migrate, sem resetar o banco.
--check consulta o histórico, identifica pendências e não aplica alterações.
Por padrão, carrega apps/api/.env (ou .env na raiz, se aquele arquivo não existir).
`);
}

function parseArgs(args) {
  let envFile;
  let check = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--help' || args[i] === '-h') return { help: true };
    if (args[i] === '--check') {
      check = true;
      continue;
    }
    if (args[i] === '--env-file' && args[i + 1]) {
      envFile = path.resolve(process.cwd(), args[i + 1]);
      i += 1;
    } else {
      throw new Error(`Argumento não reconhecido: ${args[i]}`);
    }
  }
  return { envFile, check };
}

function safeOutput(value, connectionString) {
  return value
    .replaceAll(connectionString, '[conexão omitida]')
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[conexão omitida]')
    .replace(/(password\s*[=:]\s*)[^\s,;]+/gi, '$1[omitida]')
    .trim();
}

function runPrisma(args, connectionString) {
  const cli = path.join(apiDir, 'node_modules', 'prisma', 'build', 'index.js');
  if (!existsSync(cli)) {
    throw new Error('Prisma não encontrado. Execute pnpm install na raiz do projeto.');
  }
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: apiDir,
    env: process.env,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.error) throw new Error(`Não foi possível iniciar Prisma: ${result.error.message}`);
  return {
    status: result.status ?? 1,
    output: safeOutput(`${result.stdout ?? ''}${result.stderr ?? ''}`, connectionString),
  };
}

function pendingMigrations(output) {
  return /following migration(?:s)?\s+(?:have|has)\s+not yet been applied/i.test(output);
}

function migrationFromError(output) {
  const matches = [...output.matchAll(/(?:Applying migration|Migration name)\s*[`"']?([A-Za-z0-9_-]+)/gi)];
  return matches.at(-1)?.[1];
}

async function confirmRemote(target, environment) {
  const expected = `apply ${target.projectRef ?? target.host}`;
  console.log(`Ambiente: ${environment}`);
  console.log(`Projeto Supabase: ${target.projectRef ?? 'identificado pelo host'}`);
  console.log(`Host do banco: ${target.host}`);
  console.log(`Banco: ${target.database}`);
  console.log('Destino remoto: confirme antes de aplicar qualquer migration.');

  if (process.env.MIGRATION_CONFIRM === expected) return;
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(`Confirmação remota necessária. Em automação, configure MIGRATION_CONFIRM="${expected}".`);
  }

  const readline = await import('node:readline/promises');
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await terminal.question(`Digite "${expected}" para continuar: `);
    if (answer.trim() !== expected) throw new Error('Confirmação não corresponde ao destino; nenhuma migration foi aplicada.');
  } finally {
    terminal.close();
  }
}

async function resolveEnvironment(local) {
  const configured = process.env.MIGRATION_ENV?.trim().toLowerCase();
  if (configured) {
    if (!['development', 'staging', 'production'].includes(configured)) {
      throw new Error('MIGRATION_ENV deve ser development, staging ou production.');
    }
    return configured;
  }
  if (local) return 'development';

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Banco remoto detectado. Defina MIGRATION_ENV=development, staging ou production em apps/api/.env para identificar o destino.');
  }

  const readline = await import('node:readline/promises');
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await terminal.question(
      'Banco remoto detectado. Qual ambiente deseja usar? [development/staging/production]: ',
    )).trim().toLowerCase();
    if (!['development', 'staging', 'production'].includes(answer)) {
      throw new Error('Ambiente inválido; escolha development, staging ou production. Nenhuma migration foi aplicada.');
    }
    return answer;
  } finally {
    terminal.close();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    usage();
    return;
  }

  const defaultEnv = path.join(apiDir, '.env');
  const envFile = options.envFile ?? (existsSync(defaultEnv) ? defaultEnv : path.join(root, '.env'));
  if (existsSync(envFile)) dotenv.config({ path: envFile, quiet: true });

  const connectionString = process.env.DIRECT_URL;
  if (!connectionString) {
    throw new Error(`DIRECT_URL não configurada. Defina-a no ambiente ou em ${path.relative(root, envFile)}.`);
  }

  let dbUrl;
  try {
    dbUrl = new URL(connectionString);
  } catch {
    throw new Error('DIRECT_URL inválida; confira o formato da conexão PostgreSQL.');
  }
  if (!['postgres:', 'postgresql:'].includes(dbUrl.protocol)) {
    throw new Error('DIRECT_URL deve usar o protocolo PostgreSQL.');
  }

  const local = ['localhost', '127.0.0.1', '::1'].includes(dbUrl.hostname);
  const environment = await resolveEnvironment(local);
  if (environment === 'production' && local) {
    throw new Error('MIGRATION_ENV=production não pode apontar para um banco local.');
  }

  let projectRef;
  if (process.env.SUPABASE_URL) {
    try {
      projectRef = new URL(process.env.SUPABASE_URL).hostname.split('.')[0];
    } catch {
      throw new Error('SUPABASE_URL inválida; não foi possível confirmar o projeto de destino.');
    }
  }
  if (environment === 'production' && (!projectRef || projectRef === 'your-project')) {
    throw new Error('SUPABASE_URL deve identificar explicitamente o projeto de produção.');
  }

  const target = {
    host: dbUrl.hostname,
    database: decodeURIComponent(dbUrl.pathname.slice(1)) || '(não informado)',
    projectRef,
  };

  const status = runPrisma(['migrate', 'status', '--config', 'prisma.config.ts'], connectionString);
  if (status.output) console.log(status.output);
  const hasPending = pendingMigrations(status.output);
  if (status.status !== 0 && !hasPending) {
    throw new Error('Não foi possível verificar o histórico de migrations. Confira a conexão e a configuração do Prisma.');
  }
  if (!hasPending) {
    console.log(`Nenhuma migration pendente. Banco ${target.database} está atualizado.`);
    return;
  }

  console.log('Migrations pendentes detectadas.');
  if (options.check) {
    console.log('Modo --check: nenhuma migration foi aplicada.');
    return;
  }
  if (!local) await confirmRemote(target, environment);
  else {
    console.log(`Ambiente: ${environment} (local)`);
    console.log(`Banco: ${target.database} em ${target.host}`);
  }

  const deploy = runPrisma(['migrate', 'deploy', '--config', 'prisma.config.ts'], connectionString);
  if (deploy.output) console.log(deploy.output);
  if (deploy.status !== 0) {
    const migration = migrationFromError(deploy.output);
    throw new Error(migration
      ? `Falha ao aplicar a migration ${migration}. As seguintes não foram executadas.`
      : 'Falha ao aplicar migrations. As seguintes não foram executadas; confira a saída do Prisma acima.');
  }
  console.log('Migrations pendentes aplicadas com sucesso.');
}

main().catch((error) => {
  console.error(`db:migrate: ${error.message}`);
  process.exitCode = 1;
});
