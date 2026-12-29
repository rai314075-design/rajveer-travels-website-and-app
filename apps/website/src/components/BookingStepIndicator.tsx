const steps = ["Seats", "Stops", "Passengers", "Payment"] as const;

export function BookingStepIndicator({ current }: { current: (typeof steps)[number] }) {
  const activeIndex = steps.indexOf(current);

  return (
    <nav aria-label="Booking progress" className="rounded-2xl border border-[#EAE5DD] bg-white px-3 py-4 shadow-sm sm:px-5">
      <ol className="grid grid-cols-4 gap-1 sm:gap-3">
        {steps.map((step, index) => {
          const active = index === activeIndex;
          const complete = index < activeIndex;
          return (
            <li key={step} aria-current={active ? "step" : undefined} className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold sm:h-8 sm:w-8 ${active ? "bg-brand-600 text-white" : complete ? "bg-orange-100 text-brand-800" : "bg-[#F3F0EB] text-[#77716A]"}`}>
                  {complete ? "✓" : index + 1}
                </span>
                <span className={`truncate text-[11px] font-semibold sm:text-sm ${active ? "text-brand-800" : "text-[#77716A]"}`}>{step}</span>
              </div>
              <span className={`mt-2 block h-1 rounded-full ${active ? "bg-brand-600" : complete ? "bg-orange-200" : "bg-[#EEEAE4]"}`} />
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
