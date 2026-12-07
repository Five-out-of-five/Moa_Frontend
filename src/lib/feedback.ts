export function getFeedbackFormUrl() {
  const value = process.env.NEXT_PUBLIC_FEEDBACK_FORM_URL?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
