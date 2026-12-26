import React from "react";
import { AlertTriangle } from "lucide-react";
import type { DuplicateGstMatch } from "../utils/partnerGstUtils";

interface DuplicateGstWarningBannerProps {
  gstNo: string;
  matches: DuplicateGstMatch[];
}

export function DuplicateGstWarningBanner({
  gstNo,
  matches,
}: DuplicateGstWarningBannerProps) {
  if (!matches || matches.length === 0) return null;
  const displayGst = String(gstNo || "").trim().toUpperCase();

  return (
    <div
      role="status"
      aria-live="polite"
      data-duplicate-gst-warning="true"
      className="mt-1.5 rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-200 space-y-1.5"
    >
      <div className="flex items-start gap-1.5 font-bold leading-snug">
        <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <span>
          Duplicate GST &ldquo;{displayGst}&rdquo; already exists ({matches.length}{" "}
          {matches.length === 1 ? "account" : "accounts"}) — saving is allowed
        </span>
      </div>
      <ul className="space-y-1 pl-5 list-disc text-[10.5px] leading-snug">
        {matches.map((m) => {
          const details: string[] = [];
          if (m.phone) details.push(`Phone: ${m.phone}`);
          if (m.email) details.push(`Email: ${m.email}`);
          if (m.address) details.push(`Address: ${m.address}`);
          else if (m.country) details.push(`Country: ${m.country}`);
          return (
            <li key={`${m.role}-${m.id}-${m.name}`}>
              <span className="inline-block px-1.5 py-0.2 mr-1 rounded bg-amber-500/20 border border-amber-500/35 text-[9.5px] font-bold uppercase tracking-wide">
                {m.role}
              </span>
              <span className="font-bold">{m.name}</span>
              {details.length > 0 && (
                <span className="text-amber-800/90 dark:text-amber-200/85">
                  {" "}
                  — {details.join(" • ")}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-[10px] text-amber-800/85 dark:text-amber-300/85 leading-snug">
        Please verify if this shares a group/parent company GST. You may still proceed to save.
      </p>
    </div>
  );
}

export default DuplicateGstWarningBanner;
