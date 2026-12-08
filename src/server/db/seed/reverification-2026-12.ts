import { november2026StillStaleCountryIso3 } from "@/server/db/seed/reverification-2026-11";

/**
 * 2026-12 复核 2026-11 后仍"待复核"的 20 国（docs/REVERIFICATION-2026-12.md，
 * 明细见 docs/evidence/reverification-2026-12.csv）。
 *
 * 20 国的 37 条来源在 2026-12-08 重新打开官方原文。下列 9 条原文可打开，
 * 文号、标题、内容与库内一致，带上同一核对日期。其中文莱 Road Traffic
 * Regulations（…0620）的官方地址已搬走，改用 AGC 新站的同一文件。
 *
 * 国家核对日期：来源全部确认的 4 国（ATF、HND、UKR、YEM）使用同一日期。
 * 其余 16 国至少有一条来源打不开、证书无效、被人机验证拦下或已搬走，
 * 保持原日期，继续显示"待复核"。约旦的行动计划（…0519）已确认、带上新
 * 日期，但约旦另一条来源打不开，国家仍待复核。负责人决定本轮不再处理打不开的来源。
 */
export const DECEMBER_2026_REVERIFICATION_ISO = "2026-12-07T16:00:00.000Z";

export const december2026ReverificationTimestamp = new Date(
  DECEMBER_2026_REVERIFICATION_ISO,
);

export const december2026ReverifiedSourceIds: ReadonlySet<string> = new Set([
  "10000000-0000-4000-8000-000000000294", // UKR Law No. 2739-IV
  "10000000-0000-4000-8000-000000000295", // UKR Order No. 521
  "10000000-0000-4000-8000-000000000557", // HND Decree 36-2024
  "10000000-0000-4000-8000-000000000558", // HND Decree 205-2005
  "10000000-0000-4000-8000-000000000519", // JOR Transport Green Growth NAP
  "10000000-0000-4000-8000-000000000620", // BRN Road Traffic Regulations (new URL)
  "10000000-0000-4000-8000-000000000716", // YEM Law No. 26 of 1995
  "10000000-0000-4000-8000-000000000717", // YEM Traffic Law No. 46 of 1991
  "10000000-0000-4000-8000-000000000719", // ATF Code de l'environnement L640
]);

/** Official addresses that moved; the document behind them is unchanged. */
export const december2026SourceUrlChanges: ReadonlyMap<string, string> =
  new Map([
    [
      "10000000-0000-4000-8000-000000000620",
      "https://www.agc.gov.bn/wp-content/uploads/2026/07/CAP-68-RG-1-2022-ED-ROAD-TRAFFIC-REGULATIONS.pdf",
    ],
  ]);

export const december2026ReverifiedCountryIso3: readonly string[] = [
  "ATF",
  "HND",
  "UKR",
  "YEM",
];

export const december2026StillStaleCountryIso3: readonly string[] =
  november2026StillStaleCountryIso3.filter(
    (iso3) => !december2026ReverifiedCountryIso3.includes(iso3),
  );

/**
 * Moves the December 2026 re-verified sources to the December verification
 * time and applies their moved official addresses.
 */
export function withDecember2026SourceReverification<
  T extends {
    id?: string;
    updatedAt?: Date | null;
    url?: string | null;
    verifiedAt: Date;
  },
>(rows: readonly T[]): T[] {
  return rows.map((row) => {
    if (row.id === undefined || !december2026ReverifiedSourceIds.has(row.id)) {
      return row;
    }
    const movedUrl = december2026SourceUrlChanges.get(row.id);
    return {
      ...row,
      ...(movedUrl === undefined ? {} : { url: movedUrl }),
      updatedAt: december2026ReverificationTimestamp,
      verifiedAt: december2026ReverificationTimestamp,
    };
  });
}
