import { sendJson, publicFields, adminFields } from "./http.js"
import { loadMovies, saveMovies } from "./store.js"
import { customerOrders } from "./orders.js"

// GET /users. Бо нишонаи браузер танҳо чиптаҳои ҳамин харидорро медиҳем.
export async function listMovies(req, res) {
  const movies = await loadMovies()
  res.setHeader("Cache-Control", "private, no-store")

  const visitor = req.headers["x-kadr-visitor"]
  const receipt = req.headers["x-kadr-receipt"]
  if (visitor || receipt) {
    return sendJson(res, 200, customerOrders(movies, visitor, receipt), publicFields)
  }
  sendJson(res, 200, movies, publicFields)
}

// GET /users/:id
export async function getMovie(req, res, id) {
  const movies = await loadMovies()
  const movie = movies.find(movie => movie.id === id)
  if (!movie) return sendJson(res, 404, { error: "Movie not found" })
  sendJson(res, 200, movie, publicFields)
}

// GET /admin
export async function adminMovies(req, res) {
  const movies = await loadMovies()
  res.setHeader("Cache-Control", "private, no-store")
  sendJson(res, 200, movies, adminFields)
}

// Ба POST ва PUT танҳо майдонҳои форма лозиманд.
function movieFields(body) {
  const { name, genre, director, description, image, video, year, durationMinutes } = body
  for (const text of [name, genre, director, description, image, video]) {
    if (typeof text !== "string" || !text.trim()) return null
  }
  if (!Number.isInteger(year) || year < 1) return null
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1) return null
  return { name, genre, director, description, image, video, year, durationMinutes }
}

// POST /users
export async function createMovie(req, res) {
  const fields = movieFields(req.body)
  if (!fields) return sendJson(res, 400, { error: "Invalid movie" })

  const movies = await loadMovies()
  let id = 1
  for (const movie of movies) {
    if (movie.id >= id) id = movie.id + 1
  }
  const movie = { id, ...fields, titleRu: fields.name, status: true, sessions: [] }
  movies.push(movie)
  await saveMovies(movies)
  sendJson(res, 201, movie, adminFields)
}

// PUT /users/:id. Сеансҳо ва чиптаҳо аз база мемонанд.
export async function editMovie(req, res, id) {
  const fields = movieFields(req.body)
  if (!fields) return sendJson(res, 400, { error: "Invalid movie" })

  const movies = await loadMovies()
  const index = movies.findIndex(movie => movie.id === id)
  if (index === -1) return sendJson(res, 404, { error: "Movie not found" })

  const old = movies[index]
  const movie = { ...old, ...fields }
  const renamed = old.name !== movie.name
  if (renamed) movie.titleRu = movie.name
  if (renamed || old.image !== movie.image) delete movie.backdrop
  if (renamed || old.description !== movie.description) {
    delete movie.descriptionRu
    delete movie.descriptionEn
  }
  movies[index] = movie
  await saveMovies(movies)
  sendJson(res, 200, movie, adminFields)
}

// DELETE /users/:id
export async function deleteMovie(req, res, id) {
  const movies = await loadMovies()
  const movie = movies.find(movie => movie.id === id)
  if (!movie) return sendJson(res, 404, { error: "Movie not found" })
  if (movie.sessions.find(session => session.bookings?.length)) {
    return sendJson(res, 409, { error: "Movie has orders" })
  }

  await saveMovies(movies.filter(movie => movie.id !== id))
  sendJson(res, 204)
}
