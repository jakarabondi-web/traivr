/** IDs people can use. A passport's details are all on one page; the rest have a back. */
export const IDENTITY_DOCUMENTS = [
  ["NATIONAL_ID", "National ID card"],
  ["PASSPORT", "Passport"],
  ["DRIVERS_LICENCE", "Driver's licence"],
  ["RESIDENCE_PERMIT", "Residence permit"],
] as const;

export type IdentityDocument = (typeof IDENTITY_DOCUMENTS)[number][0];

export const identityDocumentName = (type: string | null) => IDENTITY_DOCUMENTS.find(([key]) => key === type)?.[1] ?? null;
