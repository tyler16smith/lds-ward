import { parseArgs } from 'node:util'
import { NUMBER_GROUPS, toMobile, type NumberGroup } from '../shared/texting.ts'
import { db } from './db.ts'
import { script } from './new-ward.ts'
import { textNumbers } from './schema.ts'

/** Saves the numbers every ward texts from. Run it again to change one. */
script(async () => {
  const { positionals } = parseArgs({ allowPositionals: true, options: { hosted: { type: 'boolean' } } })
  const wanted = positionals.map((pair) => {
    const [group, phone] = pair.split('=')
    const number = toMobile(phone)
    if (!NUMBER_GROUPS.includes(group as NumberGroup) || !number) {
      throw new Error(`Can't read "${pair}". Write each one like ward=801-555-0100. The groups are ${NUMBER_GROUPS.join(', ')}.`)
    }
    return { group: group as NumberGroup, number }
  })
  for (const { group, number } of wanted) {
    await db
      .insert(textNumbers)
      .values({ group, number })
      .onConflictDoUpdate({ target: [textNumbers.group, textNumbers.wardId], set: { number } })
  }
  const saved = await db.select().from(textNumbers).orderBy(textNumbers.id)
  for (const { group, wardId, number } of saved) console.log(`${group}: ${number}${wardId ? ` (only ward ${wardId})` : ''}`)
  if (saved.length === 0) console.log(`None yet. Add them like this: npm run text:numbers -- ${NUMBER_GROUPS.map((g) => `${g}=801-555-0100`).join(' ')}`)
})
