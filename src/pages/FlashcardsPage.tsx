import { useState } from 'react'
import { Button, EmptyState, Load, MediaButton, Page, Skeleton, SkeletonBox } from '../components/ui'
import type { Response } from '../lib/api'
import { useApi } from '../lib/useApi'

type Card = Response<'GET /api/flashcards'>[number]

function shuffle<T>(items: T[]) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

function Cards({ people }: { people: Card[] }) {
  const [cards] = useState(() => shuffle(people).slice(0, 10))
  const [index, setIndex] = useState(0)
  const [shown, setShown] = useState(false)
  const card = cards[index]
  const go = (to: number) => {
    setIndex(to)
    setShown(false)
  }
  return (
    <div>
      {/* No name here or in the full-size photo, because that's the answer. */}
      <MediaButton key={card.id} items={[{ src: card.photoUrl, alt: 'Ward member' }]} fit="contain" className="h-96 w-full rounded-card" />
      <div className="mt-4 flex min-h-11 items-center justify-center" aria-live="polite">
        {shown ? (
          <p className="text-xl font-semibold">{card.name}</p>
        ) : (
          <Button onClick={() => setShown(true)}>Show name</Button>
        )}
      </div>
      <div className="mt-6 flex items-center justify-between">
        <Button variant="secondary" disabled={index === 0} onClick={() => go(index - 1)}>
          Back
        </Button>
        <span>
          {index + 1} of {cards.length}
        </span>
        <Button variant="secondary" disabled={index === cards.length - 1} onClick={() => go(index + 1)}>
          Next
        </Button>
      </div>
    </div>
  )
}

/** Keep this the same shape as Cards. */
function CardsSkeleton() {
  return (
    <div>
      <SkeletonBox className="h-96 rounded-card" />
      <div className="mt-4 flex min-h-11 items-center justify-center">
        <Button disabled>Show name</Button>
      </div>
      <div className="mt-6 flex items-center justify-between">
        <Button variant="secondary" disabled>
          Back
        </Button>
        <Skeleton className="w-14" />
        <Button variant="secondary" disabled>
          Next
        </Button>
      </div>
    </div>
  )
}

export default function FlashcardsPage() {
  const request = useApi('GET /api/flashcards')
  return (
    <Page title="Name That Face">
      <Load request={request} skeleton={<CardsSkeleton />}>
        {(people) =>
          people.length === 0 ? (
            <EmptyState>No member photos yet. They appear here once you add someone from a survey with a photo.</EmptyState>
          ) : (
            <Cards people={people} />
          )
        }
      </Load>
    </Page>
  )
}
