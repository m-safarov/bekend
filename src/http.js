export async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 65536) return null
    chunks.push(chunk)
  }

  try {
    const text = Buffer.concat(chunks).toString("utf8")
    const body = JSON.parse(text)
    if (!body || typeof body !== "object" || Array.isArray(body)) return null
    return body
  } catch {
    return null
  }
}

export function sendJson(res, status, data, filter) {
  const text = JSON.stringify(data, filter)
  res.writeHead(status, { "Content-Type": "application/json" })
  res.end(text)
}

// Ба тамошобин рӯйхати бронҳо ва номи харидорро намефиристем.
export function publicFields(key, value) {
  if (key === "bookings" || key === "customerName" || key === "owner") return
  return value
}

export function adminFields(key, value) {
  if (key !== "owner") return value
}
