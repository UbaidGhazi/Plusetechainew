import { Skeleton } from './Skeleton.jsx'

/** Shown while a lazy-loaded page's code downloads. */
export function PageLoading() {
  return (
    <div aria-busy="true" className="mx-auto max-w-5xl space-y-3 px-4 py-10">
      <span className="sr-only">Loading page</span>
      <Skeleton className="h-8 w-1/3" />
      <Skeleton />
      <Skeleton className="h-4 w-5/6" />
    </div>
  )
}
