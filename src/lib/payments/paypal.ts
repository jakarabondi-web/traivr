import { paypal, PayPalError, paypalReady, toPayPalAmount } from "./paypal-api";
import type { PayoutProvider, PayoutResult } from "./types";

/**
 * PayPal payouts. The account must be a business account that PayPal has
 * approved for Payouts. Sending is never final here: PayPal accepts a batch
 * first and says later whether the money arrived (see paypal-payouts.ts).
 */
export const paypalProvider: PayoutProvider = {
  key: "PAYPAL",
  label: "PayPal",
  isMocked: () => !paypalReady(),

  async send(input): Promise<PayoutResult> {
    if (!paypalReady()) return { ok: false, failureReason: "PayPal isn't connected.", mocked: true };
    try {
      const { batch_header } = await paypal<{ batch_header: { payout_batch_id: string } }>("POST", "/v1/payments/payouts", {
        sender_batch_header: {
          // PayPal turns down a second batch with the same id, so trying again can't pay twice.
          sender_batch_id: input.reference,
          email_subject: "Your Traivr payment",
          email_message: "This is your payout from Traivr. Thank you for your work.",
        },
        items: [
          {
            recipient_type: "EMAIL",
            receiver: input.destination,
            amount: { currency: "USD", value: toPayPalAmount(input.amountCents).value },
            note: "Traivr payout",
            sender_item_id: input.payoutRequestId,
          },
        ],
      });
      return { ok: "pending", providerReference: batch_header.payout_batch_id, mocked: false };
    } catch (err) {
      if (!(err instanceof PayPalError)) throw err;
      const repeated = /sender_batch_id|duplicate|already/i.test(`${err.issue} ${err.message}`);
      if (err.unsure || repeated) {
        return { ok: "unsure", failureReason: repeated ? "PayPal already has this payout. Check it in PayPal, then choose Record payment." : "PayPal didn't answer. Try again: it can't be paid twice." };
      }
      // Our account's problem, not the trainer's, so the request stays in the queue.
      return { ok: "held", failureReason: err.issue === "AUTHORIZATION_ERROR" || err.issue === "NOT_AUTHORIZED" ? "PayPal hasn't approved this account for payouts yet. Ask PayPal to turn on Payouts, or pay it yourself and record it." : `PayPal didn't accept it: ${err.message}` };
    }
  },
};
