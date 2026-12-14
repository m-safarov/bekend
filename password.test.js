import test from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { spawn } from "node:child_process"

test("local password, masked prompt and session invalidation", async t => {
  delete process.env.ADMIN_PASSWORD
  process.env.ADMIN_CODE = "admin"
  process.env.LOCALAPPDATA = await mkdtemp(join(tmpdir(), "kadr-test-"))
  process.env.MOVIE_DATA_FILE = join(process.env.LOCALAPPDATA, "movies.json")
  await writeFile(process.env.MOVIE_DATA_FILE, "[]")
  process.env.PORT = "0"
  const { setPassword, credentials } = await import("./src/password.js")
  const { default: server } = await import("./src/server.js")
  t.after(() => server.close())
  if (!server.address()) await once(server, "listening")
  const base = "http://127.0.0.1:" + server.address().port
  const login = password => fetch(base + "/login", {
    method: "POST", body: JSON.stringify({ code: "admin", password })
  })
  const admin = token => fetch(base + "/admin", { headers: { Authorization: "Bearer " + token } })
  const first = randomUUID()
  const second = randomUUID()
  assert.equal((await login(first)).status, 401)
  assert.equal((await admin("")).status, 401)
  await assert.rejects(setPassword("", ""))
  await assert.rejects(setPassword("123456789012", "123456789012"))
  await assert.rejects(setPassword(first, second))
  assert.equal(await credentials(), null)

  // Имитируем терминал на изолированных каналах ввода и вывода.
  const child = spawn(process.execPath, ["--input-type=module", "-e", `
    process.stdin.isTTY = process.stdout.isTTY = true
    process.stdin.setRawMode = () => {}
    await import("./src/set-password.js")
  `], { cwd: new URL(".", import.meta.url), windowsHide: true, timeout: 7000 })
  let output = ""
  child.stdout.setEncoding("utf8")
  child.stdout.on("data", text => {
    output += text
    if (text.includes("Новый пароль") || text.includes("Повторите пароль")) child.stdin.write(first + "\r")
  })
  const [exit] = await once(child, "close")
  assert.equal(exit, 0)
  assert.ok(output.includes("*".repeat(first.length)))
  assert.ok(!output.includes(first))
  const record = await credentials()
  assert.equal(record.length, 48)
  assert.ok(!record.includes(first))
  const loginResult = await login(first)
  assert.equal(loginResult.status, 200)
  const { token } = await loginResult.json()
  assert.equal((await admin(token)).status, 200)

  await setPassword(second, second)
  assert.equal((await admin(token)).status, 401)
  assert.equal((await login(first)).status, 401)
  assert.equal((await login(second)).status, 200)
})
