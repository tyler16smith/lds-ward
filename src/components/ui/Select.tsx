import { Select as Base } from '@base-ui/react/select'
import { Check, ChevronDown, type LucideIcon } from 'lucide-react'
import { Fragment } from 'react'
import { Field, type FieldProps } from './FieldFrame'
import { useDropdownContainer } from './panel'
import { dropdownClass, oneLineClass, phoneIconClass } from './styles'

type Item = { value: string; label: string; group?: string }

/** Shared by both drop-downs below, so their choices look alike. */
function Options({ items }: { items: Item[] }) {
  const groups: { title?: string; items: Item[] }[] = []
  for (const item of items) {
    const last = groups.at(-1)
    if (last && last.title === item.group) last.items.push(item)
    else groups.push({ title: item.group, items: [item] })
  }
  return (
    <Base.List>
      {groups.map(({ title, items }, i) => {
        const choices = items.map((item) => (
          <Base.Item key={item.value} value={item.value} className={`${dropdownClass.item} data-selected:bg-subtle`}>
            <Base.ItemText className="min-w-0 flex-1">{item.label}</Base.ItemText>
            <Base.ItemIndicator>
              <Check aria-hidden className="size-4" />
            </Base.ItemIndicator>
          </Base.Item>
        ))
        return (
          <Fragment key={title ?? i}>
            {i > 0 && <Base.Separator className={dropdownClass.separator} />}
            {title ? (
              <Base.Group>
                <Base.GroupLabel className={dropdownClass.groupTitle}>{title}</Base.GroupLabel>
                {choices}
              </Base.Group>
            ) : (
              choices
            )}
          </Fragment>
        )
      })}
    </Base.List>
  )
}

/** A drop-down for a short list. Always has a value, starting with the first option. For a long list, use Combobox. */
export function Select({
  label,
  hint,
  className,
  name,
  options,
  defaultValue = options[0]?.value,
  value,
  onChange,
  hideLabel,
}: FieldProps & {
  name?: string
  /** Ones in a row with the same `group` go under that heading. */
  options: { value: string | number; label: string; group?: string }[]
  defaultValue?: string | number
  /** Pass value and onChange to control it. Leave both out inside a Form. */
  value?: string
  onChange?: (value: string) => void
  /** For one whose choices explain themselves. Screen readers still get the label. */
  hideLabel?: boolean
}) {
  const container = useDropdownContainer()
  const items = options.map((option) => ({ ...option, value: String(option.value) }))
  return (
    <Field label={label} hint={hint} className={className} required hideLabel={hideLabel}>
      {({ id, describedBy }) => (
        <Base.Root
          name={name}
          items={items}
          {...(value === undefined ? { defaultValue: defaultValue === undefined ? null : String(defaultValue) } : { value })}
          onValueChange={(chosen) => onChange?.(String(chosen))}
        >
          <Base.Trigger
            id={id}
            aria-describedby={describedBy}
            className={`${oneLineClass} flex items-center justify-between gap-3 text-left`}
          >
            <Base.Value className="truncate" />
            <Base.Icon className="shrink-0">
              <ChevronDown aria-hidden className="size-4" />
            </Base.Icon>
          </Base.Trigger>
          <Base.Portal container={container}>
            {/* Opens over the field, with the chosen option on top of its value. Where that can't work, like on touch
                screens, the offset still covers the field. The extra 4px lines the options' text up with the value. */}
            <Base.Positioner sideOffset={({ anchor }) => -anchor.height} className="z-50 w-[calc(var(--anchor-width)+4px)]">
              <Base.Popup className={dropdownClass.popup}>
                <Options items={items} />
              </Base.Popup>
            </Base.Positioner>
          </Base.Portal>
        </Base.Root>
      )}
    </Field>
  )
}

// Stands for "all" inside MultiSelect, which reports it as an empty list.
const ALL = ''

/** A filter for a short list where several choices can be on at once. Stays open while choosing. An empty value means all. */
export function MultiSelect({
  label,
  hint,
  className,
  allLabel,
  options,
  value,
  onChange,
  hideLabel,
  phoneIcon: PhoneIcon,
}: FieldProps & {
  /** The first choice, which clears the others. */
  allLabel: string
  options: Item[]
  value: string[]
  onChange?: (value: string[]) => void
  /** For a filter in a toolbar, where the choices explain themselves. Screen readers still get the label. */
  hideLabel?: boolean
  /** Shows only this icon on phones, filled in while something is chosen. */
  phoneIcon?: LucideIcon
}) {
  const container = useDropdownContainer()
  const items = [{ value: ALL, label: allLabel }, ...options]
  const summary =
    value.length > 1 ? `${value.length} selected` : items.find((item) => item.value === (value[0] ?? ALL))?.label
  return (
    <Field label={label} hint={hint} className={className} required hideLabel={hideLabel}>
      {({ id, describedBy }) => (
        <Base.Root
          multiple
          items={items}
          value={value.length > 0 ? value : [ALL]}
          onValueChange={(chosen: string[]) => {
            const pickedAll = value.length > 0 && chosen.includes(ALL)
            onChange?.(pickedAll ? [] : chosen.filter((item) => item !== ALL))
          }}
        >
          <Base.Trigger
            id={id}
            aria-describedby={describedBy}
            className={`${oneLineClass} flex items-center justify-between gap-3 text-left ${PhoneIcon ? phoneIconClass : ''}`}
          >
            {PhoneIcon && (
              <span className={`rounded-lg p-1.5 md:hidden ${value.length > 0 ? 'bg-primary text-white' : ''}`}>
                <PhoneIcon aria-hidden className="size-5" />
              </span>
            )}
            <Base.Value className={`truncate ${PhoneIcon ? 'max-md:sr-only' : ''}`}>{summary}</Base.Value>
            <Base.Icon className={`shrink-0 ${PhoneIcon ? 'max-md:hidden' : ''}`}>
              <ChevronDown aria-hidden className="size-4" />
            </Base.Icon>
          </Base.Trigger>
          <Base.Portal container={container}>
            <Base.Positioner alignItemWithTrigger={false} sideOffset={6} className="z-50 w-(--anchor-width) min-w-64">
              <Base.Popup className={dropdownClass.popup}>
                <Options items={items} />
              </Base.Popup>
            </Base.Positioner>
          </Base.Portal>
        </Base.Root>
      )}
    </Field>
  )
}
