/**
 * Member codes («RF-1234-5678»), days (YYYY-MM-DD), stage ages «(7–10)», and
 * phone numbers («03 123 456», «+961 3 123456»: digits in groups, not inside
 * a word or a code) in a text.
 */
const PIECES = /(RF-\d{4}-\d{4}|\d{4}-\d{2}-\d{2}|\(\d+–\d+\)|(?<![\p{L}\d-])\+?\d[\d -]{4,}\d)/u;

/**
 * A text with its member codes, days and phone numbers isolated left to
 * right and kept whole (after Arabic letters, the Unicode rules would show
 * 2026-12-15 as 15-12-2026 and 03 123 456 as 456 123 03; a narrow column
 * would break a code at its hyphens), and a stage's ages kept on one line.
 */
export function Text({ value }: { value: string }) {
  const parts = value.split(PIECES);
  if (parts.length === 1) return <>{value}</>;
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 0 ? (
          p
        ) : !p.startsWith("(") ? (
          <bdi key={i} dir="ltr" className="whitespace-nowrap">
            {p}
          </bdi>
        ) : (
          <span key={i} className="whitespace-nowrap">
            {p}
          </span>
        ),
      )}
    </>
  );
}
