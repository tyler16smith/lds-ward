import { useState } from 'react'
import { wardToday } from '../../shared/time.ts'
import { viewDays, VIEWS, type CalendarView } from './calendarGrid'

const VIEW_KEY = 'calendar-view'

/** The view this person used last. Phones start with three days, because a week is too narrow to read. */
function firstView(): CalendarView {
  const saved = VIEWS.find((v) => v.value === localStorage.getItem(VIEW_KEY))
  return saved?.value ?? (window.matchMedia('(min-width: 48rem)').matches ? 'week' : '3days')
}

/**
 * Which days a calendar shows. It opens on today, even when nothing is on, so
 * nobody mistakes a later week for this one. Only a link to one day (`from`) opens there.
 */
export function useCalendarView(from?: string) {
  const [view, setView] = useState(firstView)
  const [chosen, setDate] = useState(from)
  const date = chosen ?? wardToday()

  function show(next: CalendarView, day = date) {
    localStorage.setItem(VIEW_KEY, next)
    setView(next)
    setDate(day)
  }

  return { view, date, days: viewDays(view, date), setDate, show }
}
