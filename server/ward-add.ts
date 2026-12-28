import { parseArgs } from 'node:util'
import { addWard, script, welcomeLetter } from './new-ward.ts'
import { linkToken } from './tokens.ts'

const HELP = `Adds a ward:

npm run ward:add -- --slug provo-ysa-180 --name "Provo YSA 180th Ward" --short "180th Ward" \\
  --stake "Provo Utah YSA 12th Stake" --city "Provo, Utah" --address "Building, City, UT 84602" \\
  --sacrament "10:20 AM" --second-hour "11:20 AM" --semester "Winter 2027" \\
  --leader "Their name" --email them@example.com

Optional: --temple "Provo City Center Temple", --tagline "Welcome to our ward"
Add --hosted for a database that isn't on this computer.`

const text = { type: 'string' } as const

script(async () => {
  const { values } = parseArgs({
    options: {
      slug: text, name: text, short: text, stake: text, city: text, address: text, sacrament: text, 'second-hour': text,
      semester: text, leader: text, email: text, temple: text, tagline: text, hosted: { type: 'boolean' },
    },
  })
  const need = (key: Exclude<keyof typeof values, 'hosted'>) => {
    const value = values[key]?.trim()
    if (!value) throw new Error(`--${key} is missing.\n\n${HELP}`)
    return value
  }
  const slug = need('slug')
  const email = need('email')
  const password = linkToken(16)
  const name = need('name')
  const address = need('address')
  await addWard({
    slug,
    settings: {
      wardName: name,
      shortName: need('short'),
      stakeName: need('stake'),
      city: need('city'),
      temple: values.temple,
      tagline: values.tagline ?? 'Welcome to our ward',
      sacramentTime: need('sacrament'),
      secondHourTime: need('second-hour'),
      address,
      mapsQuery: address,
      semester: need('semester'),
      welcomeLetter: welcomeLetter(name),
    },
    account: { name: need('leader'), email, password },
    listed: true,
  })
  console.log(`Added ${name} at /${slug}. Texting is off.`)
  console.log(`Sign in at /${slug}/portal as ${email} with this temporary password: ${password}`)
  console.log('Send it to them privately. They choose their own the first time they sign in.')
})
