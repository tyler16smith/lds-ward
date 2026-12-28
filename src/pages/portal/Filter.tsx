import { Button } from '../../components/ui'

/** A row of choices that narrows a list, each with how many it would show. Leaves out the ones that would show none. */
export function Filter<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { value: T; label: string; count: number }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options
        .filter((option) => option.count > 0 || option.value === value)
        .map((option) => (
          <Button
            key={option.value}
            variant="chip"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label} ({option.count})
          </Button>
        ))}
    </div>
  )
}
