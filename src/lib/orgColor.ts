/** Each organization's color, as a background class. White text is readable on all of them. */
export function orgColor(org: string | null) {
  const key = (org ?? '').toLowerCase()
  if (key.includes('bishopric')) return 'bg-navy'
  if (key.includes('mission')) return 'bg-pine'
  if (key.includes('institute')) return 'bg-org-institute'
  if (key.includes('activit')) return 'bg-org-activities'
  if (key.includes('temple')) return 'bg-org-temple'
  if (key.includes('churchwide')) return 'bg-org-churchwide'
  if (key.includes('elder') || key.includes('relief')) return 'bg-org-quorum'
  return 'bg-muted'
}
