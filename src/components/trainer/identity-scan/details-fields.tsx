"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type IdDetails = { country: string; number: string; expires: string; noExpiry: boolean };
export const NO_DETAILS: IdDetails = { country: "", number: "", expires: "", noExpiry: false };

export const detailsComplete = (d: IdDetails) => d.country !== "" && d.number.replace(/[^A-Za-z0-9]/g, "").length >= 5 && (d.noExpiry || d.expires !== "");

export function appendDetails(data: FormData, d: IdDetails) {
  data.set("country", d.country);
  data.set("number", d.number);
  data.set("expires", d.noExpiry ? "" : d.expires);
  data.set("noExpiry", d.noExpiry ? "true" : "false");
}

export function DetailsFields({ value, onChange, countries }: { value: IdDetails; onChange: (d: IdDetails) => void; countries: Array<{ code: string; name: string }> }) {
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="manual-number">ID number, exactly as printed</Label>
        <Input id="manual-number" required autoComplete="off" autoCapitalize="characters" value={value.number} onChange={(e) => onChange({ ...value, number: e.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="manual-expires">Expiry date</Label>
        <Input id="manual-expires" type="date" required={!value.noExpiry} disabled={value.noExpiry} value={value.noExpiry ? "" : value.expires} onChange={(e) => onChange({ ...value, expires: e.target.value })} />
        <Label className="flex min-h-8 items-center gap-2 text-sm font-normal">
          <Checkbox checked={value.noExpiry} onCheckedChange={(v) => onChange({ ...value, noExpiry: v === true })} /> My ID has no expiry date
        </Label>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="manual-country">Country that issued your ID</Label>
        <select id="manual-country" required value={value.country} onChange={(e) => onChange({ ...value, country: e.target.value })} className="h-10 w-full rounded-md border border-input bg-surface px-3 text-base sm:text-sm">
          <option value="" disabled>Choose…</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </div>
    </div>
  );
}
