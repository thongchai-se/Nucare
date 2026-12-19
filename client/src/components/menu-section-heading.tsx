"use client";

type MenuSectionHeadingProps = {
  title: string;
};

export function MenuSectionHeading({ title }: MenuSectionHeadingProps) {
  return (
    <div className="grid grid-rows-[1fr] group-data-[collapsed]/sidebar:grid-rows-[0fr] group-data-[collapsed]/sidebar:delay-[80ms] motion-safe:group-data-[interactive]/sidebar:transition-[grid-template-rows] motion-safe:group-data-[interactive]/sidebar:duration-[140ms] motion-safe:group-data-[interactive]/sidebar:ease-out">
      <div className="min-h-0 overflow-hidden">
        <p className="whitespace-nowrap px-3 pb-1.5 text-xs font-semibold leading-5 text-slate-500 delay-[110ms] duration-[80ms] group-data-[collapsed]/sidebar:opacity-0 group-data-[collapsed]/sidebar:delay-0 motion-safe:group-data-[interactive]/sidebar:transition-opacity">
          {title}
        </p>
      </div>
    </div>
  );
}
