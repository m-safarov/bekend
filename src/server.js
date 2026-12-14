import http from "node:http"
import * as movies from "./router.js"
import { book } from "./orders.js"
import { updatePrice } from "./tickets.js"
import { credentials, isAdmin, login } from "./password.js"
import { cors } from "./cors.js"
import { readJson, sendJson } from "./http.js"

if (!await credentials()) console.log("Вход администратора отключён. Настройте пароль через npm run password.")

// true дар охири сатр маънои «танҳо барои админ»-ро дорад.
const routes = [
  ["GET", /^\/$/, movies.listMovies],
  ["GET", /^\/users$/, movies.listMovies],
  ["GET", /^\/users\/(\d+)$/, movies.getMovie],
  ["POST", /^\/users\/(\d+)\/book$/, book],
  ["POST", /^\/login$/, login],
  ["GET", /^\/admin$/, movies.adminMovies, true],
  ["POST", /^\/users$/, movies.createMovie, true],
  ["PUT", /^\/users\/(\d+)$/, movies.editMovie, true],
  ["PATCH", /^\/users\/(\d+)$/, updatePrice, true],
  ["DELETE", /^\/users\/(\d+)$/, movies.deleteMovie, true],
]

const server = http.createServer(async (req, res) => {
  if (cors(req, res)) return

  try {
    const url = new URL(req.url, "http://localhost")
    for (const [method, pattern, handler, adminOnly] of routes) {
      const match = url.pathname.match(pattern)
      if (!match || req.method !== method) continue
      if (adminOnly && !await isAdmin(req)) return sendJson(res, 401)

      const id = Number(match[1])
      if (method === "GET") return await handler(req, res, id)

      if (method !== "DELETE") {
        req.body = await readJson(req)
        if (!req.body) return sendJson(res, 400, { error: "Invalid JSON" })
      }
      if (handler === login) return await login(req, res)
      return await saveInOrder(handler, req, res, id)
    }
    sendJson(res, 404, { error: "Route not found" })
  } catch (error) {
    serverError(res, error)
  }
})

function serverError(res, error) {
  console.error(error)
  if (!res.headersSent && !res.destroyed) sendJson(res, 500, { error: "Server error" })
}

// Один JSON-файл для всех сеансов. Запись включает чтение и проверку.
// Ду дархост набояд як ҷойро дар як вақт банд кунанд.
const queue = []

async function saveInOrder(handler, req, res, id) {
  queue.push({ handler, req, res, id })
  if (queue.length > 1) return

  while (queue.length) {
    const next = queue[0]
    try {
      await next.handler(next.req, next.res, next.id)
    } catch (error) {
      serverError(next.res, error)
    } finally {
      queue.splice(0, 1)
    }
  }
}

export default server.listen(Number(process.env.PORT || 999), "127.0.0.1")
