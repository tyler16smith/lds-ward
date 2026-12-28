import { EmptyState, List, ListItem, Load, Page, Skeleton, SkeletonList } from '../components/ui'
import { formatBirthday } from '../lib/dates'
import { useApi } from '../lib/useApi'

export default function BirthdaysPage() {
  const request = useApi('GET /api/birthdays')
  return (
    <Page title="Member birthdays">
      <Load request={request} skeleton={<SkeletonList rows={8} detail={false} actions={<Skeleton className="w-16" />} />}>
        {(members) => {
          // Sort by month and day, whatever the year. Dates typed another way go last.
          const key = (b: string) => (/^\d{4}-\d{2}-\d{2}$/.test(b) ? b.slice(5) : `99${b}`)
          const sorted = members
            .flatMap((m) => (m.birthday ? [{ ...m, birthday: m.birthday }] : []))
            .sort((a, b) => key(a.birthday).localeCompare(key(b.birthday)))
          if (sorted.length === 0) return <EmptyState>No birthdays yet. Add them to members in the portal.</EmptyState>
          return (
            <List>
              {sorted.map((m) => (
                <ListItem key={m.id} title={m.name} actions={<span>{formatBirthday(m.birthday)}</span>} />
              ))}
            </List>
          )
        }}
      </Load>
    </Page>
  )
}
