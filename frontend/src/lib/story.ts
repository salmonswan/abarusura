export const steps = [
  {
    year: '1890s', heading: 'The Abarusura',
    text: 'Omukama Kabalega Cwa II raised an elite force to defend the Bunyoro-Kitara Kingdom. They were known for discipline and courage. We carry their name.',
  },
  {
    year: '2025', heading: 'Seven social workers',
    text: 'The club was started by seven social workers who wanted to change their community through sport. Home is Sir Tito Winyi Stadium in Kiryatete, Hoima City.',
  },
  {
    year: 'Today', heading: 'The academy',
    text: 'schools play with us: 5 primary and 3 secondary, boys and girls, across Bunyoro.',
  },
  {
    year: 'Next', heading: 'The Kabalega 7s',
    text: 'Our tournament brings clubs from across the region to Hoima, and puts health, education and our values at the centre of the game.',
  },
]

export function ballTop(progress: number): number {
  return 4 + Math.max(0, Math.min(1, progress)) * 90
}

export function progressOf(stepsTop: number, stepsHeight: number, viewportHeight: number): number {
  return Math.max(0, Math.min(1, (viewportHeight * 0.5 - stepsTop) / stepsHeight))
}

export function currentStep(tops: number[], viewportHeight: number): number {
  let current = 0
  for (let index = 0; index < tops.length; index++) {
    if (tops[index] < viewportHeight * 0.55) current = index
  }
  return current
}
