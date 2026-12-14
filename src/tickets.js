import { sendJson, adminFields } from "./http.js"
import { loadMovies, saveMovies } from "./store.js"

export function validName(name) {
  if (typeof name !== "string") return false
  return /^\p{L}[\p{L} .’'-]{1,59}$/u.test(name.trim())
}

export function validPrice(price) {
  if (!Number.isFinite(price) || price < 0) return false
  if (price !== Number(price.toFixed(2))) return false
  return Number.isSafeInteger(Math.round(price * 100))
}

// Як ҷой метавонад дар чиптаи кӯҳна ҳам бошад.
function activeOrder(session, ticketId) {
  for (const order of session.bookings || []) {
    if (order.cancelledAt || order.releasedIds?.includes(ticketId)) continue
    if (order.tickets.find(ticket => ticket.id === ticketId)) return order
  }
}

// The original receipt stays intact even if the administrator releases one seat.
// Админ як ҷойро озод мекунад. Харидор тамоми бронро бекор мекунад.
export function release(session, order, ticketId) {
  if (!order.releasedIds) order.releasedIds = []
  if (order.originalTotal === undefined) order.originalTotal = order.total

  let full = 0
  let rest = 0
  for (const item of order.tickets) {
    const price = Math.round(item.price * 100)
    full += price
    if (order.releasedIds.includes(item.id)) continue
    if (ticketId !== undefined && item.id !== ticketId) {
      rest += price
      continue
    }

    const ticket = session.tickets.find(ticket => ticket.id === item.id)
    if (ticket) {
      ticket.isBooked = false
      delete ticket.customerName
    }
    order.releasedIds.push(item.id)
  }

  // Барои бронҳои кӯҳна таносуби маблағи сабтшударо нигоҳ медорем.
  order.total = full ? Math.round(order.originalTotal * 100 * rest / full) / 100 : 0
  if (order.releasedIds.length === order.tickets.length) {
    order.cancelledAt = new Date().toISOString()
  }
}

// PATCH /users/:id
export async function updatePrice(req, res, id) {
  const body = req.body
  const movies = await loadMovies()
  const movie = movies.find(movie => movie.id === id)
  if (!movie) return sendJson(res, 404, { error: "Movie not found" })

  const session = movie.sessions.find(session => session.id === body.sessionId)
  const ticket = session?.tickets.find(ticket => ticket.id === body.ticketId)
  if (!ticket || !validPrice(body.price)) {
    return sendJson(res, 400, { error: "Invalid ticket or price" })
  }
  if (body.type !== undefined && body.type !== "standard" && body.type !== "vip") {
    return sendJson(res, 400, { error: "Invalid category" })
  }

  if (body.isBooked !== undefined) {
    if (typeof body.isBooked !== "boolean" || (body.customerName && !validName(body.customerName))) {
      return sendJson(res, 400, { error: "Invalid status or name" })
    }
    const order = activeOrder(session, ticket.id)
    const current = order?.id || ""
    if (ticket.isBooked === body.isBooked ||
        (body.expectedBooking !== undefined && body.expectedBooking !== current)) {
      return sendJson(res, 409, { error: "Seat changed" })
    }

    if (!body.isBooked && order) release(session, order, ticket.id)
    ticket.isBooked = body.isBooked
    if (body.isBooked && body.customerName) ticket.customerName = body.customerName.trim()
    else delete ticket.customerName
  }

  ticket.price = body.price
  if (body.type !== undefined) ticket.type = body.type
  await saveMovies(movies)
  sendJson(res, 200, movie, adminFields)
}
