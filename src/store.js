import { readFile, writeFile, rename } from "node:fs/promises"
import { fileURLToPath } from "node:url"

const FILE = process.env.MOVIE_DATA_FILE || fileURLToPath(new URL("./nodes.json", import.meta.url))

export async function loadMovies() {
  try {
    return JSON.parse(await readFile(FILE, "utf8"))
  } catch (err) {
    if (err.code === "ENOENT") return []
    throw err
  }
}

export async function saveMovies(movies) {
  // Аввал нусхаи навро пурра менависем, то файли пешина вайрон нашавад.
  const temp = FILE + "." + process.pid + ".tmp"
  await writeFile(temp, JSON.stringify(movies, null, 2))
  await rename(temp, FILE)
}
