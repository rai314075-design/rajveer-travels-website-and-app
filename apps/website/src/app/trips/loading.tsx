export default function TripsLoading() {
  return <section aria-label="Loading trips" aria-busy="true" className="mx-auto max-w-4xl animate-pulse px-3 py-5 sm:px-6 sm:py-8">
    <div className="mb-5 flex rounded-full bg-[#F4EEE5] p-1"><div className="h-11 flex-1 rounded-full bg-white"/><div className="h-11 flex-1 rounded-full"/></div>
    <div className="mb-4 h-9 w-44 rounded-lg bg-[#EAE5DD]"/>
    <div className="space-y-4">{[0, 1, 2].map((item) => <div key={item} className="rounded-2xl border border-[#EAE5DD] bg-white p-4 sm:p-5"><div className="h-5 w-2/3 rounded bg-[#EEE8DF]"/><div className="mt-3 h-4 w-1/2 rounded bg-[#F4EEE5]"/><div className="mt-2 h-4 w-3/4 rounded bg-[#F4EEE5]"/><div className="mt-4 flex gap-2"><div className="h-10 w-24 rounded-full bg-[#FFF4E8]"/><div className="h-10 w-24 rounded-full bg-[#FFF4E8]"/></div></div>)}</div>
  </section>;
}
