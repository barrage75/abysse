export function sanitizeAnswerInput(value: string): string {
  let sanitized = ''
  let started = false
  for (const character of value) {
    if (character >= '0' && character <= '9') {
      sanitized += character
      started = true
    } else if (character === '-' && !started) {
      sanitized = '-'
      started = true
    } else if (character.trim() !== '') {
      started = true
    }
  }
  return sanitized
}
