export type ErrorCopy = { kicker: string; title: string; sentence: string }

const notFound: ErrorCopy = {
  kicker: 'ERROR 404',
  title: 'Page not found',
  sentence: 'The address may be mistyped, or the page has moved.',
}

const general: ErrorCopy = {
  kicker: 'SORRY',
  title: 'Something went wrong',
  sentence: 'Something broke on our side, so please try again soon.',
}

/** Copy for the error page. It depends only on the status, so no error detail can reach the page. */
export function errorCopy(status: number): ErrorCopy {
  return status === 404 ? notFound : general
}
