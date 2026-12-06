// Read, validation and image rules for albums. See directus/README.md, "Access rules".

const GATED = new Set(['albums', 'albums_files'])
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// The public image: at most 1600 px wide, WebP. Sharp drops EXIF and GPS metadata on output.
const PHOTO_TRANSFORM = { width: 1600, withoutEnlargement: true, format: 'webp', quality: 80 }
// The gallery thumbnail: at most 480 px wide, WebP, also without metadata.
const THUMB_TRANSFORM = { width: 480, withoutEnlargement: true, format: 'webp', quality: 70 }
// Short, so a photo taken down or an album set back to draft stops being served quickly.
const PHOTO_CACHE = 'public, max-age=3600'

// Keep in step with youtubeId() in frontend/src/lib/youtube.ts.
// frontend/e2e/albums.spec.ts checks that both accept and refuse the same links.
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/
const WATCH_HOSTS = new Set(['www.youtube.com', 'youtube.com', 'm.youtube.com'])

function youtubeId(value) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (text === '' || text.length > 2048) return null
  let url
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '' || url.hash !== '') return null
  let id = null
  if (url.hostname === 'youtu.be') {
    id = /^\/([^/]+)\/?$/.exec(url.pathname)?.[1] ?? null
  } else if (WATCH_HOSTS.has(url.hostname)) {
    if (url.pathname === '/watch') {
      const ids = url.searchParams.getAll('v')
      id = ids.length === 1 ? ids[0] : null
    } else {
      id = /^\/shorts\/([^/]+)\/?$/.exec(url.pathname)?.[1] ?? null
    }
  }
  return id !== null && YOUTUBE_ID.test(id) ? id : null
}

const KINDS = ['match', 'event']

function invalid(message, field = 'highlights') {
  const error = new Error(message)
  error.name = 'DirectusError'
  error.code = 'INVALID_PAYLOAD'
  error.status = 400
  error.extensions = { field }
  return error
}

// Returns the highlights as a list of { title, url }, or throws for anything else.
// A JSON string is parsed first, because Postgres would store its contents as JSON.
function checkHighlights(value) {
  if (value === null) return null
  let list = value
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list)
    } catch {
      throw invalid('Highlights must be a list of YouTube links')
    }
  }
  if (!Array.isArray(list)) throw invalid('Highlights must be a list of YouTube links')
  return list.map((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw invalid('Each highlight needs a YouTube link')
    }
    const title = item.title ?? null
    if (title !== null && (typeof title !== 'string' || title.length > 255)) {
      throw invalid('A highlight title must be text of at most 255 characters')
    }
    if (youtubeId(item.url) === null) {
      throw invalid('Each highlight needs an https YouTube link, for example https://www.youtube.com/watch?v=… or https://youtu.be/…')
    }
    return { title, url: item.url.trim() }
  })
}

function checkAlbum(payload) {
  if (!payload || typeof payload !== 'object') return payload
  if ('kind' in payload && !KINDS.includes(payload.kind)) throw invalid('An album is for a match or an event', 'kind')
  if (!('highlights' in payload)) return payload
  return { ...payload, highlights: checkHighlights(payload.highlights) }
}

function isStaff(accountability) {
  // Staff means admin or app access. Future roles with app access also see drafts.
  return accountability?.admin === true || accountability?.app === true
}

// Visitors pick one of two fixed sizes, never a free width, format or transform.
// No size gives the web copy, size=thumb the thumbnail; anything else (including a repeated size) is refused.
function photoTransform(size) {
  if (size === undefined) return PHOTO_TRANSFORM
  if (size === 'thumb') return THUMB_TRANSFORM
  return null
}

function notFound(res) {
  // Draft-album files, unlinked files and unknown ids all get this same answer.
  res.status(404).set('Cache-Control', 'no-store')
    .json({ errors: [{ message: 'Not found', extensions: { code: 'NOT_FOUND' } }] })
}

export default ({ filter, init }, { services, database, getSchema }) => {
  init('routes.before', ({ app }) => {
    // Same approach as fixture-rules: MetaService counts bypass items.query, and
    // total_count ignores its filter, so non-staff get no meta for albums or their photos.
    app.use(['/items/:collection', '/items//:collection'], (req, _res, next) => {
      if (GATED.has(req.params.collection) && !isStaff(req.accountability)) {
        const { meta: _meta, ...query } = req.sanitizedQuery
        req.sanitizedQuery = query
        if (req.method === 'SEARCH' && req.body?.query) {
          const { meta: _bodyMeta, ...bodyQuery } = req.body.query
          req.body.query = bodyQuery
        }
      }
      next()
    })

    // Public photos of published albums. Public has no directus_files permission, so
    // /assets/:id refuses it; this route serves only a resized copy without metadata.
    app.get('/album-photos/:fileId', async (req, res, next) => {
      try {
        const id = req.params.fileId
        if (!FILE_ID.test(id)) return notFound(res)
        const transform = photoTransform(req.query.size)
        if (transform === null) return notFound(res)
        const linked = await database('albums_files')
          .join('albums', 'albums.id', 'albums_files.albums_id')
          .join('directus_files', 'directus_files.id', 'albums_files.directus_files_id')
          .where('albums_files.directus_files_id', id)
          .andWhere('albums.status', 'published')
          .whereIn('directus_files.type', PHOTO_TYPES)
          .first('albums_files.id')
        if (!linked) return notFound(res)
        const assets = new services.AssetsService({ knex: database, schema: await getSchema() })
        const { stream, file, stat } = await assets.getAsset(id, { transformationParams: transform }, undefined, true)
        res.status(200)
        res.set({
          'Content-Type': file.type,
          'Content-Length': String(stat.size),
          'Cache-Control': PHOTO_CACHE,
          'Content-Security-Policy': "default-src 'none'",
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Resource-Policy': 'cross-origin',
        })
        if (req.method === 'HEAD') return res.end()
        const source = await stream()
        source.on('error', (error) => {
          source.destroy()
          if (res.headersSent) res.end()
          else next(error)
        })
        source.pipe(res)
      } catch (error) {
        next(error)
      }
    })
  })

  // Directus Core without a licence drops filtered permissions, so this hook, not a
  // permission, limits non-staff reads to published albums and their photo links.
  filter('albums.items.query', (query, _meta, context) => {
    if (isStaff(context.accountability)) return query
    return { ...query, filter: { _and: [query.filter ?? {}, { status: { _eq: 'published' } }] } }
  })

  filter('albums_files.items.query', (query, _meta, context) => {
    if (isStaff(context.accountability)) return query
    return { ...query, filter: { _and: [query.filter ?? {}, { albums_id: { status: { _eq: 'published' } } }] } }
  })

  // Kind is match or event, and highlights hold YouTube links only, for every account including admin.
  filter('albums.items.create', (payload) => checkAlbum(payload))
  filter('albums.items.update', (payload) => checkAlbum(payload))
}
