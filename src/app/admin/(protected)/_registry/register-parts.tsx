import { Download, ExternalLink } from "lucide-react";
import { buttonClass } from "./buttons";

/** Small pieces shared by the pages of the offices' registers (increments 12b1 and 12b2). */

export const Day = ({ value }: { value: Date }) => (
  <bdi dir="ltr" className="whitespace-nowrap">
    {value.toISOString().slice(0, 10)}
  </bdi>
);

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} ميغابايت` : `${Math.max(1, Math.round(bytes / 1024))} كيلوبايت`;

/** Plain links, never prefetched: each opening is logged. */
export function FileLinks({ href, name }: { href: string; name: string }) {
  return (
    <span className="flex flex-wrap gap-2">
      <a href={`${href}?view=1`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")} aria-label={`فتح ${name}`}>
        <ExternalLink className="h-4 w-4" aria-hidden="true" />
        فتح
      </a>
      <a href={href} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")} aria-label={`تنزيل ${name}`}>
        <Download className="h-4 w-4" aria-hidden="true" />
        تنزيل
      </a>
    </span>
  );
}

export function FileName({ name, size }: { name: string; size: number }) {
  return (
    <span className="min-w-0 text-sm text-brand-ink">
      <bdi className="break-all font-semibold">{name}</bdi> <span className="whitespace-nowrap text-xs text-brand-ink/55">{formatSize(size)}</span>
    </span>
  );
}

const nf = (n: number, one: string, two: string, few: string, many: string) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`);
export const filesLabel = (n: number) => nf(n, "ملفّ", "ملفّان", "ملفّات", "ملفًّا");
export const countLabel = nf;
