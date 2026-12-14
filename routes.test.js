import test from "node:test"
import assert from "node:assert/strict"
import { once } from "node:events"
import { randomUUID } from "node:crypto"
import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"

test("movie API on an isolated JSON file", async t => {
  const dir = await mkdtemp(join(tmpdir(), "kadr-routes-"))
  const file = join(dir, "movies.json")
  const visitor = randomUUID()
  const receipt = randomUUID()
  const movie = {
    id: 7, name: "Cinema", sessions: [{
      id: 12, date: "2099-01-01", time: "20:00",
      tickets: [
        { id: 1, row: 1, seat: 1, price: 10, isBooked: false },
        { id: 2, row: 1, seat: 2, price: 20, isBooked: true, customerName: "Private" }
      ],
      bookings: [{ id: receipt, total: 50, tickets: [{ id: 3, price: 50 }] }]
    }]
  }
  const original = JSON.stringify([{ id: 2, sessions: [] }, movie, { id: 8, sessions: [] }])
  await writeFile(file, original)
  process.env.MOVIE_DATA_FILE = file
  process.env.ADMIN_PASSWORD = randomUUID()
  process.env.ADMIN_CODE = "admin"
  process.env.PORT = "0"
  const { default: server } = await import("./src/server.js")
  if (!server.address()) await once(server, "listening")
  t.after(() => server.close())
  const url = "http://127.0.0.1:" + server.address().port
  const request = (method, path, body, headers) => fetch(url + path, { method, headers, body })
  const send = data => request("POST", "/users/7/book", JSON.stringify(data))
  const login = await request("POST", "/login", JSON.stringify({
    code: "admin", password: process.env.ADMIN_PASSWORD
  }))
  const admin = { Authorization: "Bearer " + (await login.json()).token }

  await t.test("invalid bodies do not change the file", async () => {
    for (const body of ["", "{", "null", "[]", "true", '"text"', '{"name":"' + "я".repeat(40000) + '"}']) {
      const res = await request("POST", "/users/7/book", body)
      assert.equal(res.status, 400)
    }
    assert.equal(await readFile(file, "utf8"), original)
  })

  await t.test("DELETE only removes the matching movie and sends an empty 204", async () => {
    const remove = id => request("DELETE", "/users/" + id, undefined, admin)
    assert.equal((await remove(999)).status, 404)
    assert.equal((await remove(7)).status, 409)
    const res = await remove(2)
    assert.equal(res.status, 204)
    assert.equal(await res.text(), "")
    assert.equal((await remove(2)).status, 404)
    const movies = JSON.parse(await readFile(file, "utf8"))
    assert.deepEqual(movies.map(item => item.id), [7, 8])
  })

  await t.test("invalid storage is reported and the next write still works", async t => {
    const saved = await readFile(file, "utf8")
    const remove = () => request("DELETE", "/users/8", undefined, admin)
    await writeFile(file, "{")
    const errors = t.mock.method(console, "error", () => {})
    assert.equal((await remove()).status, 500)
    assert.ok(errors.mock.calls[0].arguments[0] instanceof SyntaxError)
    errors.mock.restore()
    assert.equal(await readFile(file, "utf8"), "{")
    await writeFile(file, saved)
    assert.equal((await remove()).status, 204)
  })

  await t.test("an old receipt can be cancelled after its seat was removed", async () => {
    const res = await send({ sessionId: 12, action: "cancel", bookingId: receipt, legacy: receipt })
    assert.deepEqual(await res.json(), { cancelled: true })
  })

  await t.test("both success and conflict return the updated session without private data", async () => {
    const book = () => send({ visitor, sessionId: 12, tickets: [{ id: 1, price: 10 }] })
    const responses = await Promise.all([book(), book(), book()])
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 409, 409])
    for (const res of responses) {
      const { session } = await res.json()
      assert.equal(session.id, 12)
      assert.equal(session.tickets[0].isBooked, true)
      assert.equal(session.tickets[1].customerName, undefined)
      assert.equal(session.bookings, undefined)
      assert.ok(!JSON.stringify(session).includes(visitor))
    }
  })
})
