import { ConfirmButton, EmptyState, List, ListItem, Load, Skeleton, SkeletonList } from '../../components/ui'
import { api } from '../../lib/api'
import { formatInstant } from '../../lib/dates'
import { useApi } from '../../lib/useApi'
import Section from './Section'

export default function Prayers() {
  const request = useApi('GET /api/portal/prayers')
  const { reload } = request
  return (
    <Section title="Prayer list" intro="Remove names once the ward has prayed for them.">
      <Load request={request} skeleton={<SkeletonList actions={<Skeleton className="w-14" />} />}>
        {(prayers) =>
          prayers.length === 0 ? (
            <EmptyState>No names on the list.</EmptyState>
          ) : (
            <List>
              {prayers.map((prayer) => (
                <ListItem
                  key={prayer.id}
                  title={prayer.name}
                  detail={`Added ${formatInstant(prayer.createdAt)}`}
                  actions={
                    <ConfirmButton
                      label="Remove"
                      title={`Remove ${prayer.name} from the list?`}
                      onConfirm={async () => {
                        await api('DELETE /api/portal/prayers/:id', { id: prayer.id })
                        reload()
                      }}
                    />
                  }
                />
              ))}
            </List>
          )
        }
      </Load>
    </Section>
  )
}
