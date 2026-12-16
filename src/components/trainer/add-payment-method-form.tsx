"use client";

import { useActionState, useState } from "react";

import { addPaymentMethod, type ActionState } from "@/server/actions/payouts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

const initialState: ActionState = { status: "idle" };

const METHODS = [
  ["MPESA", "M-Pesa"],
  ["PAYPAL", "PayPal"],
  ["WISE", "Wise"],
  ["STRIPE_CONNECT", "Bank account"],
] as const;
type Method = (typeof METHODS)[number][0];

export function AddPaymentMethodForm({ countries }: { /** Empty while bank payouts are off. */ countries: readonly (readonly [string, string])[] }) {
  const [state, formAction, pending] = useActionState(addPaymentMethod, initialState);
  const [provider, setProvider] = useState<Method>("MPESA");

  return (
    <form action={formAction} className="space-y-4">
      <div className="space-y-1.5">
        <Label>Payout method</Label>
        <RadioGroup
          name="provider"
          value={provider}
          onValueChange={(v) => setProvider(v as Method)}
          className="grid grid-cols-2 gap-2"
        >
          {METHODS.filter(([key]) => key !== "STRIPE_CONNECT" || countries.length > 0).map(([key, label]) => (
            <Label key={key} className="flex cursor-pointer items-center gap-2 rounded-md border border-input p-3 text-sm has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent">
              <RadioGroupItem value={key} />
              {label}
            </Label>
          ))}
        </RadioGroup>
      </div>

      {provider === "MPESA" ? (
        <div className="space-y-1.5">
          <Label htmlFor="phone">M-Pesa phone number</Label>
          <Input id="phone" name="phone" inputMode="tel" placeholder="0712 345 678" required />
          <p className="text-xs text-muted-foreground">Kenyan Safaricom number registered for M-Pesa.</p>
        </div>
      ) : provider === "STRIPE_CONNECT" ? (
        <div className="space-y-1.5">
          <Label htmlFor="country">Country of your bank</Label>
          <select id="country" name="country" required className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm">
            {countries.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
          <p className="text-xs text-muted-foreground">You enter your bank details on Stripe&apos;s own page. We never see them.</p>
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="email">Email on your {provider === "WISE" ? "Wise" : "PayPal"} account</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
      )}

      {state.status !== "idle" && state.message ? (
        <p className={state.status === "error" ? "text-sm text-destructive" : "text-sm text-success"}>
          {state.message}
        </p>
      ) : null}

      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Adding…" : provider === "STRIPE_CONNECT" ? "Continue to Stripe" : "Add payout method"}
      </Button>
    </form>
  );
}
