import { useState } from 'react'
import {
  guessColumns,
  IMPORT_FIELD_LABELS,
  IMPORT_FIELDS,
  matchMembers,
  MAX_IMPORT,
  parseCsv,
  readRows,
  type ImportColumns,
  type ImportMember,
} from '../../../shared/memberImport.ts'
import { ORGANIZATION_LABELS } from '../../../shared/texting.ts'
import { Button, Checkbox, EmptyState, Form, List, ListItem, Load, Notice, SkeletonList, TextField } from '../../components/ui'
import { Select } from '../../components/ui/dropdowns'
import { api, type Response } from '../../lib/api'
import { formatBirthday } from '../../lib/dates'
import type { ApiResult } from '../../lib/useApi'

type Members = Response<'GET /api/portal/members'>

const people = (count: number) => (count === 1 ? '1 person' : `${count} people`)

async function readFile(file: File) {
  if (file.size > 2 * 1024 * 1024) throw new Error('That file is too big to be a ward list.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    throw new Error('That’s a spreadsheet, not a CSV. Open it, save or download it as CSV, and choose that file.')
  }
  let text: string
  if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder('utf-16le').decode(bytes)
  else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      // Older versions of Excel save accents this way.
      text = new TextDecoder('windows-1252').decode(bytes)
    }
  }
  const table = parseCsv(text)
  if (table.filter((cells) => cells.some(Boolean)).length < 2) {
    throw new Error('That file needs a row of headings with people below it.')
  }
  return table
}

/** Sorts everyone in the file by what will happen to them. */
function plan(table: string[][], columns: ImportColumns, members: Members) {
  const { rows, nameless } = readRows(table, columns)
  const matches = matchMembers(
    rows.map((row) => row.member),
    members,
  )
  const all = rows.map((row, index) => ({ ...row, match: matches[index] }))
  return {
    nameless,
    fresh: all.filter(({ match }) => match.status === 'new'),
    unsure: all.flatMap(({ match, ...row }) => (match.status === 'check' ? [{ ...row, match }] : [])),
    listed: all.filter(({ match }) => match.status === 'listed'),
    repeats: all.filter(({ match }) => match.status === 'repeat'),
  }
}

function Details({ member, notes }: { member: ImportMember; notes: string[] }) {
  return (
    <>
      <span className="block">
        {[
          member.calling,
          member.organization && ORGANIZATION_LABELS[member.organization],
          member.phone,
          member.email,
          member.birthday && formatBirthday(member.birthday),
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      {notes.map((note) => (
        <span key={note} className="block text-danger">
          {note}
        </span>
      ))}
    </>
  )
}

function Preview({
  plan: { nameless, fresh, unsure, listed, repeats },
  chosen,
  onChoose,
}: {
  plan: ReturnType<typeof plan>
  chosen: number[]
  onChoose: (row: number, add: boolean) => void
}) {
  const skipped = [
    { title: 'Already members', rows: listed },
    { title: 'In the file twice', rows: repeats },
  ].filter(({ rows }) => rows.length > 0)
  return (
    <div className="grid gap-6">
      {nameless.length > 0 && (
        <Notice tone="error">
          {people(nameless.length)} can’t be imported, because we couldn’t read a name. Check row{nameless.length > 1 && 's'}{' '}
          {nameless.slice(0, 20).join(', ')}
          {nameless.length > 20 && ` and ${nameless.length - 20} more`}.
        </Notice>
      )}
      {unsure.length > 0 && (
        <section>
          <h3 className="text-lg">Possible matches ({unsure.length})</h3>
          <p className="mb-2 text-sm text-muted">Skipped unless you check the box to say they’re someone new.</p>
          <List>
            {unsure.map(({ row, member, notes, match }) => (
              <ListItem
                key={row}
                title={
                  <Checkbox
                    label={`Add ${member.name}`}
                    checked={chosen.includes(row)}
                    onChange={(e) => onChoose(row, e.target.checked)}
                  />
                }
                detail={
                  <>
                    {match.alike.map(({ member: other, same }) => (
                      <span key={other.id} className="block">
                        Same {same} as {other.name}, who’s already a member
                      </span>
                    ))}
                    <Details member={member} notes={notes} />
                  </>
                }
              />
            ))}
          </List>
        </section>
      )}
      <section>
        <h3 className="mb-2 text-lg">New members ({fresh.length})</h3>
        {fresh.length === 0 ? (
          <EmptyState>Nobody new in this file.</EmptyState>
        ) : (
          <List>
            {fresh.map(({ row, member, notes }) => (
              <ListItem
                key={row}
                title={member.name}
                detail={<Details member={member} notes={notes} />}
              />
            ))}
          </List>
        )}
      </section>
      {skipped.map(({ title, rows }) => (
        <section key={title}>
          <h3 className="text-lg">
            {title} ({rows.length})
          </h3>
          <p className="text-sm text-muted">Skipped: {rows.map(({ member }) => member.name).join(', ')}</p>
        </section>
      ))}
    </div>
  )
}

/** Adds many members from a CSV. The file is read here in the browser, and only the columns we use are sent. */
export function ImportMembers({
  request,
  mayCall,
  onDone,
}: {
  request: ApiResult<Members>
  /** Whether this leader may change callings. If not, that column is ignored. */
  mayCall: boolean
  onDone: (message: string) => void
}) {
  const [table, setTable] = useState<string[][]>()
  const [columns, setColumns] = useState<ImportColumns>()
  const [choosing, setChoosing] = useState(false)
  const [problem, setProblem] = useState('')
  /** Rows a leader said are new people, though they look like a member. */
  const [chosen, setChosen] = useState<number[]>([])

  const headings = table?.find((cells) => cells.some(Boolean)) ?? []
  const hasName = columns && (columns.name !== null || columns.firstName !== null || columns.lastName !== null)
  const ready = table && hasName && request.data && plan(table, columns, request.data)
  const adding = ready ? [...ready.fresh, ...ready.unsure.filter(({ row }) => chosen.includes(row))] : []
  const used = columns ? Object.values(columns) : []
  const ignored = headings.filter((heading, index) => heading && !used.includes(index))

  async function choose(file: File | undefined) {
    setTable(undefined)
    setColumns(undefined)
    setChosen([])
    setProblem('')
    if (!file) return
    try {
      const read = await readFile(file)
      const found = guessColumns(read.find((cells) => cells.some(Boolean)) ?? [])
      const guess = mayCall ? found : { ...found, calling: null }
      setTable(read)
      setColumns(guess)
      setChoosing(guess.name === null && guess.firstName === null && guess.lastName === null)
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'We couldn’t read that file.')
    }
  }

  return (
    <Form
      submitLabel={adding.length > 0 ? `Import ${people(adding.length)}` : 'Import'}
      busyLabel="Importing…"
      onSave={async () => {
        if (!table) throw new Error('Choose a CSV file first.')
        if (!hasName) throw new Error('Choose which column has their names.')
        if (!ready) throw new Error('We’re still checking who’s already a member. Try again in a moment.')
        if (adding.length === 0) throw new Error('There’s nobody new to import.')
        if (adding.length > MAX_IMPORT) throw new Error(`Import up to ${MAX_IMPORT} people at a time.`)
        const { added, skipped } = await api('POST /api/portal/members/import', {
          body: {
            members: adding.map(({ member, match }) => ({
              ...member,
              notTheSameAs: match.status === 'check' ? match.alike.map(({ member: { id } }) => id) : undefined,
            })),
          },
        })
        const late = skipped > 0 ? ` Skipped ${people(skipped)} added since you opened the file.` : ''
        onDone(`Imported ${people(added)}.${late}`)
      }}
    >
      <TextField
        label="CSV file"
        type="file"
        accept=".csv,.tsv,text/csv"
        required
        hint="The first row should be headings, like Name, Phone and Email. You’ll see everyone before anything is saved."
        onChange={(e) => void choose(e.target.files?.[0])}
      />
      <p className="text-sm text-muted">
        Texting consent is never imported. Everyone new starts as not having agreed to texts.
        {mayCall && ' Callings are added to Leaders and callings, where only leaders see them.'}
      </p>
      {problem && <Notice tone="error">{problem}</Notice>}
      {table && columns && (
        <>
          <section>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg">Columns</h3>
              <Button variant="ghost" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
                {choosing ? 'Done' : 'Change'}
              </Button>
            </div>
            {choosing ? (
              <div className="grid gap-4">
                {IMPORT_FIELDS.filter((field) => mayCall || field !== 'calling').map((field) => (
                  <Select
                    key={field}
                    label={IMPORT_FIELD_LABELS[field]}
                    value={String(columns[field] ?? '')}
                    onChange={(value) => {
                      setColumns({ ...columns, [field]: value === '' ? null : Number(value) })
                      setChosen([])
                    }}
                    options={[
                      { value: '', label: 'Not in this file' },
                      ...headings.map((heading, index) => ({ value: index, label: heading || `Column ${index + 1}` })),
                    ]}
                  />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted">
                Using{' '}
                {IMPORT_FIELDS.flatMap((field) => {
                  const column = columns[field]
                  return column === null ? [] : [headings[column] || `Column ${column + 1}`]
                }).join(', ')}
                .{ignored.length > 0 && ` Ignoring ${ignored.join(', ')}.`}
              </p>
            )}
          </section>
          {!hasName && <Notice>Choose which column has their names to see who’s in the file.</Notice>}
          {hasName && (
            <Load request={request} skeleton={<SkeletonList rows={5} />}>
              {(members) => (
                <Preview
                  plan={plan(table, columns, members)}
                  chosen={chosen}
                  onChoose={(row, add) => setChosen(add ? [...chosen, row] : chosen.filter((other) => other !== row))}
                />
              )}
            </Load>
          )}
        </>
      )}
    </Form>
  )
}
