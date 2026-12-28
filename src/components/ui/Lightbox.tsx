import { ChevronLeft, ChevronRight, ImageOff, Play, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useSwipe } from '../../lib/useSwipe'
import { Button } from './Button'
import { Spinner } from './Skeleton'

export type Media = {
  src: string
  /** What it shows, for people who can't see it. */
  alt: string
  /** A picture unless it says otherwise. */
  kind?: 'image' | 'video'
  /** A line underneath when it's open. */
  caption?: ReactNode
}

// The page shows through, so anything white brings its own dark background to stay readable.
const label = 'rounded-control bg-ink/80 px-3 py-1.5 text-sm text-white'
const control =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-ink/80 text-white transition-colors hover:bg-ink focus-visible:outline-white'

/** One picture or video, as large as fits. Give it its address as a key, so each one starts out loading. */
function Slide({ item, onSwipe }: { item: Media; onSwipe: (by: 1 | -1) => void }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  // While someone is zoomed in, a finger moves around the picture instead.
  const swipe = useSwipe((by) => {
    if ((window.visualViewport?.scale ?? 1) <= 1.01) onSwipe(by)
  })
  const look = `max-h-full max-w-full rounded-lg object-contain shadow-xl ${state === 'ready' ? 'motion-safe:animate-fade-in' : 'invisible'}`
  if (state === 'failed') {
    return (
      <p role="alert" className="flex flex-col items-center gap-3 rounded-card bg-ink/80 p-6 text-center text-white">
        <ImageOff aria-hidden className="size-8" />
        {item.kind === 'video' ? 'This video can’t be shown here.' : 'This picture can’t be shown here.'}
      </p>
    )
  }
  return (
    <>
      {state === 'loading' && <Spinner className="absolute size-14 rounded-full bg-ink/80 text-white" />}
      {item.kind === 'video' ? (
        // People send these, so there are no captions to offer.
        // oxlint-disable-next-line jsx-a11y/media-has-caption
        <video
          src={item.src}
          aria-label={item.alt}
          controls
          autoPlay
          playsInline
          className={look}
          onLoadedMetadata={() => setState('ready')}
          onError={() => setState('failed')}
        />
      ) : (
        <img
          src={item.src}
          alt={item.alt}
          draggable={false}
          className={look}
          onLoad={() => setState('ready')}
          onError={() => setState('failed')}
          {...swipe}
        />
      )}
    </>
  )
}

/**
 * Shows pictures and videos over the whole screen. Escape, the close button and clicking beside the picture close it.
 * With several, the arrow keys, the buttons and swiping go between them. MediaButton opens one, so use that on pages.
 */
export function Lightbox({ items, start = 0, onClose }: { items: Media[]; start?: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [chosen, setChosen] = useState(start)
  // The page can load a shorter list while this is open.
  const index = Math.min(chosen, items.length - 1)
  const item = items.at(index)
  const go = (by: 1 | -1) => setChosen(Math.max(0, Math.min(items.length - 1, index + by)))

  // Closing it before it's removed is what puts people back on what they clicked, so this can't be useEffect.
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  if (!item) return null
  // At the end of the page, so nothing around the button changes how it looks.
  return createPortal(
    // Clicking beside the picture is a shortcut. Escape and the close button do the same.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialog}
      data-lightbox
      aria-label={item.alt}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onKeyDown={(e) => {
        // Portals pass keys on to whatever opened them.
        e.stopPropagation()
        // A video uses the arrows to skip ahead and back.
        if (e.target instanceof HTMLVideoElement) return
        if (e.key === 'ArrowLeft') go(-1)
        if (e.key === 'ArrowRight') go(1)
      }}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target instanceof Element && !e.target.closest('img, video, button, [data-caption]')) onClose()
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-ink/75 text-white backdrop:bg-transparent motion-safe:animate-fade-in"
    >
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 items-center justify-between gap-3 p-3 md:p-4">
          <p aria-live="polite" className="tabular-nums">
            {items.length > 1 && <span className={label}>{`${index + 1} of ${items.length}`}</span>}
          </p>
          <Button variant="plain" aria-label="Close" className={control} onClick={onClose}>
            <X aria-hidden className="size-5" />
          </Button>
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center px-3 md:px-20">
          <Slide key={item.src} item={item} onSwipe={go} />
          {items.length > 1 && (
            <>
              {/* Never disabled, because that would drop the keyboard's place at either end. */}
              <Button
                variant="plain"
                aria-label="Previous"
                aria-disabled={index === 0}
                className={`${control} absolute left-4 aria-disabled:opacity-30 max-md:hidden`}
                onClick={() => go(-1)}
              >
                <ChevronLeft aria-hidden className="size-6" />
              </Button>
              <Button
                variant="plain"
                aria-label="Next"
                aria-disabled={index === items.length - 1}
                className={`${control} absolute right-4 aria-disabled:opacity-30 max-md:hidden`}
                onClick={() => go(1)}
              >
                <ChevronRight aria-hidden className="size-6" />
              </Button>
            </>
          )}
        </div>
        <div className="flex min-h-16 shrink-0 items-center justify-between gap-3 p-3 md:justify-center md:p-4">
          {/* Phones have no room beside the picture, so the arrows go below it. */}
          {items.length > 1 && (
            <Button
              variant="plain"
              aria-label="Previous"
              aria-disabled={index === 0}
              className={`${control} aria-disabled:opacity-30 md:hidden`}
              onClick={() => go(-1)}
            >
              <ChevronLeft aria-hidden className="size-6" />
            </Button>
          )}
          <div className="flex min-w-0 flex-1 justify-center">
            {item.caption && (
              <div data-caption className={`${label} max-h-24 overflow-y-auto text-center wrap-anywhere`}>
                {item.caption}
              </div>
            )}
          </div>
          {items.length > 1 && (
            <Button
              variant="plain"
              aria-label="Next"
              aria-disabled={index === items.length - 1}
              className={`${control} aria-disabled:opacity-30 md:hidden`}
              onClick={() => go(1)}
            >
              <ChevronRight aria-hidden className="size-6" />
            </Button>
          )}
        </div>
      </div>
    </dialog>,
    document.body,
  )
}

/**
 * A picture or video on a page. Click it to see it full size. Every photo uses this, except icons and logos.
 * Pass the ones beside it as `items`, so people can go from one to the next.
 */
export function MediaButton({
  items,
  index = 0,
  className = '',
  fit = 'cover',
  onError,
}: {
  items: Media[]
  /** Which of the items this one is. */
  index?: number
  /** Its size and corners. The picture fills it. */
  className?: string
  /** Fill the space and trim the edges, or show all of it. */
  fit?: 'cover' | 'contain' | 'cover-top'
  /** To do something else when it can't load. It shows a small icon by itself. */
  onError?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const fail = () => {
    setFailed(true)
    onError?.()
  }
  const item = items[index]
  const look = `absolute inset-0 size-full ${{ cover: 'object-cover', contain: 'object-contain', 'cover-top': 'object-cover object-top' }[fit]}`
  return (
    <>
      <Button
        variant="plain"
        aria-label={`${item.alt}. ${item.kind === 'video' ? 'Play video' : 'Open full size'}`}
        aria-haspopup="dialog"
        className={`relative block cursor-zoom-in overflow-hidden bg-subtle ${className}`}
        onClick={() => setOpen(true)}
      >
        {failed ? (
          <span className="absolute inset-0 grid place-items-center text-muted">
            <ImageOff aria-hidden className="size-1/4 max-w-8 min-w-4" />
          </span>
        ) : item.kind === 'video' ? (
          <>
            {/* Asking for a moment just after the start makes iPhones draw a frame. */}
            <video src={`${item.src}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} className={look} onError={fail} />
            <span className="absolute inset-0 grid place-items-center">
              <span className="grid size-11 place-items-center rounded-full bg-black/60 text-white">
                <Play aria-hidden className="size-5 translate-x-px fill-current" />
              </span>
            </span>
          </>
        ) : (
          <img src={item.src} alt="" loading="lazy" className={look} onError={fail} />
        )}
      </Button>
      {open && <Lightbox items={items} start={index} onClose={() => setOpen(false)} />}
    </>
  )
}
