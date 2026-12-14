// Ба браузер танҳо ду суроғаи маҳаллии фронт иҷозат доранд.
export function cors(req, res) {
  const origin = req.headers.origin
  res.setHeader("Vary", "Origin")
  if (origin === "http://localhost:3000" || origin === "http://127.0.0.1:3000") {
    res.setHeader("Access-Control-Allow-Origin", origin)
  }
  if (req.method !== "OPTIONS") return false

  res.writeHead(204, {
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Kadr-Visitor, X-Kadr-Receipt"
  })
  res.end()
  return true
}
