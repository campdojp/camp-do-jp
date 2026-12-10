export function SkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm overflow-hidden animate-pulse"
        >
          <div className="aspect-video bg-[#121216]" />
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-zinc-800" />
              <div className="space-y-1.5 flex-1">
                <div className="h-3.5 w-28 bg-zinc-800 rounded-sm" />
                <div className="h-3 w-20 bg-zinc-900 rounded-sm" />
              </div>
            </div>
            <div className="h-3 w-full bg-zinc-900 rounded-sm" />
          </div>
        </div>
      ))}
    </div>
  );
}
