import { isWardSlug } from '../../shared/wards.ts'

const first = window.location.pathname.split('/')[1].toLowerCase()

/**
 * The ward in this page's address, like "provo-ysa-172", or null outside a ward. It never changes while the
 * page is open: going to another ward loads the whole page again, so nothing from the last one stays behind.
 */
export const wardSlug = isWardSlug(first) ? first : null
