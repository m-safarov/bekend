import { emitKeypressEvents } from "node:readline"
import { on } from "node:events"
import { stdin, stdout } from "node:process"
import { setPassword } from "./password.js"

async function prompt(label) {
  stdout.write(label)
  const chars = []
  for await (const [char, key] of on(stdin, "keypress", { close: ["end"] })) {
    if (key.name === "return" || key.name === "enter") {
      stdout.write("\n")
      return chars.join("")
    }
    if (key.ctrl && key.name === "c") break
    if (key.name === "backspace") {
      if (chars.length) {
        chars.splice(-1, 1)
        stdout.write("\b \b")
      }
    } else if (char && !key.ctrl && !key.meta && !/[\x00-\x1f\x7f]/.test(char)) {
      chars.push(char)
      stdout.write("*")
    }
  }
  stdout.write("\n")
  throw new Error("Ввод отменён.")
}

try {
  if (!stdin.isTTY || !stdout.isTTY) throw new Error("Запустите npm run password в терминале.")
  if (process.env.ADMIN_PASSWORD) throw new Error("Сначала уберите переменную ADMIN_PASSWORD.")
  emitKeypressEvents(stdin)
  stdin.setRawMode(true)
  const password = await prompt("Новый пароль (12–128 знаков, буквы и цифра или символ): ")
  const confirmation = await prompt("Повторите пароль: ")
  await setPassword(password, confirmation)
  console.log("Пароль для admin сохранён.")
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  if (stdin.isTTY) stdin.setRawMode(false)
  stdin.pause()
}
