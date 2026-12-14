import { createHash, randomUUID } from "node:crypto"
import { sendJson, publicFields } from "./http.js"
import { loadMovies, saveMovies } from "./store.js"
import { release, validName, validPrice } from "./tickets.js"

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

function ownerKey(visitor) {
  if (typeof visitor !== "string" || !uuid.test(visitor)) return null
  return createHash("sha256").update(visitor).digest("hex")
}

function owns(order, visitor, receipt) {
  if (order.owner) return order.owner === ownerKey(visitor)
  // Older receipts used a random UUID stored in the purchaser's tab.
  return uuid.test(receipt) && order.id === receipt
}

export function customerOrders(movies, visitor, receipt) {
  const orders = []
  for (const movie of movies) {
    for (const session of movie.sessions) {
      for (const order of session.bookings || []) {
        if (!owns(order, visitor, receipt)) continue
        orders.push({
          ...order,
          movieId: movie.id, name: movie.name, titleRu: movie.titleRu, image: movie.image,
          sessionId: session.id, cinema: session.cinema, hall: session.hall,
          format: session.format, date: session.date, time: session.time
        })
      }
    }
  }
  return orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

async function cancelOrder(res, movies, session, body) {
  const order = session.bookings?.find(order => order.id === body.bookingId)
  if (!order || !owns(order, body.visitor, body.legacy)) {
    return sendJson(res, 404, { cancelled: false })
  }
  if (order.cancelledAt) return sendJson(res, 409, { cancelled: false })

  release(session, order)
  await saveMovies(movies)
  sendJson(res, 200, { cancelled: true })
}

// POST /users/:id/book
export async function book(req, res, id) {
  const body = req.body
  if (!Number.isInteger(body.sessionId)) {
    return sendJson(res, 400, { error: "Invalid session" })
  }

  const movies = await loadMovies()
  const movie = movies.find(movie => movie.id === id)
  const session = movie?.sessions.find(session => session.id === body.sessionId)
  // Душанбе, UTC+05:00.
  const start = session && Date.parse(session.date + "T" + session.time + ":00+05:00")
  if (!start || start <= Date.now()) {
    return sendJson(res, 409, { error: "Session unavailable", session: null })
  }
  if (body.action === "cancel") return cancelOrder(res, movies, session, body)

  // Брон танҳо маълумоти ҷой ва соҳибро қабул мекунад.
  const fields = ["sessionId", "tickets", "visitor", "customerName"]
  for (const key of Object.keys(body)) {
    if (!fields.includes(key)) return sendJson(res, 400, { error: "Invalid booking details" })
  }
  const owner = ownerKey(body.visitor)
  if (body.visitor !== undefined && !owner) return sendJson(res, 400, { error: "Invalid visitor" })
  if (body.customerName !== undefined && !validName(body.customerName)) {
    return sendJson(res, 400, { error: "Invalid name" })
  }
  if (!Array.isArray(body.tickets) || !body.tickets.length) {
    return sendJson(res, 400, { error: "Select a seat" })
  }

  // Аввал ҳамаи ҷойҳоро месанҷем. Агар яке банд бошад, ҳеҷ чиз сабт намешавад.
  const selected = []
  let total = 0
  for (const item of body.tickets) {
    if (!Number.isInteger(item?.id) || !validPrice(item.price)) {
      return sendJson(res, 400, { error: "Invalid ticket" })
    }
    if (selected.find(ticket => ticket.id === item.id)) {
      return sendJson(res, 400, { error: "Duplicate ticket" })
    }
    const ticket = session.tickets.find(ticket => ticket.id === item.id)
    if (!ticket || ticket.isBooked || ticket.price !== item.price) {
      return sendJson(res, 409, { error: "Selection changed", session }, publicFields)
    }
    selected.push(ticket)
    total += Math.round(ticket.price * 100)
  }
  if (!Number.isSafeInteger(total)) return sendJson(res, 400, { error: "Invalid total" })

  const bookingId = randomUUID()
  const booking = {
    id: bookingId,
    code: "KD-" + bookingId.slice(0, 8).toUpperCase(),
    customerName: body.customerName?.trim(),
    owner,
    createdAt: new Date().toISOString(),
    total: total / 100,
    tickets: selected.map(({ id, row, seat, type, price }) => ({ id, row, seat, type, price }))
  }
  if (!session.bookings) session.bookings = []
  session.bookings.push(booking)
  for (const ticket of selected) ticket.isBooked = true
  await saveMovies(movies)
  sendJson(res, 200, { bookingId, code: booking.code, total: booking.total, session }, publicFields)
}
