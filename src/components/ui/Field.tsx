import { Check, Eye, EyeOff } from 'lucide-react'
import { useState, type ComponentProps } from 'react'
import { Field, type FieldProps } from './FieldFrame'
import { fieldClass, oneLineClass } from './styles'

// iPhones give date and time fields a width of their own, which can be wider than the form.
const pickerFit = '[&:is([type=date],[type=time])]:min-w-0 [&:is([type=date],[type=time])]:appearance-none'
const fileButton = 'file:mr-3 file:rounded-control file:bg-subtle file:px-3 file:py-1 file:text-sm file:font-semibold'

export function TextField({ label, hint, className, ...props }: FieldProps & ComponentProps<'input'>) {
  return (
    <Field label={label} hint={hint} className={className} required={props.required || props.type === 'search'}>
      {({ id, describedBy }) =>
        props.type === 'password' ? (
          <PasswordInput id={id} aria-describedby={describedBy} {...props} />
        ) : (
          <input id={id} aria-describedby={describedBy} className={`${oneLineClass} ${fileButton} ${pickerFit}`} {...props} />
        )
      }
    </Field>
  )
}

/** Hides what you type until you press the eye. */
function PasswordInput(props: ComponentProps<'input'>) {
  const [shown, setShown] = useState(false)
  const Icon = shown ? EyeOff : Eye
  return (
    <div className="relative">
      {/* Edge adds an eye of its own, so hide that one. */}
      <input {...props} type={shown ? 'text' : 'password'} className={`${oneLineClass} pr-12 [&::-ms-reveal]:hidden`} />
      <button
        type="button"
        aria-label={shown ? 'Hide password' : 'Show password'}
        disabled={props.disabled}
        onClick={() => setShown(!shown)}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-control text-line transition-colors hover:text-muted"
      >
        <Icon aria-hidden className="size-5" />
      </button>
    </div>
  )
}

export function TextArea({ label, hint, className, ...props }: FieldProps & ComponentProps<'textarea'>) {
  return (
    <Field label={label} hint={hint} className={className} required={props.required}>
      {({ id, describedBy }) => (
        <textarea id={id} aria-describedby={describedBy} rows={3} className={`${fieldClass} rounded-field py-2.5`} {...props} />
      )}
    </Field>
  )
}

type ChoiceProps = { label: string } & Omit<ComponentProps<'input'>, 'type'>

export function Checkbox({ label, className = '', ...props }: ChoiceProps) {
  return (
    // The hover background reaches past the box on both sides, so the box still lines up with the fields around it.
    <label
      className={`-mx-3 flex min-h-11 items-start gap-2.5 rounded-control px-3 py-2.5 transition-colors has-enabled:hover:bg-subtle ${className}`}
    >
      {/* Centers the box on the label's first line, however many lines there are. */}
      <span className="relative mt-[calc((1lh-1.25rem)/2)] flex shrink-0">
        <input
          type="checkbox"
          className="peer size-5 appearance-none rounded-md border border-line bg-white checked:border-primary checked:bg-primary"
          {...props}
        />
        <Check
          aria-hidden
          strokeWidth={3}
          className="pointer-events-none absolute inset-1 hidden size-3 text-white peer-checked:block"
        />
      </span>
      {label}
    </label>
  )
}

/** For a setting that is on or off, like whether something is public. */
export function Switch({ label, className = '', ...props }: ChoiceProps) {
  return (
    <label className={`flex min-h-11 items-center justify-between gap-4 ${className}`}>
      {label}
      <input
        type="checkbox"
        role="switch"
        className="relative h-6 w-10 shrink-0 appearance-none rounded-full bg-line transition-colors before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-white before:transition-transform checked:bg-primary checked:before:translate-x-4"
        {...props}
      />
    </label>
  )
}
