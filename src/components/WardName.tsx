import { useSiteRequest } from '../lib/site'
import { Skeleton } from './ui'

/** The ward's full name, for the middle of a sentence. */
export default function WardName() {
  return useSiteRequest().data?.wardName ?? <Skeleton className="w-40" />
}
