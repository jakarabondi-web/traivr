/** Ready-made messages for a rejected submission: [button, what the trainer reads]. */
export const REJECTION_REASONS: Array<[string, string]> = [
  ["Blurry ID", "The photo of your ID is too blurry to read. Please take it again in good light, with all four corners showing."],
  ["Scan not clear", "Your face scan wasn't clear enough to confirm it's you. Please scan again in good light, with your whole face in view."],
  ["Code missing", "Your selfie doesn't clearly show the code we gave you. Please write the new code on paper and hold it next to your face."],
  ["Name differs", "The name on your ID doesn't match the name on your account. Please correct your account name or send a matching ID."],
  ["Face unclear", "We couldn't clearly compare your selfie with your ID. Please take a new selfie facing the camera, in good light."],
  ["ID expired", "The ID you sent has expired. Please send one that is still valid."],
  ["ID already used", "This ID is already linked to another Traivr account. If you think that's a mistake, please contact support@traivr.com."],
  ["Not an ID", "The document you sent isn't a government-issued photo ID. Please send a national ID, passport or driving licence."],
];
