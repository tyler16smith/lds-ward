import { Component, type ReactNode } from 'react'
import { wardSlug } from '../lib/ward'
import { ButtonLink } from './ui'

/** Keeps the menu usable if a page crashes. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-4xl">This page stopped working</h1>
        <p className="mt-2">Reload to try again.</p>
        <ButtonLink variant="secondary" href={`/${wardSlug ?? ''}`} className="mt-4">
          Go to ward home
        </ButtonLink>
      </main>
    )
  }
}
