function isBalanced(text: string): boolean {
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
  const open: Array<string> = []
  for (const char of text) {
    if ('([{'.includes(char)) {
      open.push(char)
    } else if (pairs[char] != null && open.pop() !== pairs[char]) {
      return false
    }
  }
  return open.length === 0
}

export { isBalanced }
