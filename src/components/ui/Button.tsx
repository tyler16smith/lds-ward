import { ArrowUpRight } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Link } from 'react-router-dom'
import { buttonClass, type ButtonVariant } from './styles'

/** Defaults to type="button", so it never submits a form by accident. */
export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ComponentProps<'button'> & { variant?: ButtonVariant }) {
  return <button type={type} className={`${buttonClass[variant]} ${className}`} {...props} />
}

type LinkProps = (ComponentProps<typeof Link> & { href?: never }) | (ComponentProps<'a'> & { to?: never })

/** A link that looks like a button. `to` is a page on this site. `href` is anything else, like a file or a phone number. */
export function ButtonLink({ variant = 'primary', className = '', children, ...props }: LinkProps & { variant?: ButtonVariant }) {
  const classes = `${buttonClass[variant]} ${className}`
  if (props.to === undefined) {
    return (
      <a className={classes} {...props}>
        {children}
      </a>
    )
  }
  return (
    <Link className={classes} {...props}>
      {children}
    </Link>
  )
}

/** Takes people somewhere else: another site, a map, or another page. For a page's main action, use ButtonLink. */
export function ArrowLink({ children, ...props }: LinkProps) {
  return (
    <ButtonLink variant="ghost" {...props}>
      {children}
      <ArrowUpRight aria-hidden className="size-4 shrink-0" />
    </ButtonLink>
  )
}
