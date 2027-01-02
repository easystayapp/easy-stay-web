/** Where people write to EasyStay: the contact page, help, and the legal pages. */
export const SUPPORT_EMAIL = "contact@easystay.in";

/** A mail link to it, with a subject that says what the message is about. */
export const supportMail = (subject?: string) => `mailto:${SUPPORT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`;
