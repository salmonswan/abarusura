import { randomUUID } from 'node:crypto'

async function publicPolicy(trx) {
  const access = await trx('directus_access').whereNull('role').whereNull('user').select('policy')
  if (access.length !== 1) throw new Error('Public policy not found')
  return access[0].policy
}

export async function up(knex) {
  await knex.transaction(async (trx) => {
    const publicId = await publicPolicy(trx)
    await trx('directus_permissions').where({ policy: publicId, collection: 'fixtures' }).delete()
    // Core 12.6.1 treats any field list other than '*' as a custom rule and
    // drops it without a licence. The snapshot is the field list, guarded by
    // the access spec. The fixture-rules hook limits non-staff to published rows.
    await trx('directus_permissions').insert({
      policy: publicId,
      collection: 'fixtures',
      action: 'read',
      fields: '*',
    })

    const policy = randomUUID()
    const role = randomUUID()
    await trx('directus_policies').insert({
      id: policy,
      name: 'Club staff',
      icon: 'sports_rugby',
      app_access: true,
      admin_access: false,
      enforce_tfa: false,
      description: 'Create, read, change and delete fixtures. Nothing else.',
    })
    await trx('directus_roles').insert({ id: role, name: 'Club staff', icon: 'sports_rugby' })
    await trx('directus_access').insert({ id: randomUUID(), role, policy })
    await trx('directus_permissions').insert(
      ['create', 'read', 'update', 'delete'].map((action) => ({
        policy,
        collection: 'fixtures',
        action,
        fields: '*',
      })),
    )
  })
}

export async function down(knex) {
  await knex.transaction(async (trx) => {
    const publicId = await publicPolicy(trx)
    const policies = await trx('directus_policies').where({ name: 'Club staff' }).select('id')
    for (const { id } of policies) {
      const access = await trx('directus_access').where({ policy: id }).select('role')
      await trx('directus_permissions').where({ policy: id }).delete()
      await trx('directus_access').where({ policy: id }).delete()
      const roles = access.map(({ role }) => role).filter(Boolean)
      if (roles.length) await trx('directus_roles').whereIn('id', roles).delete()
      await trx('directus_policies').where({ id }).delete()
    }
    await trx('directus_permissions').where({ policy: publicId, collection: 'fixtures', action: 'read' }).delete()
  })
}
