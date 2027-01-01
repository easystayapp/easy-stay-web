/**
 * Soft drifting light for the back of a blush header (styles: `.ambient-light` in globals.css).
 * Goes first in a `relative` section, whose content is then `relative` too, to sit above it.
 * `open`: nothing covers the glow's bright middle (the home hero has a photo there), so it is evened out.
 */
export function AmbientLight({ open = false }: { open?: boolean }) {
  return (
    <div aria-hidden className="ambient-light" data-open={open || undefined}>
      <span />
      <span />
      <span />
    </div>
  );
}
