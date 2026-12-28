import { can, type Role } from '../../../shared/permissions.ts'
import { PhotoReview } from './Photos'
import Section from './Section'
import Surveys from './Surveys'

/** Everything the public sent in that waits for a leader. */
export default function Review({ role }: { role: Role }) {
  return (
    <Section title="To review" intro="What people sent in. Nothing here is public yet.">
      <div className="grid gap-10">
        {can(role, 'members') && <Surveys />}
        {can(role, 'photos') && <PhotoReview />}
      </div>
    </Section>
  )
}
