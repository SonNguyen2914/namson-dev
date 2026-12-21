// ONE CLUB CREST, wherever ESPN's crest file is drawn (2026-12-21, review
// P7): the four league boards, the friendlies board, the match hub and the
// live card. The box is fixed by width/height, so nothing shifts when the
// file lands, and a crest below the fold is not fetched until it is near
// the screen. `eager` is for a crest that is always on the first screen.
//
// The crest is decoration: the club's name is always drawn beside it, so
// `alt` is empty. A caller that draws its own fallback passes `onError`.

export function CrestImage({ src, size, eager = false, onError, ...rest }: {
  src: string;
  /** the side of the square box, in CSS px */
  size: number;
  eager?: boolean;
  onError?: () => void;
  "data-testid"?: string;
  "data-form"?: string;
}) {
  return (
    // `loading` comes before `src`: React sets attributes in this order,
    // and a browser may start the fetch the moment `src` is set.
    // eslint-disable-next-line @next/next/no-img-element
    <img {...rest} loading={eager ? "eager" : "lazy"} decoding="async"
      width={size} height={size} src={src} alt="" onError={onError}
      style={{ width: size, height: size }}
      className="shrink-0 object-contain" />
  );
}
