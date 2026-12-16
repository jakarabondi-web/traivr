"use client";

import { useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export function InviteCard({ link, joined }: { link: string; joined: number }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ url: link, title: "Train AI with me on Traivr" }).catch(() => {});
      return;
    }
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-5 pb-5">
        <div className="min-w-0">
          <p className="text-sm font-medium">Know someone who&apos;d be good at this?</p>
          <p className="truncate text-sm text-muted-foreground">{link}</p>
          {joined > 0 ? <p className="text-xs text-muted-foreground">{joined} joined with your link</p> : null}
        </div>
        <Button variant="outline" onClick={() => void share()}>
          {copied ? <Check className="size-4" /> : <><Share2 className="size-4 pointer-fine:hidden" /><Copy className="size-4 pointer-coarse:hidden" /></>}
          {copied ? "Copied" : "Share your link"}
        </Button>
      </CardContent>
    </Card>
  );
}
