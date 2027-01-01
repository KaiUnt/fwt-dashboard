import type { Metadata } from 'next'
import { LinesPage } from '@/components/lines/LinesPage'

export const metadata: Metadata = { title: 'Runs & Lines' }

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function Page({ searchParams }: PageProps) {
  const query = await searchParams
  const read = (key: string) => [query[key]].flat()[0]
  // Only the start values, afterwards the page keeps the address up to date itself.
  return <LinesPage params={{
    rider: read('rider'), at: read('at'), run: read('run'), event: read('event'), runs: read('runs')?.split(','), vs: read('vs'),
  }} />
}
