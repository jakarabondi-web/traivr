import { IdentityReviewForm } from "@/components/admin/identity-review-form";

/** One manual ID submission, laid out to be judged on a phone. */
export function IdentityReviewCard(props: {
  userId: string;
  name: string;
  email: string;
  submitted: string;
  code: string;
  documentUrl: string | null;
  selfieUrl: string | null;
  canReview: boolean;
}) {
  const photos = [
    { url: props.documentUrl, label: "ID" },
    { url: props.selfieUrl, label: "Selfie" },
  ];
  return (
    <li className="space-y-4 rounded-lg border border-border p-4">
      <div>
        <p className="font-medium">{props.name}</p>
        <p className="break-all text-xs text-muted-foreground">{props.email} · Sent {props.submitted}</p>
      </div>
      {props.canReview ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            {photos.map((p) =>
              p.url ? (
                <a key={p.label} href={p.url} target="_blank" rel="noreferrer" className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private image, must not pass through Next's optimizer cache */}
                  <img src={p.url} alt={`Uploaded ${p.label}`} className="aspect-[4/3] w-full rounded-md border border-border bg-muted object-contain" />
                  <span className="block text-xs text-muted-foreground">{p.label} (tap to enlarge)</span>
                </a>
              ) : (
                <p key={p.label} className="text-xs text-destructive">{p.label} photo is missing</p>
              )
            )}
          </div>
          <div className="rounded-md bg-muted/40 p-3 text-sm">
            <p className="font-medium">Approve only if all of these are true</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>The name on the ID is <strong className="text-foreground">{props.name}</strong></li>
              <li>The face on the ID matches the selfie</li>
              <li>The paper in the selfie shows <strong className="font-mono text-foreground">{props.code}</strong></li>
              <li>The ID is in date and doesn&apos;t look edited</li>
            </ol>
          </div>
          <IdentityReviewForm userId={props.userId} />
        </>
      ) : null}
    </li>
  );
}
