export function nextTab(index: number, key: string, count: number): number | null {
  switch (key) {
    case 'ArrowRight': return (index + 1) % count
    case 'ArrowLeft': return (index + count - 1) % count
    case 'Home': return 0
    case 'End': return count - 1
    default: return null
  }
}
