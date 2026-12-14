import Image from "next/image";
import { Award } from "lucide-react";

/** A badge's (or medal's) picture: the guide's own, served as is; a plain mark when it has none (a troop badge). */
export function BadgePicture({ src, alt, size = "md" }: { src: string | null; alt: string; size?: "sm" | "md" | "lg" }) {
  const box = size === "lg" ? "h-32 w-32" : size === "sm" ? "h-12 w-12" : "h-20 w-20";
  if (!src) {
    return (
      <span className={`${box} flex shrink-0 items-center justify-center rounded-2xl bg-brand-purple-tint text-brand-purple`} aria-hidden="true">
        <Award className="h-1/2 w-1/2" />
      </span>
    );
  }
  // 256 px pictures, already small: no resizing service needed.
  return <Image src={src} alt={alt} width={256} height={256} unoptimized className={`${box} shrink-0 object-contain`} />;
}

/** The rule as the guides write it: «N من M» or «كلّ المتطلبات». */
export function ruleText(passCount: number | null, requirements: number): string {
  if (passCount === null) return requirements === 1 ? "متطلب واحد" : `كلّ المتطلبات (${requirements})`;
  return `${passCount} من ${requirements}`;
}

/** The guides' delay before the leader steps in (60 or 75 days). */
export function reminderText(days: number): string {
  if (days === 60) return "شهران";
  if (days === 75) return "شهران ونصف";
  return `${days} يومًا`;
}
