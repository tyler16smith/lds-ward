import { createContext, useContext } from 'react'

/** What a SidePanel shares with what's inside it. */
export type Panel = {
  close: () => void
  /** The panel itself. Drop-downs open inside it, because the page behind it can't be clicked. */
  element: HTMLElement | null
  /** The bar fixed to the bottom, where a Form puts its buttons. */
  bar: HTMLElement | null
  /** A Form calls this once something has been typed, so closing asks first. */
  setChanged: (changed: boolean) => void
  /** Someone tried to close it with changes that aren't saved. */
  asking: boolean
  keepEditing: () => void
}

export const PanelContext = createContext<Panel | null>(null)

/** Null outside a SidePanel. */
export const usePanel = () => useContext(PanelContext)

/** Where a drop-down's list goes. Undefined means the end of the page. */
export const useDropdownContainer = () => usePanel()?.element ?? undefined
