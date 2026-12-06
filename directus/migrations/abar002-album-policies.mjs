// Albums: Public reads albums and their photo links, Club staff manage albums and files.
// Directus Core without a licence drops filtered permissions, so the album-rules hook
// limits non-staff reads to published albums. Public gets no directus_files permission:
// photos reach visitors only through the gated /album-photos/:fileId route.

const PUBLIC_READ = ['albums', 'albums_files']
const STAFF_CRUD = ['albums', 'albums_files', 'directus_files']
const CRUD = ['create', 'read', 'update', 'delete']

async function publicPolicy(trx) {
  const access = await trx('directus_access').whereNull('role').whereNull('user').select('policy')
  if (access.length !== 1) throw new Error('Public policy not found')
  return access[0].policy
}

async function staffPolicy(trx) {
  const policies = await trx('directus_policies').where({ name: 'Club staff' }).select('id')
  if (policies.length !== 1) throw new Error('Club staff policy not found')
  return policies[0].id
}

export async function up(knex) {
  await knex.transaction(async (trx) => {
    const publicId = await publicPolicy(trx)
    const staffId = await staffPolicy(trx)
    await trx('directus_permissions').where({ policy: publicId }).whereIn('collection', PUBLIC_READ).delete()
    await trx('directus_permissions').where({ policy: staffId })
      .whereIn('collection', [...STAFF_CRUD, 'directus_folders']).delete()
    await trx('directus_permissions').insert(PUBLIC_READ.map((collection) => ({
      policy: publicId, collection, action: 'read', fields: '*',
    })))
    await trx('directus_permissions').insert([
      ...STAFF_CRUD.flatMap((collection) => CRUD.map((action) => ({ policy: staffId, collection, action, fields: '*' }))),
      { policy: staffId, collection: 'directus_folders', action: 'read', fields: '*' },
    ])
    await trx('directus_policies').where({ id: staffId }).update({
      description: 'Create, read, change and delete fixtures, albums and files. Nothing else.',
    })
  })
}

export async function down(knex) {
  await knex.transaction(async (trx) => {
    const publicId = await publicPolicy(trx)
    await trx('directus_permissions').where({ policy: publicId }).whereIn('collection', PUBLIC_READ).delete()
    const policies = await trx('directus_policies').where({ name: 'Club staff' }).select('id')
    for (const { id } of policies) {
      await trx('directus_permissions').where({ policy: id })
        .whereIn('collection', [...STAFF_CRUD, 'directus_folders']).delete()
      await trx('directus_policies').where({ id }).update({
        description: 'Create, read, change and delete fixtures. Nothing else.',
      })
    }
  })
}
