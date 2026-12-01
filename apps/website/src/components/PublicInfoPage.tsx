import type { ReactNode } from "react";

export interface PublicInfoSection {
  title: string;
  content: ReactNode;
}

export default function PublicInfoPage({
  title,
  introduction,
  sections,
}: {
  title: string;
  introduction: string;
  sections: PublicInfoSection[];
}) {
  return (
    <main className="min-h-[calc(100vh-80px)] bg-gray-50 px-4 py-10 sm:px-6 sm:py-14">
      <article className="mx-auto max-w-4xl rounded-2xl border border-gray-200 bg-white px-5 py-8 shadow-sm sm:px-10 sm:py-12">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">Rajveer Travels</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-gray-950 sm:text-4xl">{title}</h1>
        <p className="mt-4 max-w-3xl text-base leading-7 text-gray-600">{introduction}</p>
        <div className="mt-8 space-y-8">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-xl font-semibold text-gray-900">{section.title}</h2>
              <div className="mt-2 space-y-3 text-sm leading-7 text-gray-600">{section.content}</div>
            </section>
          ))}
        </div>
      </article>
    </main>
  );
}
