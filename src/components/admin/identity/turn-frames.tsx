/* eslint-disable @next/next/no-img-element -- private images, must not pass through Next's optimizer cache */

/** The photos taken as the person turned their head. */
export function TurnFrames({ frames }: { frames: Array<{ url: string; turn: "left" | "right" }> }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {frames.map((f) => (
        <figure key={f.url}>
          <img src={f.url} alt={`Head turned to their ${f.turn}`} className="aspect-[4/3] w-full rounded-md border border-border bg-muted object-contain" />
          <figcaption className="mt-1 text-xs text-muted-foreground">Asked to turn to their {f.turn}</figcaption>
        </figure>
      ))}
    </div>
  );
}
