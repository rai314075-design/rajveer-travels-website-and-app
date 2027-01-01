"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { logRedactedError } from "@rajveer/shared";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  useEffect(() => {
    logRedactedError("Unhandled page error", error);
  }, [error]);

  return (
    <main className="flex min-h-[60vh] w-full min-w-0 items-center justify-center px-4 py-12 sm:px-6 sm:py-16">
      <div className="min-w-0 w-full max-w-[calc(100vw-2rem)] rounded-2xl border border-gray-200 bg-white p-5 text-center shadow-sm sm:max-w-md sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Something went wrong</p>
        <h1 className="mt-3 break-words text-xl font-bold text-gray-950 sm:text-2xl">We could not load this page</h1>
        <p className="mt-2 text-sm text-gray-500">Please try again. Your booking data has not been changed.</p>
        <button
          type="button"
          onClick={() => { router.refresh(); reset(); }}
          className="mt-6 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          Try again
        </button>
      </div>
    </main>
  );
}
