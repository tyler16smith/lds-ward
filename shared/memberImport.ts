/** Reading a ward list from a CSV, and working out who on it is already a member. */

import { organizationFor, toMobile, type Gender, type Organization } from './texting.ts'
import { wardToday } from './time.ts'

export const MAX_IMPORT = 1000

/**
 * The columns we can use, and headings that mean them, best first. Compared without spaces, case or punctuation.
 * Never add texting consent. Someone agrees on the survey, or a leader records that they said so.
 */
const HEADINGS = {
  name: ['name', 'fullname', 'preferredname', 'membername', 'displayname', 'member'],
  firstName: ['firstname', 'first', 'preferredfirstname', 'givenname', 'givennames'],
  lastName: ['lastname', 'last', 'surname', 'familyname'],
  phone: ['mobilephone', 'mobile', 'cellphone', 'cell', 'phone', 'phonenumber', 'mobilenumber', 'individualphone', 'phone1value'],
  email: ['email', 'emailaddress', 'individualemail', 'email1value'],
  birthday: ['birthday', 'birthdate', 'dateofbirth', 'dob'],
  gender: ['gender', 'sex'],
  organization: ['organization', 'organisation', 'quorum'],
  calling: ['calling', 'callings', 'position'],
} as const
export type ImportField = keyof typeof HEADINGS
export const IMPORT_FIELDS = Object.keys(HEADINGS) as ImportField[]
export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  name: 'Name',
  firstName: 'First name',
  lastName: 'Last name',
  phone: 'Phone',
  email: 'Email',
  birthday: 'Birthday',
  gender: 'Gender',
  organization: 'Organization',
  calling: 'Calling',
}

/** Which column each field comes from, or null for none. */
export type ImportColumns = Record<ImportField, number | null>

export type ImportMember = {
  name: string
  phone: string | null
  email: string | null
  birthday: string | null
  calling: string | null
  gender: Gender | null
  organization: Organization | null
}

/** `row` is the row's number in a spreadsheet. Notes say what was left out or needs a look. */
export type ImportRow = { row: number; member: ImportMember; notes: string[] }

/** Splits a CSV into rows of trimmed cells. Also reads tabs and semicolons, which some spreadsheets save instead. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '')
  const firstLine = source.trimStart().split(/[\r\n]/, 1)[0].replace(/"[^"]*"/g, '')
  const count = (separator: string) => firstLine.split(separator).length
  const separator = [',', '\t', ';'].reduce((best, next) => (count(next) > count(best) ? next : best))

  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endCell = () => {
    row.push(cell.trim())
    cell = ''
  }
  const endRow = () => {
    endCell()
    rows.push(row)
    row = []
  }
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (quoted) {
      if (char !== '"') cell += char
      else if (source[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = false
    } else if (char === '"' && cell.trim() === '') {
      cell = ''
      quoted = true
    } else if (char === separator) endCell()
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++
      endRow()
    } else cell += char
  }
  if (cell || row.length > 0) endRow()
  return rows
}

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')

export function guessColumns(headings: string[]): ImportColumns {
  const found = headings.map(plain)
  const columnFor = (field: ImportField) => {
    for (const heading of HEADINGS[field]) {
      const at = found.indexOf(heading)
      if (at !== -1) return at
    }
    return null
  }
  return Object.fromEntries(IMPORT_FIELDS.map((field) => [field, columnFor(field)])) as ImportColumns
}

/** "Jones, Sam" becomes "Sam Jones". "Sam Jones, Jr." stays as it is. */
function readName(name: string) {
  const parts = name.split(',').map((part) => part.trim())
  if (parts.length !== 2 || !parts[0] || !parts[1] || /^(jr|sr|i{2,3}|iv)\.?$/i.test(parts[1])) return name
  return `${parts[1]} ${parts[0]}`
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** A birthday as YYYY-MM-DD, or null if it isn't clearly one date. Reads 5/17/2004 the American way. */
export function readBirthday(typed: string, today = wardToday()): string | null {
  const monthNumber = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1
  let match: RegExpExecArray | null
  let parts: [year: string, month: number, day: number]
  if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(typed))) parts = [match[1], +match[2], +match[3]]
  else if ((match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/.exec(typed))) parts = [match[3], +match[1], +match[2]]
  else if ((match = /^(\d{1,2})[ -]([a-z]{3,9})\.?,?[ -](\d{4})$/i.exec(typed))) parts = [match[3], monthNumber(match[2]), +match[1]]
  else if ((match = /^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/i.exec(typed))) parts = [match[3], monthNumber(match[1]), +match[2]]
  else return null

  const [typedYear, month, day] = parts
  // Nobody has a birthday that hasn't happened yet, so "04" is 2004 and "99" is 1999.
  const year = typedYear.length === 4 ? +typedYear : +typedYear + (+typedYear > +today.slice(2, 4) ? 1900 : 2000)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  const iso = date.toISOString().slice(0, 10)
  return iso <= today ? iso : null
}

function readGender(typed: string): Gender | null {
  if (['m', 'male', 'man'].includes(plain(typed))) return 'man'
  return ['f', 'female', 'woman'].includes(plain(typed)) ? 'woman' : null
}

function readOrganization(typed: string): Organization | null {
  const word = plain(typed)
  if (word === 'eq' || word.startsWith('eldersquorum')) return 'elders_quorum'
  return word === 'rs' || word.startsWith('reliefsociety') ? 'relief_society' : null
}

/** The same check the API makes, so one bad address can't stop everyone else. tests/import.test.ts compares them. */
export const looksLikeEmail = (text: string) =>
  /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/.test(text)

/** Reads everyone below the headings. `nameless` lists the rows that can't be imported because no name was found. */
export function readRows(table: string[][], columns: ImportColumns) {
  const rows: ImportRow[] = []
  const nameless: number[] = []
  const heading = table.findIndex((cells) => cells.some(Boolean))
  table.forEach((cells, index) => {
    if (index <= heading || !cells.some(Boolean)) return
    const cell = (field: ImportField) => {
      const column = columns[field]
      return column === null ? '' : (cells[column] ?? '')
    }
    const notes: string[] = []
    const name = readName(cell('name')) || [cell('firstName'), cell('lastName')].filter(Boolean).join(' ')
    if (!name || name.length > 200) {
      nameless.push(index + 1)
      return
    }
    /** Leaves out anything the API would refuse, and says so. */
    const keep = (label: string, value: string, fits: boolean) => {
      if (!value || fits) return value || null
      notes.push(`${label} left out: ${value.length > 60 ? 'it’s too long' : `“${value}” can’t be read`}`)
      return null
    }
    const typedGender = cell('gender')
    const gender = readGender(typedGender)
    keep('Gender', typedGender, gender !== null)
    const typedOrganization = cell('organization')
    const organization = readOrganization(typedOrganization)
    keep('Organization', typedOrganization, organization !== null)
    const phone = keep('Phone', cell('phone'), cell('phone').length <= 40)
    if (phone && !toMobile(phone)) notes.push('Phone isn’t a US number we can text')
    const typedBirthday = cell('birthday')
    const birthday = readBirthday(typedBirthday) ?? keep('Birthday', typedBirthday, typedBirthday.length <= 40)
    if (birthday && !readBirthday(birthday)) notes.push(`Birthday kept as typed: “${birthday}”`)
    const email = cell('email')
    rows.push({
      row: index + 1,
      member: {
        name,
        phone,
        email: keep('Email', email, email.length <= 200 && looksLikeEmail(email)),
        birthday,
        calling: keep('Calling', cell('calling'), cell('calling').length <= 200),
        gender,
        organization: organization ?? organizationFor(gender),
      },
      notes,
    })
  })
  return { rows, nameless }
}

export type Contact = { name: string; phone?: string | null; email?: string | null }

/** Words of a name without case, accents or punctuation. */
const words = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\p{M}.'’]/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** Ignores middle names, because ward records have them and people leave them off. */
const shortName = (name: string) => {
  const all = words(name)
  return `${all[0]} ${all.at(-1)}`
}
const phoneOf = ({ phone }: Contact) => toMobile(phone) ?? (phone?.replace(/\D/g, '') || null)
const emailOf = ({ email }: Contact) => email?.trim().toLowerCase() || null

const samePhone = (a: Contact, b: Contact) => phoneOf(a) !== null && phoneOf(a) === phoneOf(b)
const sameEmail = (a: Contact, b: Contact) => emailOf(a) !== null && emailOf(a) === emailOf(b)
const sameContact = (a: Contact, b: Contact) => samePhone(a, b) || sameEmail(a, b)
const noContact = (a: Contact) => phoneOf(a) === null && emailOf(a) === null

/**
 * new: nobody like them is listed.
 * listed: same name, and same phone or email, as a member.
 * check: only one of those matches, so it could be the same person or not. A leader decides.
 * repeat: the same person is higher up in the file.
 */
export type ImportMatch<M> =
  | { status: 'new' | 'repeat' }
  | { status: 'listed'; member: M }
  | { status: 'check'; alike: { member: M; same: 'name' | 'phone' | 'email' }[] }

/** Compares people being imported, in order, with who's already a member. The page and the server both use this. */
export function matchMembers<M extends Contact>(people: Contact[], members: M[]): ImportMatch<M>[] {
  return people.map((person, index) => {
    const name = shortName(person.name)
    const alike = members.filter((m) => shortName(m.name) === name || sameContact(person, m))
    const listed = alike.find((m) => shortName(m.name) === name && sameContact(person, m))
    if (listed) return { status: 'listed', member: listed }
    // Two people with one name are both real if their phones and emails differ.
    const repeat = people
      .slice(0, index)
      .some(
        (other) =>
          words(other.name).join(' ') === words(person.name).join(' ') &&
          (sameContact(person, other) || noContact(person) || noContact(other)),
      )
    if (repeat) return { status: 'repeat' }
    if (alike.length === 0) return { status: 'new' }
    return {
      status: 'check',
      alike: alike.map((member) => ({
        member,
        same: samePhone(person, member) ? 'phone' : sameEmail(person, member) ? 'email' : 'name',
      })),
    }
  })
}
