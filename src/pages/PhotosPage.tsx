import { useState } from 'react'
import { EmptyState, Form, Load, MediaButton, Notice, Page, PanelButton, Skeleton, SkeletonBox, TextField } from '../components/ui'
import { api } from '../lib/api'
import { shrinkPhoto } from '../lib/photos'
import { useApi } from '../lib/useApi'

function PhotosSkeleton() {
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {[1, 2, 3, 4].map((photo) => (
        <li key={photo}>
          <SkeletonBox className="aspect-4/3 rounded-xl" />
          <p className="mt-1 text-sm text-muted">
            <Skeleton className="w-28" />
          </p>
        </li>
      ))}
    </ul>
  )
}

function SharePhoto({ onDone }: { onDone: (message: string) => void }) {
  return (
    <Form
      submitLabel="Send photo"
      busyLabel="Sending…"
      onSave={async (form) => {
        await shrinkPhoto(form)
        const { pending } = await api('POST /api/photos', { body: form })
        onDone(pending ? 'Thanks! A leader will review your photo.' : 'Photo added.')
      }}
    >
      <p className="text-muted">A leader reviews each photo before it appears here for anyone to see.</p>
      <TextField label="Photo" name="photo" type="file" accept="image/*" required />
      <TextField label="Which activity is it from?" name="activity" />
      <TextField label="Your name" name="submitter" autoComplete="name" hint="Shown to leaders, not on this page." />
    </Form>
  )
}

export default function PhotosPage() {
  const request = useApi('GET /api/photos')
  const [message, setMessage] = useState('')
  return (
    <Page
      title="Photos"
      intro="Pictures from ward activities."
      back={{ to: '/activities', label: 'Activities' }}
      action={
        <PanelButton label="Share a photo">
          <SharePhoto
            onDone={(thanks) => {
              setMessage(thanks)
              request.reload()
            }}
          />
        </PanelButton>
      }
    >
      {message && (
        <Notice tone="success" className="mb-6">
          {message}
        </Notice>
      )}
      <Load request={request} skeleton={<PhotosSkeleton />}>
        {(photos) =>
          photos.length === 0 ? (
            <EmptyState>No photos yet. Share the first one.</EmptyState>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2">
              {photos.map((photo, i) => (
                <li key={photo.id}>
                  <MediaButton
                    items={photos.map(({ url, activity }) => ({
                      src: url,
                      alt: activity ? `Photo from ${activity}` : 'Ward activity',
                      caption: activity,
                    }))}
                    index={i}
                    className="aspect-4/3 w-full rounded-xl"
                  />
                  {photo.activity && <p className="mt-1 text-sm text-muted">{photo.activity}</p>}
                </li>
              ))}
            </ul>
          )
        }
      </Load>
    </Page>
  )
}
