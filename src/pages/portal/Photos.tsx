import { ActionButton, ArrowLink, ButtonLink, Card, ConfirmButton, EmptyState, Load, Notice, Skeleton, SkeletonBox } from '../../components/ui'
import { api, type Response } from '../../lib/api'
import { useApi } from '../../lib/useApi'
import Section from './Section'

type Photo = Response<'GET /api/portal/photos'>[number]

function PhotoGrid({ photos, reload }: { photos: Photo[]; reload: () => void }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {photos.map((photo) => (
        <li key={photo.id}>
          <Card>
            <ButtonLink variant="plain" href={photo.url} target="_blank" rel="noreferrer">
              <img
                src={photo.url}
                alt={photo.activity ? `Photo from ${photo.activity}, open full size` : 'Open photo full size'}
                loading="lazy"
                className="aspect-4/3 w-full rounded-lg bg-subtle object-contain"
              />
            </ButtonLink>
            <p className="mt-3 font-semibold">{photo.activity ?? 'No activity given'}</p>
            <p className="text-sm text-muted">{photo.submitter ? `From ${photo.submitter}` : 'No name given'}</p>
            <div className={`mt-3 flex flex-wrap items-center gap-2 ${photo.approved ? '-ml-3' : ''}`}>
              {!photo.approved && (
                <ActionButton
                  variant="primary"
                  onAction={async () => {
                    await api('POST /api/portal/photos/:id/approve', { id: photo.id })
                    reload()
                  }}
                >
                  Approve
                </ActionButton>
              )}
              <ConfirmButton
                label={photo.approved ? 'Delete' : 'Reject'}
                confirmLabel="Delete photo"
                title="Delete this photo?"
                detail="The file is deleted for good."
                onConfirm={async () => {
                  await api('DELETE /api/portal/photos/:id', { id: photo.id })
                  reload()
                }}
              />
            </div>
          </Card>
        </li>
      ))}
    </ul>
  )
}

/** Keep this the same shape as PhotoGrid. */
function PhotoGridSkeleton() {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {[1, 2, 3].map((photo) => (
        <li key={photo}>
          <Card>
            <SkeletonBox className="aspect-4/3 rounded-lg" />
            <p className="mt-3">
              <Skeleton className="w-36" />
            </p>
            <p className="text-sm text-muted">
              <Skeleton className="w-28" />
            </p>
            <p className="mt-3 flex min-h-11 items-center text-sm md:min-h-9">
              <Skeleton className="w-14" />
            </p>
          </Card>
        </li>
      ))}
    </ul>
  )
}

/** Photos waiting for a leader. Shown on the To review screen. */
export function PhotoReview() {
  const request = useApi('GET /api/portal/photos')
  return (
    <section>
      <h2 className="text-2xl">Photos</h2>
      <p className="mt-1 mb-4 text-muted">
        Approved photos are public. Check that everyone in them would be fine with that.
      </p>
      <Load request={request} skeleton={<PhotoGridSkeleton />}>
        {(all) => {
          const photos = all.filter((p) => !p.approved)
          if (photos.length === 0) return <EmptyState>No photos are waiting.</EmptyState>
          return <PhotoGrid photos={photos} reload={request.reload} />
        }}
      </Load>
    </section>
  )
}

export default function Photos() {
  const request = useApi('GET /api/portal/photos')
  return (
    <Section title="Photos" intro="These are on the site for anyone to see.">
      <Load request={request} skeleton={<PhotoGridSkeleton />}>
        {(all) => {
          const photos = all.filter((p) => p.approved)
          const waiting = all.length - photos.length
          return (
            <>
              {waiting > 0 && (
                <Notice>
                  <div className="flex flex-wrap items-center justify-between gap-x-4">
                    <p>
                      {waiting} {waiting === 1 ? 'photo is' : 'photos are'} waiting.
                    </p>
                    <ArrowLink to="/portal/review" className="-mx-3 -my-1">
                      Review
                    </ArrowLink>
                  </div>
                </Notice>
              )}
              {photos.length === 0 ? (
                <EmptyState>No photos on the site yet.</EmptyState>
              ) : (
                <PhotoGrid photos={photos} reload={request.reload} />
              )}
            </>
          )
        }}
      </Load>
    </Section>
  )
}
