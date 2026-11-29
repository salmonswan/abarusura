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

function isStaff(accountability) {
  // Staff means admin or app access. Future roles with app access also see drafts.
  return accountability?.admin === true || accountability?.app === true
}

export default ({ filter, init }) => {
  // This runs after authentication and query sanitizing, before the core routes.
  // MetaService counts bypass items.query, and total_count ignores its filter.
  init('routes.before', ({ app }) => {
    // The core /items mount consumes an optional slash, so /items//fixtures also resolves.
    // Match decoded collection params rather than a raw, percent-encoded fixture path.
    app.use(['/items/:collection', '/items//:collection'], (req, _res, next) => {
      if (req.params.collection === 'fixtures' && !isStaff(req.accountability)) {
        // The global sanitizer freezes its query. Replace rather than mutate it.
        const { meta: _meta, ...query } = req.sanitizedQuery
        req.sanitizedQuery = query
        // SEARCH sanitizes body.query again inside the items controller.
        if (req.method === 'SEARCH' && req.body?.query) {
          const { meta: _bodyMeta, ...bodyQuery } = req.body.query
          req.body.query = bodyQuery
        }
      }
      next()
    })
  })
  filter('fixtures.items.query', (query, _meta, context) => {
    if (isStaff(context.accountability)) return query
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
