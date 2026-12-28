import type { ComponentProps } from 'react'
import { cardClass } from './styles'

export function Card({ className = '', ...props }: ComponentProps<'article'>) {
  return <article className={`${cardClass} ${className}`} {...props} />
}
