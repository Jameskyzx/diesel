# 2026-12 复核记录（11 月仍待复核的 20 国）

- 复核日期：2026-12-08
- 起因：2026-12-01 发布后，线上 `/api/countries` 仍有 20 国显示"已过期"（ARE、ATF、BRN、CIV、CMR、DOM、ETH、HND、IDN、ISR、JOR、LKA、MKD、MNE、NIC、PNG、SLV、TGO、UKR、YEM）。原因是 2026-11 复核时它们至少有一条来源打不开或已搬走（[REVERIFICATION-2026-11.md](REVERIFICATION-2026-11.md) 第 5 节）。
- 范围：这 20 国的全部 37 条来源。
- 状态：数据文件已改，未发布。下次正式发布后生效。

## 1. 核对方法

和 2026-11 相同：打开官方地址，按文号、标题、日期和库内说明比对。不绕过人机验证、地区封锁或证书错误。

- 浏览器：负责人电脑上 Claude 桌面应用的内置浏览器（普通浏览器环境，可执行网页脚本）。
- 网页抓取：Claude 的抓取工具。它有时只返回缓存副本、不注明抓取日期；这类结果记为"仅有缓存副本"，不算确认。
- 2026-12-08 负责人决定：打不开的来源本轮不再处理，不请人手动过人机验证。

## 2. 结果

| 结果 | 条数 | 含义 |
| --- | ---: | --- |
| 确认 | 8 | 原文实时打开，文号、标题、内容与库内一致 |
| 确认（地址已搬走） | 1 | 文莱 Road Traffic Regulations：AGC 网站改版，同一文件在新地址，库内地址已更新 |
| 被人机验证拦下 | 6 | Cloudflare 验证页（ARE、DOM、ISR、SLV） |
| 证书无效 | 6 | 证书过期或域名不符（CMR、ETH、PNG、TGO） |
| 打不开 | 10 | 网络连不上（CIV、IDN、JOR、LKA、MKD、MNE、NIC） |
| 已搬走 | 3 | 404，未找到新地址（BRN 交通部宣传册、CIV 标准草案、TGO 公报） |
| 仅有缓存副本 | 2 | LKA 公报 2079/42、PNG RTA 规则目录 |
| 部分可读 | 1 | DOM 2018 年移动源技术法规：文件可打开，未读到决议文号 |
| 合计 | 37 | |

逐条结论见 [evidence/reverification-2026-12.csv](evidence/reverification-2026-12.csv)。

## 3. 数据文件的改动

- 9 条确认的来源：`verifiedAt` 和 `updatedAt` 改为 `2026-12-07T16:00:00.000Z`（北京时间 12-08 零点）。做法与 2026-11 相同，见 `src/server/db/seed/reverification-2026-12.ts`。
- 文莱 `…0620` 地址改为 <https://www.agc.gov.bn/wp-content/uploads/2026/07/CAP-68-RG-1-2022-ED-ROAD-TRAFFIC-REGULATIONS.pdf>。
- 来源全部确认的 4 国（ATF、HND、UKR、YEM）国家核对日期改为同一日期（`scripts/db/ingest-accepted-fixtures.ts` 的 `countrySignoffVerifiedAt`）。
- 法规、限值内容不变。

发布后应为 162 国"已核对"、16 国"待复核"：ARE、BRN、CIV、CMR、DOM、ETH、IDN、ISR、JOR、LKA、MKD、MNE、NIC、PNG、SLV、TGO。约旦的行动计划已确认并带上新日期，但约旦标准目录打不开，国家仍待复核。

## 4. 核对中注意到的情况（未改数据）

- **乌克兰 2027-01-01 起要求 Euro 6。** Law 2739-IV 现行版本（2025-10-24，经 4144-IX 修订）规定 8701 21-29（除 8701 24）、8702、8704、8705 自 2027-01-01 起首次登记须达 Euro 6。库内 Euro V 记录按设计在这一天截止，之后乌克兰返回无数据，直到补上 Euro VI 的完整技术实施依据。
- **法属南部领地。** 《环境法典》L640-1 已由 2026-08-16 第 2026-791 号法律第 56 条修改，2026-08-19 起生效。修改后仍没有车辆排放或空气质量条款，与库内说明一致。
