export function SkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="border border-zinc-800/80 bg-[#0b0b0e] rounded-sm overflow-hidden"
        >
          <div className="aspect-video bg-[#121216]" />
          <div className="p-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[#16161b] shrink-0" />
              <div className="space-y-2 flex-1">
                <div className="h-3.5 bg-[#16161b] rounded-sm w-3/4" />
                <div className="h-3 bg-[#121216] rounded-sm w-1/2" />
              </div>
            </div>
            <div className="h-3 bg-[#121216] rounded-sm w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
