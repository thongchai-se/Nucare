import Image from "next/image";

export function StudentFeatureHero({
  title,
  description,
  imageSrc,
  imageClassName,
}: {
  title: string;
  description: string;
  imageSrc: string;
  imageClassName: string;
}) {
  return (
    <header className="grid overflow-hidden rounded-[1.25rem] bg-[#112f55] text-white md:grid-cols-[1.25fr_1fr]">
      <div className="min-w-0 self-center px-5 py-6 sm:px-8 sm:py-8 lg:px-10 lg:py-10 xl:px-12">
        <h1 className="font-display text-[clamp(2.15rem,4.6vw,4.5rem)] font-medium leading-[1.18]">{title}</h1>
        <p className="mt-3 max-w-sm text-sm leading-6 text-[#d5e9fb] sm:text-base sm:leading-7">{description}</p>
      </div>
      <div className="relative h-28 max-[359px]:h-24 sm:h-40 md:h-auto">
        <Image
          src={imageSrc}
          alt=""
          fill
          sizes="(min-width: 1360px) 570px, (min-width: 768px) 44vw, calc(100vw - 32px)"
          priority
          className={`object-cover ${imageClassName}`}
        />
      </div>
    </header>
  );
}
