// A page that an agent made, shut in: its own scripts run, and that is all it gets.

/** What the page may load: nothing but what it has in itself. So nothing in it gets out either. */
const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "form-action 'none'",
  "webrtc 'block'",
].join("; ");

/**
 * The page in a frame without an origin, which can't reach the app, go to another page, open windows or save files. The
 * frame takes the policy on from the page around it, and nothing in the frame can change that one.
 */
export function shutIn(html: string): string {
  const inside = html.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<style>html, body, iframe { display: block; width: 100%; height: 100%; margin: 0; border: 0; background: white }</style>
<iframe sandbox="allow-scripts allow-forms" srcdoc="${inside}"></iframe>`;
}
