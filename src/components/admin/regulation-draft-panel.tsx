"use client";

import { FileSearch } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import type { AdminJsonRequest } from "@/components/admin/feedback-capture-panel";
import { Button } from "@/components/ui/button";
import {
  dateIssues,
  headerIssues,
  limitIssues,
  quoteKey,
  verifiedHeaderDates,
} from "@/domain/regulation-extraction/resolve-extraction";
import type { AdminPrincipal } from "@/features/admin/schemas";
import { applicationScopes } from "@/features/database/schemas";
import {
  FICTIONAL_REGULATION_SAMPLE_FILENAME,
  FICTIONAL_REGULATION_SAMPLE_TEXT,
} from "@/features/regulation-extraction/demo-sample";
import {
  regulationConfirmRequestSchema,
  regulationConfirmResponseSchema,
  regulationDateFields,
  regulationDraftOptionsSchema,
  regulationExtractionPreviewSchema,
  regulationPollutantCodes,
  regulationStatuses,
  regulationUnitCodes,
  type RegulationDateField,
  type RegulationDraftOptions,
  type RegulationExtractionIssue,
  type RegulationExtractionPreview,
} from "@/features/regulation-extraction/schemas";

type ActionRunner = <T>(
  action: (principal: AdminPrincipal) => Promise<T>,
  successMessage?: string,
  onSuccess?: (result: T) => string | void,
  isOperationCurrent?: () => boolean,
) => Promise<void>;

type EditableDate = { value: string; page: string; quote: string };
type EditableHeader = {
  canonicalName: string;
  citationCode: string;
  status: (typeof regulationStatuses)[number];
  summary: string;
  namePage: string;
  nameQuote: string;
} & Record<RegulationDateField, EditableDate>;
type EditableLimit = {
  key: string;
  applicationScope: string;
  pollutantCode: string;
  limitValue: string;
  unitCode: string;
  powerMinKw: string;
  powerMaxKw: string;
  testCycleCode: string;
  validFrom: string;
  validTo: string;
  page: string;
  section: string;
  quote: string;
};

const inputClass =
  "w-full rounded-lg border bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40";
const statusLabels: Record<(typeof regulationStatuses)[number], string> = {
  adopted: "已通过（未生效）",
  effective: "已生效",
  proposed: "草案 / 征求意见",
  superseded: "已被取代",
};
const dateLabels: Record<RegulationDateField, string> = {
  adoptedOn: "通过日期",
  effectiveFrom: "生效日期",
  effectiveTo: "失效日期",
  proposedOn: "提出日期",
};

const text = (value: string | null | undefined) => value ?? "";
const nullable = (value: string) => value.trim() || null;
const numberOrNull = (value: string) =>
  value.trim() === "" ? null : Number(value);

function toHeader(preview: RegulationExtractionPreview): EditableHeader | null {
  const source = preview.regulation;
  if (!source) return null;
  const date = (field: RegulationDateField): EditableDate => {
    const dated = source[field];
    return dated
      ? { page: String(dated.page), quote: dated.quote, value: dated.value }
      : { page: "", quote: "", value: "" };
  };
  return {
    adoptedOn: date("adoptedOn"),
    canonicalName: source.canonicalName,
    citationCode: text(source.citationCode),
    effectiveFrom: date("effectiveFrom"),
    effectiveTo: date("effectiveTo"),
    namePage: String(source.namePage),
    nameQuote: source.nameQuote,
    proposedOn: date("proposedOn"),
    status: source.status,
    summary: "",
  };
}

function toLimits(preview: RegulationExtractionPreview): EditableLimit[] {
  return preview.limits.map((limit, index) => ({
    applicationScope: limit.applicationScope,
    key: `ai-${index}`,
    limitValue: limit.limitValue,
    page: String(limit.page),
    pollutantCode: limit.pollutantCode,
    powerMaxKw: limit.powerMaxKw === null ? "" : String(limit.powerMaxKw),
    powerMinKw: limit.powerMinKw === null ? "" : String(limit.powerMinKw),
    quote: limit.quote,
    section: text(limit.section),
    testCycleCode: text(limit.testCycleCode),
    unitCode: limit.unitCode,
    validFrom: text(limit.validFrom),
    validTo: text(limit.validTo),
  }));
}

function datedOrNull(date: EditableDate) {
  return date.value
    ? { page: Number(date.page), quote: date.quote.trim(), value: date.value }
    : null;
}

function buildRequest(
  preview: RegulationExtractionPreview,
  header: EditableHeader,
  limits: readonly EditableLimit[],
  limitsUnavailable: boolean,
  note: string,
) {
  return regulationConfirmRequestSchema.safeParse({
    limits: limits.map((limit) => ({
      applicationScope: limit.applicationScope,
      limitValue: limit.limitValue.trim(),
      page: Number(limit.page),
      pollutantCode: limit.pollutantCode,
      powerMaxKw: numberOrNull(limit.powerMaxKw),
      powerMinKw: numberOrNull(limit.powerMinKw),
      quote: limit.quote.trim(),
      section: nullable(limit.section),
      testCycleCode: nullable(limit.testCycleCode),
      unitCode: limit.unitCode,
      validFrom: limit.validFrom,
      validTo: nullable(limit.validTo),
    })),
    limitsUnavailable,
    note: nullable(note),
    regulation: {
      adoptedOn: datedOrNull(header.adoptedOn),
      canonicalName: header.canonicalName.trim(),
      citationCode: nullable(header.citationCode),
      effectiveFrom: datedOrNull(header.effectiveFrom),
      effectiveTo: datedOrNull(header.effectiveTo),
      namePage: Number(header.namePage),
      nameQuote: header.nameQuote.trim(),
      proposedOn: datedOrNull(header.proposedOn),
      status: header.status,
      summary: nullable(header.summary),
    },
    selection: preview.selection,
  });
}

function IssueList({
  issues,
}: {
  issues: readonly RegulationExtractionIssue[];
}) {
  if (issues.length === 0) return null;
  return (
    <ul className="space-y-1" aria-label="待核对问题">
      {issues.map((issue, index) => (
        <li
          key={`${issue.code}-${index}`}
          className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200"
        >
          <span className="shrink-0 rounded-full border border-amber-500/60 bg-amber-500/10 px-2 py-0.5 font-mono">
            {issue.code}
          </span>
          <span>{issue.message}</span>
        </li>
      ))}
    </ul>
  );
}

function StatusBadge({ issues }: { issues: number }) {
  return issues === 0 ? (
    <span className="rounded-full border border-emerald-500/60 bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-800 dark:text-emerald-200">
      依据已核对
    </span>
  ) : (
    <span className="rounded-full border border-amber-500/60 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-800 dark:text-amber-200">
      {issues} 项待核对
    </span>
  );
}

export function RegulationDraftPanel({
  busy,
  fdeDemoMode,
  principal,
  request,
  runAction,
}: {
  busy: boolean;
  fdeDemoMode: boolean;
  principal: AdminPrincipal;
  request: AdminJsonRequest;
  runAction: ActionRunner;
}) {
  const [options, setOptions] = useState<RegulationDraftOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [jurisdictionId, setJurisdictionId] = useState("");
  const [dataSourceId, setDataSourceId] = useState("");
  const [preview, setPreview] = useState<RegulationExtractionPreview | null>(
    null,
  );
  const [header, setHeader] = useState<EditableHeader | null>(null);
  const [limits, setLimits] = useState<EditableLimit[]>([]);
  const [limitsUnavailable, setLimitsUnavailable] = useState(false);
  const [note, setNote] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const optionLabel = options
    ? "请选择"
    : optionsError
      ? "加载失败"
      : "正在加载…";

  // A plain read, not runAction: an action reloads the dashboard, and a reload
  // at mount remounts the workspace when the principal changes, in a loop.
  const { email, role } = principal;
  useEffect(() => {
    let current = true;
    request(
      { email, role },
      "/api/admin/regulation-drafts/options",
      { method: "GET" },
      regulationDraftOptionsSchema,
    ).then(
      (parsed) => {
        if (current) setOptions(parsed);
      },
      (error: unknown) => {
        if (current)
          setOptionsError(
            error instanceof Error ? error.message : "请求失败，请刷新页面。",
          );
      },
    );
    return () => {
      current = false;
    };
  }, [email, request, role]);

  // Quotes the server found on their cited page; an edited quote is unverified.
  const verified = useMemo(() => {
    const keys = new Set<string>();
    const source = preview?.regulation;
    if (source?.nameQuoteVerified)
      keys.add(quoteKey(source.namePage, source.nameQuote));
    for (const field of regulationDateFields) {
      const dated = source?.[field];
      if (dated?.quoteVerified) keys.add(quoteKey(dated.page, dated.quote));
    }
    for (const limit of preview?.limits ?? [])
      if (limit.quoteVerified) keys.add(quoteKey(limit.page, limit.quote));
    return keys;
  }, [preview]);
  const isVerified = (page: string | number, quote: string) =>
    verified.has(quoteKey(Number(page), quote.trim()));

  async function extract(file: File) {
    if (!jurisdictionId || !dataSourceId) {
      await runAction(async () => {
        throw new Error("请先选择司法辖区和来源。");
      });
      return;
    }
    const body = new FormData();
    body.set("file", file);
    body.set("jurisdictionId", jurisdictionId);
    body.set("dataSourceId", dataSourceId);
    setPreview(null);
    setHeader(null);
    setLimits([]);
    setLimitsUnavailable(false);
    setNote("");
    await runAction(
      (principal) =>
        request(
          principal,
          "/api/admin/regulation-drafts/extract",
          { body, method: "POST" },
          regulationExtractionPreviewSchema,
        ),
      undefined,
      (parsed) => {
        setPreview(parsed);
        setHeader(toHeader(parsed));
        setLimits(toLimits(parsed));
        return parsed.regulation
          ? `AI 起草了 1 条法规和 ${parsed.limits.length} 条限值；请逐条核对后保存为草稿。尚未写入任何法规。`
          : "AI 没有在文件中找到法规；没有写入任何内容。";
      },
    );
  }

  async function submitFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      await runAction(async () => {
        throw new Error("请选择一份官方文件。");
      });
      return;
    }
    await extract(file);
  }

  function updateLimit(key: string, patch: Partial<EditableLimit>) {
    setLimits((current) =>
      current.map((limit) =>
        limit.key === key ? { ...limit, ...patch } : limit,
      ),
    );
  }

  function updateDate(
    field: RegulationDateField,
    patch: Partial<EditableDate>,
  ) {
    setHeader((current) =>
      current
        ? { ...current, [field]: { ...current[field], ...patch } }
        : current,
    );
  }

  const parsed =
    preview && header
      ? buildRequest(preview, header, limits, limitsUnavailable, note)
      : null;
  const headerChecks = parsed?.success
    ? [
        ...headerIssues(
          parsed.data.regulation,
          isVerified(
            parsed.data.regulation.namePage,
            parsed.data.regulation.nameQuote,
          ),
          parsed.data.limits.length,
        ).filter(
          ({ code }) => code !== "no_limits" || !parsed.data.limitsUnavailable,
        ),
        ...(preview?.regulation?.issues ?? []).filter(({ code }) =>
          code.startsWith("jurisdiction_"),
        ),
      ]
    : [];
  const verifiedDates = parsed?.success
    ? verifiedHeaderDates(parsed.data.regulation, ({ page, quote }) =>
        isVerified(page, quote),
      )
    : new Set<string>();

  async function confirm() {
    if (!preview || !parsed?.success) return;
    await runAction(
      (principal) =>
        request(
          principal,
          `/api/admin/regulation-drafts/batches/${preview.batchId}/confirm`,
          {
            body: JSON.stringify(parsed.data),
            headers: { "content-type": "application/json" },
            method: "POST",
          },
          regulationConfirmResponseSchema,
        ),
      undefined,
      (result) => {
        setPreview(null);
        setHeader(null);
        setLimits([]);
        return result.status === "committed"
          ? `已创建 ${result.createdDrafts} 条法规草稿${result.unresolvedChecks ? `（${result.unresolvedChecks} 项核对未通过，已写入修订原因）` : ""}，等待另一位 reviewer 审核和发布。`
          : "批次被拒绝，没有创建草稿。";
      },
    );
  }

  const blockedReason = !parsed
    ? null
    : parsed.success
      ? null
      : parsed.error.issues
          .slice(0, 2)
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("；");

  return (
    <div
      className="space-y-4 rounded-2xl border bg-card p-5"
      data-testid="regulation-draft"
    >
      <div className="flex items-center gap-2">
        <FileSearch className="size-5 text-primary" aria-hidden="true" />
        <div>
          <h2 className="font-semibold">AI 起草法规 / AI regulation draft</h2>
          <p className="text-xs text-muted-foreground">
            上传一份官方文件，AI
            按页摘录法规名称、日期和限值；服务端核对每段摘录是否在所注页码、数字和日期是否写在摘录里。保存后只是草稿，必须由另一位
            reviewer 审核和发布。
          </p>
        </div>
      </div>

      <form className="space-y-3" onSubmit={submitFile}>
        {optionsError ? (
          <p className="text-xs text-destructive">
            辖区和来源加载失败：{optionsError}
          </p>
        ) : null}
        <label className="block text-xs font-semibold text-muted-foreground">
          司法辖区
          <select
            aria-label="司法辖区"
            className={inputClass}
            disabled={!options}
            required
            value={jurisdictionId}
            onChange={(event) => setJurisdictionId(event.target.value)}
          >
            <option value="">{optionLabel}</option>
            {options?.jurisdictions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
                {option.isDemo ? " · DEMO" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold text-muted-foreground">
          来源（文件所属的来源记录）
          <select
            aria-label="来源"
            className={inputClass}
            disabled={!options}
            required
            value={dataSourceId}
            onChange={(event) => setDataSourceId(event.target.value)}
          >
            <option value="">{optionLabel}</option>
            {options?.sources.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
                {option.isDemo ? " · DEMO" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold text-muted-foreground">
          官方文件（带文字层的 PDF 或 UTF-8 文本，不超过 8 MB、40
          页；页码按上传文件计）
          <input
            ref={fileRef}
            name="file"
            type="file"
            accept=".pdf,.txt,application/pdf,text/plain"
            className={inputClass}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || !options} type="submit" variant="outline">
            AI 起草法规
          </Button>
          {fdeDemoMode ? (
            <Button
              disabled={busy || !options}
              type="button"
              variant="secondary"
              onClick={() =>
                void extract(
                  new File(
                    [FICTIONAL_REGULATION_SAMPLE_TEXT],
                    FICTIONAL_REGULATION_SAMPLE_FILENAME,
                    { type: "text/plain" },
                  ),
                )
              }
            >
              使用虚构示例文件
            </Button>
          ) : null}
        </div>
      </form>

      {preview ? (
        <div className="space-y-3 rounded-xl border bg-muted/30 p-3 text-sm">
          <p className="text-xs text-muted-foreground">
            识别模型：{preview.extractionModel} · 文件：{preview.fileName} · 共{" "}
            {preview.pageCount} 页 · 辖区：{preview.jurisdictionLabel} · 来源：
            {preview.sourceLabel}
          </p>
          {preview.isDemo ? (
            <p className="w-fit rounded-full border border-sky-500/60 bg-sky-500/10 px-2 py-0.5 text-xs font-semibold text-sky-800 dark:text-sky-200">
              虚构演示数据 · DEMO ONLY
            </p>
          ) : null}
          {preview.lowTextPages.length ? (
            <p
              className="rounded-lg border border-amber-500/60 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100"
              data-testid="regulation-low-text-pages"
            >
              第 {preview.lowTextPages.join("、")}{" "}
              页可读文字很少，可能是图片或扫描的表格，AI
              读不到。这些页上的限值不在本草稿里，请打开原文核对。
            </p>
          ) : null}
          {!header ? (
            <p>AI 没有在文件中找到法规，没有可保存的内容。</p>
          ) : (
            <>
              <fieldset
                className="space-y-2 rounded-lg border bg-background p-3"
                data-testid="regulation-header"
              >
                <legend className="flex items-center gap-2 px-1 text-xs font-semibold">
                  法规 · 名称见第 {header.namePage || "?"} 页
                  <StatusBadge issues={headerChecks.length} />
                </legend>
                <IssueList issues={headerChecks} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="text-xs">
                    法规名称
                    <input
                      className={inputClass}
                      value={header.canonicalName}
                      onChange={(event) =>
                        setHeader({
                          ...header,
                          canonicalName: event.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="text-xs">
                    编号
                    <input
                      className={inputClass}
                      value={header.citationCode}
                      onChange={(event) =>
                        setHeader({
                          ...header,
                          citationCode: event.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="text-xs">
                    状态
                    <select
                      aria-label="法规状态"
                      className={inputClass}
                      value={header.status}
                      onChange={(event) =>
                        setHeader({
                          ...header,
                          status: event.target
                            .value as EditableHeader["status"],
                        })
                      }
                    >
                      {regulationStatuses.map((status) => (
                        <option key={status} value={status}>
                          {statusLabels[status]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs">
                    名称所在页码
                    <input
                      className={inputClass}
                      inputMode="numeric"
                      value={header.namePage}
                      onChange={(event) =>
                        setHeader({ ...header, namePage: event.target.value })
                      }
                    />
                  </label>
                </div>
                <label className="block text-xs">
                  名称原文摘录
                  <textarea
                    className={inputClass}
                    rows={2}
                    value={header.nameQuote}
                    onChange={(event) =>
                      setHeader({ ...header, nameQuote: event.target.value })
                    }
                  />
                </label>
                {regulationDateFields.map((field) => {
                  const date = header[field];
                  const dated = datedOrNull(date);
                  const issues =
                    dated && dated.quote
                      ? dateIssues(
                          field,
                          dated,
                          isVerified(date.page, date.quote),
                        )
                      : [];
                  return (
                    <div
                      key={field}
                      className="grid gap-2 rounded-md border p-2 sm:grid-cols-[10rem_5rem_1fr]"
                    >
                      <label className="text-xs">
                        {dateLabels[field]}
                        <input
                          type="date"
                          className={inputClass}
                          value={date.value}
                          onChange={(event) =>
                            updateDate(field, { value: event.target.value })
                          }
                        />
                      </label>
                      <label className="text-xs">
                        页码
                        <input
                          className={inputClass}
                          inputMode="numeric"
                          value={date.page}
                          onChange={(event) =>
                            updateDate(field, { page: event.target.value })
                          }
                        />
                      </label>
                      <label className="text-xs">
                        原文摘录（
                        {date.value ? "必须写明完整日期" : "原文未写明则留空"}）
                        <input
                          className={inputClass}
                          value={date.quote}
                          onChange={(event) =>
                            updateDate(field, { quote: event.target.value })
                          }
                        />
                      </label>
                      <div className="sm:col-span-3">
                        <IssueList issues={issues} />
                      </div>
                    </div>
                  );
                })}
                <label className="block text-xs">
                  摘要（可选，由人填写）
                  <textarea
                    className={inputClass}
                    rows={2}
                    maxLength={2_000}
                    value={header.summary}
                    onChange={(event) =>
                      setHeader({ ...header, summary: event.target.value })
                    }
                  />
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={limitsUnavailable}
                    onChange={(event) =>
                      setLimitsUnavailable(event.target.checked)
                    }
                  />
                  原文没有数值限值（需删除全部限值，并在摘要里说明原因）
                </label>
              </fieldset>

              {limits.map((limit, index) => {
                const quoteVerified = isVerified(limit.page, limit.quote);
                const issues = limitIssues(
                  {
                    applicationScope: limit.applicationScope,
                    limitValue: limit.limitValue.trim(),
                    pollutantCode: limit.pollutantCode,
                    powerMaxKw: numberOrNull(limit.powerMaxKw),
                    powerMinKw: numberOrNull(limit.powerMinKw),
                    quote: limit.quote,
                    unitCode: limit.unitCode,
                    validFrom: nullable(limit.validFrom),
                    validTo: nullable(limit.validTo),
                  },
                  quoteVerified,
                  verifiedDates,
                );
                return (
                  <fieldset
                    key={limit.key}
                    className={`space-y-2 rounded-lg border bg-background p-3 ${issues.length ? "border-amber-500/60" : "border-emerald-500/50"}`}
                    data-testid="regulation-limit-item"
                  >
                    <legend className="flex items-center gap-2 px-1 text-xs font-semibold">
                      限值 {index + 1} · 第 {limit.page || "?"} 页
                      {limit.section ? ` · ${limit.section}` : ""}
                      <StatusBadge issues={issues.length} />
                    </legend>
                    <IssueList issues={issues} />
                    <blockquote className="border-l-2 pl-2 text-xs text-muted-foreground">
                      {limit.quote}
                    </blockquote>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <label className="text-xs">
                        适用范围
                        <select
                          aria-label="适用范围"
                          className={inputClass}
                          value={limit.applicationScope}
                          onChange={(event) =>
                            updateLimit(limit.key, {
                              applicationScope: event.target.value,
                            })
                          }
                        >
                          {!(applicationScopes as readonly string[]).includes(
                            limit.applicationScope,
                          ) ? (
                            <option value={limit.applicationScope}>
                              {limit.applicationScope}（不在允许列表）
                            </option>
                          ) : null}
                          {applicationScopes.map((scope) => (
                            <option key={scope} value={scope}>
                              {scope}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs">
                        污染物
                        <select
                          aria-label="污染物"
                          className={inputClass}
                          value={limit.pollutantCode}
                          onChange={(event) =>
                            updateLimit(limit.key, {
                              pollutantCode: event.target.value,
                            })
                          }
                        >
                          {!(
                            regulationPollutantCodes as readonly string[]
                          ).includes(limit.pollutantCode) ? (
                            <option value={limit.pollutantCode}>
                              {limit.pollutantCode}（不在允许列表）
                            </option>
                          ) : null}
                          {regulationPollutantCodes.map((code) => (
                            <option key={code} value={code}>
                              {code}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs">
                        单位
                        <select
                          aria-label="单位"
                          className={inputClass}
                          value={limit.unitCode}
                          onChange={(event) =>
                            updateLimit(limit.key, {
                              unitCode: event.target.value,
                            })
                          }
                        >
                          {!(regulationUnitCodes as readonly string[]).includes(
                            limit.unitCode,
                          ) ? (
                            <option value={limit.unitCode}>
                              {limit.unitCode}（不在允许列表）
                            </option>
                          ) : null}
                          {regulationUnitCodes.map((code) => (
                            <option key={code} value={code}>
                              {code}
                            </option>
                          ))}
                        </select>
                      </label>
                      {(
                        [
                          ["limitValue", "限值"],
                          ["powerMinKw", "功率下限 kW"],
                          ["powerMaxKw", "功率上限 kW"],
                          ["testCycleCode", "测试循环"],
                          ["page", "页码"],
                          ["section", "表格 / 条款"],
                        ] as const
                      ).map(([field, label]) => (
                        <label key={field} className="text-xs">
                          {label}
                          <input
                            aria-label={label}
                            className={inputClass}
                            value={limit[field]}
                            onChange={(event) =>
                              updateLimit(limit.key, {
                                [field]: event.target.value,
                              })
                            }
                          />
                        </label>
                      ))}
                      <label className="text-xs">
                        适用起始日
                        <input
                          type="date"
                          className={inputClass}
                          value={limit.validFrom}
                          onChange={(event) =>
                            updateLimit(limit.key, {
                              validFrom: event.target.value,
                            })
                          }
                        />
                      </label>
                      <label className="text-xs">
                        适用截止日（可空）
                        <input
                          type="date"
                          className={inputClass}
                          value={limit.validTo}
                          onChange={(event) =>
                            updateLimit(limit.key, {
                              validTo: event.target.value,
                            })
                          }
                        />
                      </label>
                    </div>
                    <label className="block text-xs">
                      原文摘录
                      <textarea
                        className={inputClass}
                        rows={2}
                        value={limit.quote}
                        onChange={(event) =>
                          updateLimit(limit.key, { quote: event.target.value })
                        }
                      />
                    </label>
                    {!quoteVerified ? (
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        摘录或页码与服务端核对过的不同，将记为“未经原文核对”。
                      </p>
                    ) : null}
                    <Button
                      size="sm"
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        setLimits((current) =>
                          current.filter(({ key }) => key !== limit.key),
                        )
                      }
                    >
                      删除此限值
                    </Button>
                  </fieldset>
                );
              })}

              <label className="block text-xs font-semibold text-muted-foreground">
                给审核人的说明（可选）
                <input
                  className={inputClass}
                  maxLength={500}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              {blockedReason ? (
                <p className="text-xs text-destructive" role="alert">
                  还不能保存：{blockedReason}
                </p>
              ) : null}
              <Button
                disabled={busy || !parsed?.success}
                type="button"
                onClick={() => void confirm()}
              >
                保存为法规草稿
              </Button>
              <p className="text-xs text-muted-foreground">
                保存后不会自动审核或发布；请在“发布队列”由另一位 reviewer
                核对原文后发布。
              </p>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
