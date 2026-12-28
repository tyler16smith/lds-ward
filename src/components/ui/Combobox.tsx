import { Autocomplete } from '@base-ui/react/autocomplete'
import { Combobox as Base } from '@base-ui/react/combobox'
import { PreviewCard } from '@base-ui/react/preview-card'
import { Check, ChevronDown, Search, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useAction } from '../../lib/useAction'
import type { ApiResult } from '../../lib/useApi'
import { Button } from './Button'
import { Field, type FieldProps } from './FieldFrame'
import { Load } from './Load'
import { useDropdownContainer } from './panel'
import { Skeleton, SkeletonBox } from './Skeleton'
import { dropdownClass, oneLineClass } from './styles'

type Option = { value: string; label: string; detail?: string; icon?: LucideIcon }
/** Leave out the title for a list that doesn't need headings. */
type OptionGroup = { title?: string; items: Option[] }

/** A button at the bottom of the list, for when the right choice isn't in it. */
type MenuAction = { label: string; icon: LucideIcon; onSelect: () => void }

/** The search box and matches. Goes inside a Base.Root, which holds the choices. */
function SearchPopup({
  label,
  error,
  above,
  instead,
  action,
}: {
  label: string
  error?: string
  above?: ReactNode
  /** Takes the place of the matches. */
  instead?: ReactNode
  action?: MenuAction
}) {
  return (
    <Base.Popup aria-label={label} className={`${dropdownClass.popup} flex flex-col overflow-hidden p-0`}>
      {above}
      <div className="flex items-center gap-3 border-b border-edge px-4">
        <Search aria-hidden className="size-4 shrink-0 text-muted" />
        <Base.Input
          aria-label={`Search ${label.toLowerCase()}`}
          placeholder="Search"
          className="min-h-11 w-full bg-transparent text-base outline-none placeholder:text-muted"
        />
      </div>
      {error && (
        <p role="alert" className="px-4 pt-3 text-sm text-danger">
          {error}
        </p>
      )}
      {instead ?? (
        <>
          <Base.Empty>
            <p className="px-4 py-3 text-muted">No matches.</p>
          </Base.Empty>
          <Base.List className="min-h-0 overflow-y-auto overscroll-contain p-1.5 empty:p-0">
            {(group: OptionGroup) => (
              <Base.Group key={group.title ?? 'main'} items={group.items}>
                {group.title && (
                  <Base.GroupLabel className={dropdownClass.groupTitle}>{group.title}</Base.GroupLabel>
                )}
                <Base.Collection>
                  {(item: Option) => (
                    <Base.Item key={item.value} value={item} className={dropdownClass.item}>
                      {item.icon && <item.icon aria-hidden strokeWidth={1.75} className="size-5 shrink-0" />}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{item.label}</span>
                        {item.detail && <span className="block truncate text-sm text-muted">{item.detail}</span>}
                      </span>
                      <Base.ItemIndicator>
                        <Check aria-hidden className="size-4" />
                      </Base.ItemIndicator>
                    </Base.Item>
                  )}
                </Base.Collection>
              </Base.Group>
            )}
          </Base.List>
        </>
      )}
      {action && (
        <div className="shrink-0 border-t border-edge p-1.5">
          <Button
            variant="plain"
            className={`${dropdownClass.item} w-full text-left hover:bg-subtle focus-visible:bg-subtle`}
            onClick={action.onSelect}
          >
            <action.icon aria-hidden strokeWidth={1.75} className="size-5 shrink-0" />
            {action.label}
          </Button>
        </div>
      )}
    </Base.Popup>
  )
}

/** A drop-down you can type in to filter. For a short list, use Select. */
export function Combobox({
  label,
  hint,
  className,
  name,
  groups,
  value,
  onChange,
  placeholder = 'Choose one',
  required,
}: FieldProps & {
  name?: string
  groups: OptionGroup[]
  /** Pass value and onChange to control it. Leave both out inside a Form. */
  value?: string
  onChange?: (value: string) => void
  placeholder?: string
  required?: boolean
}) {
  const container = useDropdownContainer()
  const selected = groups.flatMap((group) => group.items).find((item) => item.value === value)
  return (
    <Field label={label} hint={hint} className={className} required={required}>
      {({ id, describedBy }) => (
        <Base.Root
          name={name}
          items={groups}
          required={required}
          autoHighlight
          isItemEqualToValue={(a: Option, b: Option) => a.value === b.value}
          {...(value === undefined ? {} : { value: selected ?? null })}
          onValueChange={(option: Option | null) => onChange?.(option?.value ?? '')}
        >
          <Base.Trigger
            id={id}
            aria-describedby={describedBy}
            className={`${oneLineClass} flex items-center justify-between gap-3 text-left`}
          >
            <span className="truncate">
              <Base.Value placeholder={placeholder} />
            </span>
            <ChevronDown aria-hidden className="size-4 shrink-0" />
          </Base.Trigger>
          <Base.Portal container={container}>
            <Base.Positioner sideOffset={6} className="z-50 w-(--anchor-width) min-w-64">
              <SearchPopup label={label} />
            </Base.Positioner>
          </Base.Portal>
        </Base.Root>
      )}
    </Field>
  )
}

/**
 * A button that opens a searchable list and acts on the choice right away. It stays open while saving,
 * and shows what went wrong if that fails. For a choice in a form, use Combobox.
 */
export function SearchMenu({
  label,
  trigger,
  className = '',
  request,
  groups,
  empty,
  card,
  action,
  onChoose,
}: {
  /** Names the button and the list. Start with any text the button shows. */
  label: string
  trigger: ReactNode
  className?: string
  /** Where the choices come from, if they have to load. */
  request?: ApiResult<unknown>
  groups: OptionGroup[]
  /** Shown when there is nothing to choose from. */
  empty: string
  /** Details that fade in when someone points at the button. Touch screens show them above the search box. */
  card?: ReactNode
  /** Always shown under the choices, like "Add member". Choosing it closes the list. */
  action?: MenuAction
  onChoose: (value: string) => Promise<unknown>
}) {
  const container = useDropdownContainer()
  const [open, setOpen] = useState(false)
  const [peeking, setPeeking] = useState(false)
  const { busy, error, run } = useAction()
  let instead: ReactNode
  if (request && (request.error || request.data === undefined)) {
    instead = (
      <div className="p-1.5">
        <Load request={request} skeleton={<OptionsSkeleton />}>
          {() => null}
        </Load>
      </div>
    )
  } else if (groups.every((group) => group.items.length === 0)) {
    instead = <p className="px-4 py-3 text-muted">{empty}</p>
  }
  return (
    <Base.Root
      items={groups}
      value={null}
      open={open}
      autoHighlight
      onOpenChange={(next, { reason }) => {
        // Choosing closes it only once the choice is saved.
        if (reason !== 'item-press') setOpen(next)
      }}
      onValueChange={(option: Option | null) => {
        if (option) void run(() => onChoose(option.value)).then((saved) => saved && setOpen(false))
      }}
    >
      <PreviewCard.Root open={peeking && !open && Boolean(card)} onOpenChange={setPeeking}>
        <PreviewCard.Trigger
          delay={200}
          closeDelay={150}
          render={<Base.Trigger aria-label={label} aria-busy={busy} className={className} />}
        >
          {trigger}
        </PreviewCard.Trigger>
        <PreviewCard.Portal container={container}>
          <PreviewCard.Positioner align="start" sideOffset={6} className="z-50 w-80 max-w-(--available-width)">
            <PreviewCard.Popup className={`${dropdownClass.popup} p-4 motion-safe:animate-fade-in`}>{card}</PreviewCard.Popup>
          </PreviewCard.Positioner>
        </PreviewCard.Portal>
      </PreviewCard.Root>
      <Base.Portal container={container}>
        <Base.Positioner align="start" sideOffset={6} className="z-50 w-80 max-w-(--available-width)">
          <SearchPopup
            label={label}
            error={error}
            above={card && <div className="hidden border-b border-edge p-4 pointer-coarse:block">{card}</div>}
            instead={instead}
            action={
              action && {
                ...action,
                onSelect: () => {
                  setOpen(false)
                  action.onSelect()
                },
              }
            }
          />
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  )
}

function OptionsSkeleton() {
  return ['w-32', 'w-40', 'w-28', 'w-36'].map((width) => (
    <div key={width} className={dropdownClass.item}>
      <SkeletonBox className="size-5 shrink-0 rounded-full" />
      <span>
        <span className="block">
          <Skeleton className={width} />
        </span>
        <span className="block text-sm">
          <Skeleton className="w-24" />
        </span>
      </span>
    </div>
  ))
}

/** A text field that suggests matches as you type, and still accepts anything. */
export function SuggestField({
  label,
  hint,
  className,
  name,
  suggestions,
  defaultValue,
  required,
}: FieldProps & { name: string; suggestions: string[]; defaultValue?: string; required?: boolean }) {
  const container = useDropdownContainer()
  return (
    <Field label={label} hint={hint} className={className} required={required}>
      {({ id, describedBy }) => (
        <Autocomplete.Root name={name} items={suggestions} defaultValue={defaultValue} required={required} openOnInputClick>
          <Autocomplete.Input id={id} aria-describedby={describedBy} autoComplete="off" className={oneLineClass} />
          <Autocomplete.Portal container={container}>
            <Autocomplete.Positioner sideOffset={6} className="z-50 w-(--anchor-width) data-empty:hidden">
              <Autocomplete.Popup className={dropdownClass.popup}>
                <Autocomplete.List>
                  {(item: string) => (
                    <Autocomplete.Item key={item} value={item} className={dropdownClass.item}>
                      {item}
                    </Autocomplete.Item>
                  )}
                </Autocomplete.List>
              </Autocomplete.Popup>
            </Autocomplete.Positioner>
          </Autocomplete.Portal>
        </Autocomplete.Root>
      )}
    </Field>
  )
}
