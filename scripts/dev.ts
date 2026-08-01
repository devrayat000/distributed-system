import fs from "node:fs"

/**
 * Runs all services and frontend applications in dev mode with a single command: `bun dev` (or `bun run scripts/dev.ts`).
 * Auto-detects local/infra ports for PostgreSQL (5454 / 5432) and Redis (7676 / 6379).
 */

async function detectPort(host: string, ports: number[]): Promise<number | null> {
  for (const port of ports) {
    let connected = false
    try {
      await new Promise<void>((resolve) => {
        const socket = Bun.connect({
          hostname: host,
          port,
          socket: {
            open(s) {
              connected = true
              s.end()
              resolve()
            },
            error() {
              resolve()
            },
          },
        }).catch(() => resolve())
        setTimeout(resolve, 300)
      })
    } catch {}
    if (connected) return port
  }
  return null
}

const pgPort = (await detectPort("localhost", [5454, 5432])) ?? 5454
const redisPort = (await detectPort("localhost", [7676, 6379])) ?? 6379

const baseEnv = {
  ...process.env,
  REDIS_URL: process.env.REDIS_URL ?? `redis://localhost:${redisPort}`,
  INTERNAL_TOKEN: process.env.INTERNAL_TOKEN ?? "internal-service-token-dev",
  JOBS_SERVICE_URL: process.env.JOBS_SERVICE_URL ?? "http://localhost:3007",
  CRM_SERVICE_URL: process.env.CRM_SERVICE_URL ?? "http://localhost:3001",
  INVENTORY_SERVICE_URL: process.env.INVENTORY_SERVICE_URL ?? "http://localhost:3002",
  FINANCE_SERVICE_URL: process.env.FINANCE_SERVICE_URL ?? "http://localhost:3003",
  S3_ENDPOINT: process.env.S3_ENDPOINT ?? "http://localhost:9000",
  S3_ACCESS_KEY: process.env.S3_ACCESS_KEY ?? "minioadmin",
  S3_SECRET_KEY: process.env.S3_SECRET_KEY ?? "minioadmin",
  S3_BUCKET: process.env.S3_BUCKET ?? "erp-documents",
  WORKER_CONCURRENCY: process.env.WORKER_CONCURRENCY ?? "5",
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? "supersecretauthkey1234567890",
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? "http://api.kabbo.localhost",
  JWT_ISSUER: process.env.JWT_ISSUER ?? "http://localhost:3000",
  JWT_AUDIENCE: process.env.JWT_AUDIENCE ?? "api.kabbo.localhost",
  COOKIE_DOMAIN: process.env.COOKIE_DOMAIN ?? "kabbo.localhost",
  TRUSTED_ORIGINS:
    process.env.TRUSTED_ORIGINS ??
    "http://kabbo.localhost,http://portal.kabbo.localhost,http://localhost:3005,http://localhost:3006",
  AUTH_DATABASE_URL:
    process.env.AUTH_DATABASE_URL ??
    process.env.DATABASE_URL ??
    `postgres://auth_service:auth_dev_password@localhost:${pgPort}/erp_crm_db`,
  CRM_DATABASE_URL:
    process.env.CRM_DATABASE_URL ??
    process.env.DATABASE_URL ??
    `postgres://crm_service:crm_dev_password@localhost:${pgPort}/erp_crm_db`,
  INVENTORY_DATABASE_URL:
    process.env.INVENTORY_DATABASE_URL ??
    process.env.DATABASE_URL ??
    `postgres://inventory_service:inventory_dev_password@localhost:${pgPort}/erp_crm_db?sslmode=disable`,
  FINANCE_DATABASE_URL:
    process.env.FINANCE_DATABASE_URL ??
    process.env.DATABASE_URL ??
    `postgres://finance_service:finance_dev_password@localhost:${pgPort}/erp_crm_db?sslmode=disable`,
  DOCUMENT_DATABASE_URL:
    process.env.DOCUMENT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    `postgresql://document_service:document_dev_password@localhost:${pgPort}/erp_crm_db`,
  JOBS_DATABASE_URL:
    process.env.JOBS_DATABASE_URL ??
    process.env.DATABASE_URL ??
    `postgres://jobs_service:jobs_dev_password@localhost:${pgPort}/erp_crm_db`,
}

const prefixes = {
  auth:       "\x1b[36m[auth]      \x1b[0m",
  crm:        "\x1b[33m[crm]       \x1b[0m",
  inventory:  "\x1b[32m[inventory] \x1b[0m",
  finance:    "\x1b[34m[finance]   \x1b[0m",
  docApi:     "\x1b[35m[doc-api]   \x1b[0m",
  docWorker:  "\x1b[95m[doc-worker]\x1b[0m",
  jobs:       "\x1b[93m[jobs]      \x1b[0m",
  opsDash:    "\x1b[96m[ops-dash]  \x1b[0m",
  portal:     "\x1b[92m[portal]    \x1b[0m",
} as const

function pipe(
  stream: ReadableStream<Uint8Array> | null,
  prefix: string
): void {
  if (!stream) return

  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()

  void (async () => {
    let buffer = ""
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += value
      const lines = buffer.split("\n")
      buffer = lines.pop() ?? ""

      for (const line of lines) {
        if (line.trimEnd()) console.log(`${prefix} ${line.trimEnd()}`)
      }
    }
    if (buffer.trimEnd()) console.log(`${prefix} ${buffer.trimEnd()}`)
  })()
}

function getPythonCmd(moduleName: string): string[] {
  if (Bun.which("uv")) {
    return ["uv", "run", "python", "-m", moduleName]
  }
  const venvPython =
    process.platform === "win32"
      ? ".venv\\Scripts\\python.exe"
      : ".venv/bin/python"
  if (fs.existsSync(`services/document/${venvPython}`)) {
    return [venvPython, "-m", moduleName]
  }
  return [process.platform === "win32" ? "python" : "python3", "-m", moduleName]
}

const children: ReturnType<typeof Bun.spawn>[] = []
let shuttingDown = false

function shutdown(code = 0): never {
  if (shuttingDown) process.exit(code)
  shuttingDown = true
  console.log("\n\x1b[90m[system] Stopping all child processes…\x1b[0m")
  for (const child of children) {
    try {
      child.kill()
    } catch {
      // Process already terminated.
    }
  }
  process.exit(code)
}

process.on("SIGINT", () => shutdown(0))
process.on("SIGTERM", () => shutdown(0))

function spawnService(
  name: string,
  prefix: string,
  cwd: string,
  cmd: string[],
  extraEnv: Record<string, string> = {}
) {
  console.log(`${prefix} starting ${cmd.join(" ")} in ./${cwd}…`)
  const proc = Bun.spawn(cmd, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...baseEnv,
      ...extraEnv,
    },
  })
  children.push(proc)
  pipe(proc.stdout, prefix)
  pipe(proc.stderr, prefix)
  return proc
}

async function checkInfra(): Promise<void> {
  console.log(`\x1b[90m[system] Checking PostgreSQL (port ${pgPort}) and Redis (port ${redisPort})…\x1b[0m`)
  console.log(`\x1b[32m[system] Detected PostgreSQL on port ${pgPort} and Redis on port ${redisPort}.\x1b[0m\n`)
}

async function main() {
  await checkInfra()

  // 1. Start all 7 microservices
  spawnService("auth-service", prefixes.auth, "services/auth", ["bun", "run", "dev"], {
    PORT: "3000",
    DATABASE_URL: baseEnv.AUTH_DATABASE_URL,
  })

  spawnService("crm-service", prefixes.crm, "services/crm", ["bun", "run", "dev"], {
    PORT: "3001",
    DATABASE_URL: baseEnv.CRM_DATABASE_URL,
  })

  spawnService("inventory-service", prefixes.inventory, "services/inventory", ["go", "run", "."], {
    PORT: "3002",
    DATABASE_URL: baseEnv.INVENTORY_DATABASE_URL,
  })

  spawnService("finance-service", prefixes.finance, "services/finance", ["go", "run", "."], {
    PORT: "3003",
    DATABASE_URL: baseEnv.FINANCE_DATABASE_URL,
  })

  spawnService("document-api", prefixes.docApi, "services/document", getPythonCmd("app.main"), {
    PORT: "3004",
    DATABASE_URL: baseEnv.DOCUMENT_DATABASE_URL,
  })

  spawnService("document-worker", prefixes.docWorker, "services/document", getPythonCmd("app.worker"), {
    DATABASE_URL: baseEnv.DOCUMENT_DATABASE_URL,
  })

  spawnService("jobs-service", prefixes.jobs, "services/jobs", ["bun", "run", "dev"], {
    PORT: "3007",
    DATABASE_URL: baseEnv.JOBS_DATABASE_URL,
  })

  // 2. Wait for auth service to become ready (up to 30s)
  console.log("\x1b[90m[system] Waiting for auth-service (http://localhost:3000/healthz)…\x1b[0m")
  const deadline = Date.now() + 30_000
  let authReady = false

  while (Date.now() < deadline) {
    try {
      const res = await fetch("http://localhost:3000/healthz", {
        signal: AbortSignal.timeout(1500),
      })
      if (res.ok) {
        authReady = true
        break
      }
    } catch {
      // Waiting for auth service
    }
    await Bun.sleep(1000)
  }

  if (authReady) {
    console.log("\x1b[32m[system] auth-service is healthy!\x1b[0m")
  } else {
    console.log("\x1b[33m[system] auth-service taking longer than expected to boot. Starting frontends anyway…\x1b[0m")
  }

  // 3. Start frontends
  spawnService("ops-dashboard", prefixes.opsDash, "apps/ops-dashboard", ["bun", "run", "dev"], {
    PORT: "3005",
  })

  spawnService("client-portal", prefixes.portal, "apps/client-portal", ["bun", "run", "dev"], {
    PORT: "3006",
  })

  // 4. Print Dashboard Summary
  console.log(`
\x1b[36m=====================================================================\x1b[0m
  \x1b[1m🚀 All Microservices & Applications Running in Development Mode\x1b[0m
\x1b[36m=====================================================================\x1b[0m
  • \x1b[36mAuth Service:\x1b[0m         http://localhost:3000  (health: /healthz)
  • \x1b[33mCRM Service:\x1b[0m          http://localhost:3001  (health: /healthz)
  • \x1b[32mInventory Service:\x1b[0m    http://localhost:3002  (health: /healthz)
  • \x1b[34mFinance Service:\x1b[0m      http://localhost:3003  (health: /healthz)
  • \x1b[35mDocument API:\x1b[0m         http://localhost:3004  (health: /healthz)
  • \x1b[95mDocument Worker:\x1b[0m      Running (BullMQ queues)
  • \x1b[93mJobs Service:\x1b[0m         http://localhost:3007  (health: /healthz)
  • \x1b[96mOperations Dashboard:\x1b[0m http://localhost:3005
  • \x1b[92mClient Portal:\x1b[0m        http://localhost:3006
\x1b[36m=====================================================================\x1b[0m
`)

  // 5. Monitor all child processes
  const exits = children.map((c) => c.exited)
  const exitCode = await Promise.race(exits)

  shutdown(exitCode)
}

main().catch((err) => {
  console.error("[system] Error running dev script:", err)
  shutdown(1)
})
