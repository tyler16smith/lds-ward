import { Card, EmptyState, Load, Page, Skeleton } from '../components/ui'
import { useApi } from '../lib/useApi'

function GroupsSkeleton() {
  return (
    <div className="grid gap-4">
      {[1, 2, 3].map((group) => (
        <Card key={group}>
          <p className="font-display text-2xl">
            <Skeleton className="w-40" />
          </p>
          <p className="text-sm text-muted">
            <Skeleton className="w-24" />
          </p>
          <p className="mt-2">
            <Skeleton className="w-48" />
          </p>
          <ul className="mt-3 grid gap-1 sm:grid-cols-2">
            {[1, 2, 3, 4, 5, 6].map((member) => (
              <li key={member}>
                <Skeleton className="w-36" />
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  )
}

export default function HeGroupsPage() {
  const request = useApi('GET /api/hegroups')
  return (
    <Page title="Home evening groups">
      <Load request={request} skeleton={<GroupsSkeleton />}>
        {(groups) => (
          <div className="grid gap-4">
            {groups.length === 0 && <EmptyState>Home evening groups haven’t been set up yet.</EmptyState>}
            {groups.map((group) => (
              <Card key={group.id}>
                <h2 className="text-2xl">{group.name}</h2>
                <p className="text-sm text-muted">{group.semester}</p>
                {group.leaders && <p className="mt-2">Led by {group.leaders}</p>}
                <ul className="mt-3 grid gap-1 sm:grid-cols-2">
                  {group.members.map((member) => (
                    <li key={member.id}>
                      {member.name}
                      {member.isLeader && <span className="text-sm text-pine"> · Leader</span>}
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )}
      </Load>
    </Page>
  )
}
