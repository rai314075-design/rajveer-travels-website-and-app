export default function SearchLoading() {
  return <section aria-label="Loading bus results" className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
    <div className="mb-6 h-16 animate-pulse rounded-lg bg-gray-200" />
    <div className="mb-4 flex flex-wrap justify-between gap-3"><div className="h-10 w-44 animate-pulse rounded-full bg-gray-200"/><div className="h-10 w-52 animate-pulse rounded-lg bg-gray-200"/></div>
    <div className="space-y-4">{[0, 1, 2].map(item => <div key={item} className="overflow-hidden rounded-2xl border border-gray-200 bg-white"><div className="h-28 animate-pulse bg-gray-100 sm:h-36"/><div className="space-y-4 p-5"><div className="h-5 w-2/3 animate-pulse rounded bg-gray-200"/><div className="h-12 animate-pulse rounded-xl bg-gray-100"/><div className="h-10 w-full animate-pulse rounded-lg bg-gray-100 sm:w-40"/></div></div>)}</div>
  </section>;
}
