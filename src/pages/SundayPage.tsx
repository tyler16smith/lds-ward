import TakePart, { type TakePartForm } from '../components/TakePart'
import { ArrowLink, Card, EmptyState, Load, LoadError, Page, Skeleton } from '../components/ui'
import { formatDate, mapsUrl } from '../lib/dates'
import { sacramentFields } from '../lib/sacrament'
import { useSiteRequest } from '../lib/site'
import { useApi } from '../lib/useApi'

/** Only the first few parts, because some weeks there's no program yet and this shrinks to one line. */
function ProgramSkeleton() {
  return (
    <Card>
      <p className="font-display text-xl">
        <Skeleton className="w-60" />
      </p>
      <dl className="mt-2 divide-y divide-edge">
        {sacramentFields.slice(0, 4).map(({ name, label }) => (
          <div key={name} className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr]">
            <dt className="font-semibold text-pine">{label}</dt>
            <dd>
              <Skeleton className="w-44" />
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

/** `open` starts with that form open, for links straight to it. */
export default function SundayPage({ open }: { open?: TakePartForm }) {
  const siteRequest = useSiteRequest()
  const site = siteRequest.data
  const program = useApi('GET /api/sacrament')
  return (
    <Page title="Sunday" intro="Come as you are. All are welcome.">
      {siteRequest.error ? (
        <LoadError request={siteRequest} />
      ) : (
        <Card aria-busy={!site}>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="font-display text-xl">Sacrament meeting</dt>
              <dd className="font-semibold text-pine">{site?.sacramentTime ?? <Skeleton className="w-20" />}</dd>
            </div>
            <div>
              <dt className="font-display text-xl">Second hour</dt>
              <dd className="font-semibold text-pine">{site?.secondHourTime ?? <Skeleton className="w-20" />}</dd>
              <dd className="text-sm text-muted">Sunday School, Elders Quorum and Relief Society</dd>
            </div>
          </dl>
          <div className="mt-4 flex min-h-15 flex-wrap items-center justify-between gap-x-4 border-t border-edge pt-4 md:min-h-13">
            {site ? (
              <>
                <p>{site.address}</p>
                <ArrowLink className="-mx-3" href={mapsUrl(site.mapsQuery)}>
                  Get directions
                </ArrowLink>
              </>
            ) : (
              <Skeleton className="w-96" />
            )}
          </div>
        </Card>
      )}

      <h2 className="mt-10 mb-4 text-2xl">Sacrament program</h2>
      <Load request={program} skeleton={<ProgramSkeleton />}>
        {(data) =>
          data ? (
            <Card>
              <h3 className="text-xl">{formatDate(data.date, { weekday: 'long', month: 'long', year: 'numeric' })}</h3>
              <dl className="mt-2 divide-y divide-edge">
                {sacramentFields
                  .filter(({ name }) => data[name])
                  .map(({ name, label }) => (
                    <div key={name} className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr]">
                      <dt className="font-semibold text-pine">{label}</dt>
                      <dd className="whitespace-pre-line">{data[name]}</dd>
                    </div>
                  ))}
              </dl>
            </Card>
          ) : (
            <EmptyState>The program hasn’t been published yet.</EmptyState>
          )
        }
      </Load>

      <h2 className="mt-10 mb-4 text-2xl">Take part</h2>
      <TakePart open={open} />
    </Page>
  )
}
