/**
 * A fictional two-page "official document" for the offline and FDE demos
 * (ADR-282). It is not a real regulation; every line says so where it would be
 * read. Pages are separated by a form feed, as plain-text exports do.
 */
export const FICTIONAL_REGULATION_SAMPLE_FILENAME =
  "DEMO-ONLY-fictional-regulation.txt";

export const FICTIONAL_REGULATION_SAMPLE_TEXT = [
  [
    "DEMO ONLY — FICTIONAL SAMPLE FOR THE OFFLINE DEMO. NOT A REAL REGULATION.",
    "Issued by: Fictional Brazil Emissions Authority",
    "Resolution DEMO-BRA-NR-B: DEMO ONLY — Fictional Brazil Non-road Stage B",
    "Adopted on 15 March 2026.",
    "Article 2. New diesel engines for construction machinery shall meet the limits in Table 1 from 1 January 2028.",
  ].join("\n"),
  [
    "Table 1 — Emission limits for construction machinery, from 1 January 2028",
    "37 kW ≤ P < 56 kW: NOx 4.0 g/kWh; PM 0.025 g/kWh",
    "56 kW ≤ P < 130 kW: NOx 3.3 g/kWh; PM 0.025 g/kWh",
    "DEMO ONLY — fictional values for demonstrating the review flow.",
  ].join("\n"),
].join("\n\f");
