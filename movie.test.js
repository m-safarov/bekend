import test from "node:test"
import assert from "node:assert/strict"
import { writeFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { once } from "node:events"

test("admin login, movie CRUD and ticket price", async t => {
  process.env.PORT = "0"
  process.env.ADMIN_CODE = "admin"
  process.env.ADMIN_PASSWORD = randomUUID()
  process.env.MOVIE_DATA_FILE = join(tmpdir(), randomUUID() + ".json")
  const sessions = [
    { id: 101, date: "2099-01-01", time: "18:00", tickets: [
      { id: 1, row: 1, seat: 1, price: 25, type: "promo", isBooked: false },
      { id: 2, row: 1, seat: 2, price: 50, type: "standard", isBooked: false },
      { id: 3, row: 1, seat: 3, price: 10, type: "promo", isBooked: true },
      { id: 4, row: 1, seat: 4, price: 60, type: "vip", isBooked: false },
    ] },
    { id: 102, date: "2020-01-01", time: "18:00", tickets: [
      { id: 1, row: 1, seat: 1, price: 25, type: "promo", isBooked: false },
    ] },
  ]
  await writeFile(process.env.MOVIE_DATA_FILE, JSON.stringify([{ id: 1, name: "Test", titleRu: "Тест", description: "Description", descriptionEn: "An English summary", sessions }]))
  const { default: server } = await import("./src/server.js")
  t.after(() => server.close())
  if (!server.address()) await once(server, "listening")
  const base = "http://127.0.0.1:" + server.address().port
  const headers = {}
  const request = (method, path, data) => fetch(base + path, {
    method, headers, body: JSON.stringify(data)
  })
  const login = { code: "admin", password: process.env.ADMIN_PASSWORD }
  assert.equal((await request("POST", "/login", { ...login, password: "wrong" })).status, 401)
  assert.equal((await request("POST", "/login", { ...login, code: "wrong" })).status, 401)
  assert.equal((await request("GET", "/admin")).status, 401)
  for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
    assert.equal((await request(method, method === "POST" ? "/users" : "/users/1")).status, 401)
  }
  const result = await request("POST", "/login", login)
  headers.Authorization = "Bearer " + (await result.json()).token
  const movie = { name: "Test", year: 2026, durationMinutes: 120, genre: "Drama",
    director: "Director", description: "Description", image: "https://example.org/i", video: "https://example.org/v" }
  const added = await request("POST", "/users", movie)
  assert.equal(added.status, 201)
  assert.deepEqual((await added.json()).sessions, [])
  const edit = await request("PUT", "/users/1", movie)
  const updated = await edit.json()
  assert.deepEqual(updated.sessions, sessions)
  assert.equal(updated.titleRu, "Тест")
  assert.equal(updated.descriptionEn, "An English summary")
  const changed = await request("PUT", "/users/1", { ...movie, description: "A new story" })
  assert.equal((await changed.json()).descriptionEn, undefined)
  assert.equal(updated.image, movie.image)
  const renamed = await request("PUT", "/users/2", { ...movie, name: "New title" })
  assert.equal((await renamed.json()).titleRu, "New title")
  const price = { sessionId: 101, ticketId: 1, price: 30 }
  assert.equal((await request("PATCH", "/users/1", price)).status, 200)
  const [saved] = await (await request("GET", "/admin")).json()
  assert.equal(saved.name, movie.name)
  assert.equal(saved.sessions[0].tickets[0].price, 30)
  assert.equal((await request("DELETE", "/users/2")).status, 204)

  const first = { id: 1, price: 25 }
  const second = { id: 2, price: 50 }
  const book = (tickets, sessionId = 101) => fetch(base + "/users/1/book", {
    method: "POST", body: JSON.stringify({ sessionId, tickets })
  })

  await t.test("category validation, stale prices, occupied seats and atomic rejection", async () => {
    const edit = data => request("PATCH", "/users/1", { ...price, ...data })
    assert.equal((await edit({ type: "unknown" })).status, 400)
    assert.equal((await edit({ price: -5 })).status, 400)
    assert.equal((await edit({ price: 3.141 })).status, 400)
    assert.equal((await edit({ type: "vip" })).status, 200)
    const stale = await book([second, first])
    assert.equal(stale.status, 409)
    const { session } = await stale.json()
    assert.equal(session.tickets[0].type, "vip")
    assert.equal(session.tickets[0].price, 30)
    assert.deepEqual(session.tickets[1], sessions[0].tickets[1])
    assert.equal((await edit({ type: "promo", price: 25 })).status, 400)
    assert.equal((await edit({ type: "standard", price: 25 })).status, 200)
    assert.equal((await book([first, { id: 3, price: 10 }])).status, 409)
    assert.equal((await book([first, first])).status, 400)
    assert.equal((await book([])).status, 400)
    assert.equal((await book([first], 102)).status, 409)
    assert.equal((await book([first], 999)).status, 409)
  })

  let bookingId
  await t.test("parallel public bookings and admin changes preserve all writes", async () => {
    const [a, b, patch] = await Promise.all([
      book([first, second]),
      book([first, second]),
      request("PATCH", "/users/1", { ...price, ticketId: 4, type: "standard", price: 45 }),
    ])
    assert.equal(patch.status, 200)
    assert.deepEqual([a.status, b.status].sort(), [200, 409])
    const success = a.status === 200 ? a : b
    const result = await success.json()
    assert.equal(result.total, 75)
    assert.ok(result.bookingId)
    bookingId = result.bookingId
    const conflict = a.status === 409 ? a : b
    assert.equal((await conflict.json()).session.bookings, undefined)
    const current = await (await request("GET", "/users/1")).json()
    const tickets = current.sessions[0].tickets
    assert.deepEqual(tickets.map(ticket => ticket.isBooked), [true, true, true, false])
    assert.equal(tickets[3].type, "standard")
    assert.equal(tickets[3].price, 45)
    assert.deepEqual(current.sessions[1], sessions[1])
  })

  await t.test("private receipts preserve seat prices and categories after edits", async () => {
    assert.equal((await request("PATCH", "/users/1", { ...price, type: "vip", price: 99 })).status, 200)
    const admin = await request("GET", "/admin")
    assert.equal(admin.headers.get("cache-control"), "private, no-store")
    const [movie] = await admin.json()
    const session = movie.sessions[0]
    assert.equal(session.tickets[0].price, 99)
    assert.equal(session.bookings.length, 1)
    const receipt = session.bookings[0]
    assert.equal(receipt.id, bookingId)
    assert.ok(Number.isFinite(Date.parse(receipt.createdAt)))
    assert.equal(receipt.total, 75)
    assert.deepEqual(receipt.tickets, [
      { id: 1, row: 1, seat: 1, type: "standard", price: 25 },
      { id: 2, row: 1, seat: 2, type: "standard", price: 50 }
    ])
    for (const path of ["/", "/users", "/users/1"]) {
      const response = await fetch(base + path)
      assert.equal(response.status, 200)
      const text = await response.text()
      assert.ok(!text.includes(bookingId))
      assert.ok(!text.includes('"bookings"'))
    }
    const pay = (payment, total) => request("POST", "/users/1/book", {
      sessionId: 101, tickets: [{ id: 4, price: 45 }], payment, total
    })
    assert.equal((await pay("demo", 1)).status, 400)
    assert.equal((await pay("invalid", 45)).status, 400)
    assert.equal((await pay("demo", 45)).status, 400)
    const next = await book([{ id: 4, price: 45 }])
    assert.equal(next.status, 200)
    const paid = await next.json()
    assert.notEqual(paid.bookingId, bookingId)
    assert.match(paid.code, /^KD-[0-9A-F]{8}$/)
    const [fresh] = await (await request("GET", "/admin")).json()
    assert.equal(fresh.sessions[0].bookings.length, 2)
    assert.equal(fresh.sessions[0].bookings[1].payment, undefined)
    assert.equal(fresh.sessions[0].bookings[1].total, 45)
    assert.equal(fresh.sessions[0].bookings[1].code, paid.code)
    const publicFilm = await fetch(base + "/users/1")
    assert.ok(!(await publicFilm.text()).includes(paid.code))
    assert.deepEqual(fresh.sessions[0].bookings[0], receipt)
  })
})
