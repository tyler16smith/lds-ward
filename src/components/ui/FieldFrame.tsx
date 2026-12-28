import { useId, type ReactNode } from 'react'

export type FieldProps = { label: string; hint?: ReactNode; className?: string }

/** The label and hint around every kind of field. */
export function Field({
  label,
  hint,
  className = '',
  required,
  hideLabel,
  children,
}: FieldProps & { required?: boolean; hideLabel?: boolean; children: (ids: { id: string; describedBy?: string }) => ReactNode }) {
  const id = useId()
  const hintId = `${id}-hint`
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'mb-1 block text-sm font-semibold'}>
        {label}
        {!required && <span className="font-normal text-muted"> (optional)</span>}
      </label>
      {children({ id, describedBy: hint ? hintId : undefined })}
      {hint && (
        <p id={hintId} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  )
}
