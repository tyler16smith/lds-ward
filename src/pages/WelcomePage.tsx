import type { ReactNode } from 'react'
import { ArrowLink, ButtonLink, Load, MediaButton, Page, Skeleton, SkeletonText } from '../components/ui'
import { useSiteRequest } from '../lib/site'

function Question({ q, children }: { q: string; children: ReactNode }) {
  return (
    <div>
      <dt className="font-semibold">{q}</dt>
      <dd>{children}</dd>
    </div>
  )
}

export default function WelcomePage() {
  const request = useSiteRequest()
  const site = request.data
  return (
    <Page title="Welcome">
      <MediaButton
        items={[{ src: '/ward-hero.jpg', alt: 'Ward members in front of the Maeser Building' }]}
        className="mb-6 aspect-[1024/682] w-full rounded-card"
      />
      <Load request={request} skeleton={<SkeletonText lines={8} />}>
        {({ welcomeLetter }) => <p className="whitespace-pre-wrap">{welcomeLetter}</p>}
      </Load>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <ButtonLink to="/survey">Fill out the ward survey</ButtonLink>
        {site?.texting && (
          <ButtonLink variant="secondary" to="/texts">
            Get ward texts
          </ButtonLink>
        )}
        {site?.groupmeUrl && <ArrowLink href={site.groupmeUrl}>Join the ward GroupMe</ArrowLink>}
      </div>
      {!request.error && (
        <>
          <h2 className="mt-10 text-2xl">Common questions</h2>
          <dl className="mt-4 grid gap-4" aria-busy={!site}>
            <Question q="What time is sacrament meeting?">
              Sacrament meeting begins at {site ? `${site.sacramentTime}.` : <Skeleton className="w-20" />}
            </Question>
            <Question q="What time is second hour?">
              Second hour starts at {site ? `${site.secondHourTime}.` : <Skeleton className="w-20" />}
            </Question>
            <Question q="Where does the ward meet?">
              The ward meets at {site ? `${site.address}.` : <Skeleton className="w-72" />}
            </Question>
            <Question q="How do I schedule an appointment with the bishopric?">
              Use Appointments to book a time for a temple recommend interview, living ordinance work, or other
              bishopric business.
            </Question>
          </dl>
        </>
      )}
    </Page>
  )
}
