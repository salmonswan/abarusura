function invalid() {
  const error = new Error("A men's or women's fixture needs an opponent")
  error.name = 'DirectusError'
  error.code = 'INVALID_PAYLOAD'
  error.status = 400
  error.extensions = { field: 'opponent' }
  return error
}

function needsOpponent(row) {
  return row.team !== 'academy' && !(typeof row.opponent === 'string' && row.opponent.trim() !== '')
}

export default ({ filter }) => {
  filter('fixtures.items.query', (query, _meta, context) => {
    if (context.accountability?.user) return query
    return {
      ...query,
      filter: { _and: [query.filter ?? {}, { status: { _eq: 'published' } }] },
    }
  })

  filter('fixtures.items.create', (payload) => {
    if (needsOpponent(payload)) throw invalid()
    return payload
  })

  filter('fixtures.items.update', async (payload, meta, context) => {
    if (!('team' in payload) && !('opponent' in payload)) return payload
    const rows = await context.database('fixtures').select('id', 'team', 'opponent').whereIn('id', meta.keys)
    for (const row of rows) {
      if (needsOpponent({ ...row, ...payload })) throw invalid()
    }
    return payload
  })
}
