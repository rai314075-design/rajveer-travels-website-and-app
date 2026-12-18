import Link from "next/link";

export default function TripNotFound() {
  return <main className="mx-auto max-w-xl px-4 py-20 text-center"><p className="text-sm font-semibold uppercase tracking-widest text-brand-600">Rajveer Travels</p><h1 className="mt-3 text-3xl font-bold text-gray-950">Trip not found</h1><p className="mt-2 text-gray-600">This bus trip may have been removed or the link may be incorrect.</p><Link href="/search" className="mt-6 inline-flex rounded-lg bg-brand-600 px-5 py-3 font-semibold text-white">Browse available buses</Link></main>;
}
