import Image from "next/image";

import type { CommunityHeroSummary } from "@/types/domain";

type CommunityHeroProps = {
  community: CommunityHeroSummary;
};

export function CommunityHero({ community }: CommunityHeroProps) {
  return (
    <section className="dd-inverse relative flex min-h-48 items-end overflow-hidden rounded-[var(--dd-radius)] sm:min-h-56 lg:min-h-60">
      <div className="absolute inset-0">
        <Image
          src={community.imagePath}
          alt={community.name}
          fill
          priority
          sizes="(max-width: 1200px) 100vw, 1200px"
          className="object-cover object-center"
        />
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-[#07182e]/95 via-[#07182e]/70 to-[#07182e]/25 sm:bg-gradient-to-r sm:via-[#07182e]/75" />
      <div className="relative min-w-0 p-5 [overflow-wrap:anywhere] sm:p-8">
        <div className="max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--dd-mint)]">
            Community spotlight
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">{community.name}</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-white/95 sm:text-base">{community.descriptor}</p>
        </div>
      </div>
    </section>
  );
}
