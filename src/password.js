import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { sendJson } from "./http.js"

const folder = join(process.env.LOCALAPPDATA || join(homedir(), ".local", "share"), "Kadr")
const file = join(folder, "admin.scrypt")
const secret = randomBytes(32)
const derive = promisify(scrypt)

function passwordHash(password, salt) {
  return derive(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
}

export async function setPassword(password, confirmation) {
  if (password !== confirmation) throw new Error("Пароли не совпадают.")
  const symbols = []
  for (const char of password) {
    if (!symbols.includes(char)) symbols.push(char)
  }
  if (password.trim().length < 12 || password.length > 128 ||
      !/\p{L}/u.test(password) || !/[^\p{L}\s]/u.test(password) || symbols.length < 5) {
    throw new Error("Нужно от 12 до 128 знаков, буквы и хотя бы одна цифра или символ.")
  }

  const salt = randomBytes(16)
  const hash = await passwordHash(password, salt)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const temp = file + "." + process.pid + ".tmp"
  await writeFile(temp, Buffer.concat([salt, hash]), { mode: 0o600 })
  await rename(temp, file)
}

export async function credentials() {
  if (process.env.ADMIN_PASSWORD) return Buffer.from(process.env.ADMIN_PASSWORD)
  try {
    const record = await readFile(file)
    return record.length === 48 ? record : null
  } catch {
    return null
  }
}

async function matches(password, record) {
  if (!record || typeof password !== "string" || !password || password.length > 128) return false
  const expected = process.env.ADMIN_PASSWORD ? record : record.subarray(16)
  const actual = process.env.ADMIN_PASSWORD
    ? Buffer.from(password)
    : await passwordHash(password, record.subarray(0, 16))
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

// При смене пароля или перезапуске сервера старый токен перестаёт действовать.
function adminToken(record) {
  return createHmac("sha256", secret).update(record).digest("hex")
}

export async function login(req, res) {
  const record = await credentials()
  const code = process.env.ADMIN_CODE || "admin"
  if (req.body.code !== code || !await matches(req.body.password, record)) {
    return sendJson(res, 401)
  }
  res.setHeader("Cache-Control", "no-store")
  sendJson(res, 200, { token: adminToken(record) })
}

export async function isAdmin(req) {
  if (!req.headers.authorization) return false
  const record = await credentials()
  if (!record) return false
  return req.headers.authorization === "Bearer " + adminToken(record)
}
