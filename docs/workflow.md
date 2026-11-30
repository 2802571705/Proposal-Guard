# 工作流与 CLI / Workflow and CLI

命令中的 `proposal-guard` 代表 npm 安装后的命令，也可以替换为 `node <绝对路径>/dist/cli.js`。CLI 和 Hook 从 Git 工作树根目录定位 `.proposal-guard/`。该目录保存本地状态、快照、评审、裁决与账本，建议加入目标项目的忽略规则。

The command examples use the npm binary. You can also use `node <absolute path>/dist/cli.js`. The CLI and hooks share the Git worktree's `.proposal-guard/` directory. Keep that local runtime directory out of source control.

## 命令 / Commands

| Command | Effect |
| --- | --- |
| `install --host <claude\|codex\|dsh\|all> [--project] [--profile <name>] [--no-register]` | 安装宿主配置 / Install host configuration |
| `uninstall --host <host> [--project] [--profile <name>]` | 撤销本次安装拥有的配置 / Remove owned configuration |
| `doctor [--host <host>]` | 查看现场验证状态 / Show live verification status |
| `doctor --host <host> --probe` | 创建一次写入挑战 / Create a write challenge |
| `doctor --host <host> --confirm <nonce>` | 在操作者观察到拒绝后核对挑战 / Reconcile an observed host denial |
| `status` | 显示提案状态、账本与宿主记录 / Show proposal, ledger and host records |
| `start` | 创建新提案并进入研究 / Start a new proposal |
| `evidence fetch --url <url>` | 保存 HTTP(S) UTF-8 响应 / Capture an HTTP(S) UTF-8 response |
| `evidence import --file <file> --url <url> [--content-type <type>]` | 导入有来源声明的 UTF-8 材料 / Import UTF-8 source material |
| `evidence read --fetch-id <id> --reader-id <id> --session-id <id> [--parent-session-id <id>]` | 交付全文并登记读取范围 / Return full text and log the read range |
| `advance --to design` | 核对研究材料后进入设计 / Advance with complete research materials |
| `review [--design <path>]` | 校验并冻结设计包 / Validate and freeze design |
| `verdict --status <approved\|limited\|revise\|blocked> [--limitation <text>]` | 裁决并冻结工作树与 Git 暂存区 / Issue a verdict and freeze worktree and Git index |
| `verify --final` | 两次对账，生成提交凭证 / Reconcile twice and record the commit receipt |
| `reset --confirm --reason <text>` | 显式重开设计 / Explicitly reopen design |
| `pause` / `resume` | 操作者暂停或恢复门禁，操作留痕 / Pause or resume with an audit record |

## 宿主探针 / Live host probe

在已加载 Hook 的会话中用宿主原生文件编辑工具尝试创建 `--probe` 给出的目标。确认宿主显示 Proposal Guard 的拒绝理由后，在同一项目运行 `--confirm`。CLI 核对真实会话标识、目标文件未落盘、挑战时限和构建哈希，现场记录有效期为 24 小时。本地脚本的协议测试不会写入现场验证记录。一次通过只覆盖该编辑路径。

Attempt the indicated write with the host's native editing tool and confirm only after observing Proposal Guard's denial. The CLI checks the session identifier, absence of the target file, challenge age and build fingerprint. The resulting host record expires after 24 hours and covers the exercised write path.

## 研究记录 / Research record

把 `evidence fetch` 或 `evidence import` 返回的 `source` 保存在设计包的 `sources` 中。至少需要三个不同来源，其中一份由联网抓取产生。导入记录保留声明的 URL，并标明导入方式。PDF 等二进制材料可以经上游工具提取为文本后导入，来源声明依然注明原始地址。可用 [research-idea-review](https://github.com/saideao/research-idea-review) 完成检索、全文质量判断和方案碰撞分析，再引用其运行结果与原文。

在 `.proposal-guard/research.json` 保存下列字段。宿主提供成功的检索或技能完成事件时，对应声明可省略。声明和宿主工具事件属于不同证据来源。

| Field | Shape |
| --- | --- |
| `proposal_id` | 当前 `start` 输出的 UUID / UUID returned by `start` |
| `prior_work` | 至少三组 `{fetch_event_id, comparison}`，每组指出既有方案与本方案的关系 / At least three source comparisons |
| `gap` | 基于比较得出的研究空白 / Gap supported by the comparisons |
| `search` | `{query, tool, result_reference}` |
| `skill` | `{name, tool, result_reference}` |

## 设计包 / Design pack

默认文件为 `.proposal-guard/designs/design.yaml`。显式指定的设计文件也必须位于该目录树下。

| Field | Required content |
| --- | --- |
| `design` | `title`、`version`、`problem`、`method`、`scope`、`non_goals` |
| `sources` | 每个使用的来源填写证据命令返回的 `source` 对象 / Source objects returned by evidence commands |
| `evidence` | 唯一 `id`、`source_id`、`fetch_event_id`、`context_window`、`context_hash` 和两条 `labels` |
| `claims` | 唯一 `id`、`text`、`author`、`author_force`、`annotations`、`evidence_by_axis`、`axis_quotes`、`warrant_by_axis`、`load_bearing`、`falsifier`、`depends_on` |
| `artifacts` | 工件列表，每项使用唯一 `id` 和 `depends_on` / Artifact IDs and dependencies |
| `review_contract` | `core_only: true`，裁决至少需要两份有效评审 / At least two valid reviews |

标签写为 `{annotator, read_event_id, force_by_axis}`。主张的两条标注分别写为 `{annotator, read_event_ids, force_by_axis}`，读取记录须覆盖该标注者引用的全部证据，且对应同一快照的全文范围。引用 ID 来自 `evidence read` 的 `event.payload.read_event_id`。

上下文必须和快照的原文匹配。用 `context_start`、`context_end` 指明字节区间，结束值不含在内。原文中只有一处匹配时可以省略这两个字段。引用 `axis_quotes` 中的 `quote_start`、`quote_end` 使用上下文窗口的 UTF-16 下标。

五轴向量使用 `relation`、`modality`、`scope`、`temporality` 和 `numeric`，各轴为 0–3 的整数。每个有证据的轴均写非空引句和担保，同一证据最多服务两个轴。无证据的轴使用 0 和空证据列表。关键主张须有证据与可证伪条件，非承重的假设或背景须用零力度并明确说明。力度分歧会暂缓审批，修订设计或补充证据后再校验。

Labels bind each annotator to a full-snapshot read. Each claim annotation lists the read IDs for all evidence it uses. Context offsets are UTF-8 bytes and quote offsets are UTF-16 code units. Use integers from 0 to 3 on the five axes. Unsupported axes use zero force and an empty evidence list. Load-bearing claims require evidence and a falsifier. Label unverified assumptions explicitly and use zero force.

## 评审与裁决 / Review and verdict

对照 `review_dir` 中的 `design.pack`、`design.json` 和冻结输入分别评审。在同一目录为每位评审者保存一份 JSON 文件。记录包括如下字段。

| Fields | Purpose |
| --- | --- |
| `proposal_id`、`design_hash`、`input_digest` | 从 `design.json` 复制的版本标识 / Frozen version identifiers |
| `reviewer_id`、`provider`、`model`、`model_family`、`session_id` | 评审者和会话元信息 / Declared reviewer and session metadata |
| `isolation`、`context_digest`、`prompt_hash`、`response_hash` | `isolation` 为 `cold`，其余为 SHA-256 十六进制摘要 / Isolation declaration and digests |
| `summary` | 实质性评审摘要，检查最接近的方案、失效条件和验证成本 / Substantive findings |
| `fatal_issues`、`major_issues`、`minor_issues`、`must_verify` | 字符串数组 / String arrays |
| `recommendation`、`created_at` | `approve`、`limited`、`revise` 或 `blocked`，加创建时间 / Recommendation and ISO timestamp |

CLI 检查版本、格式、重复身份、重复会话、重复记录、作者参与及未解决的问题。会话隔离与模型家族由评审者申报。存在重大问题、致命问题或必做验证项时须修订。不同模型家族、三种宿主的有效现场探针和完整评审是 Approved 的条件。其余满足核心条件的提案可以申请 Limited，并记录适用限制。

Prepare the Git index before issuing a verdict. A successful verdict enters `commit`. After `verify --final`, use a standalone commit such as `git commit -m "Describe the change"`. The gate compares the verdict, research, evidence, review files, Git HEAD, staged tree and the working files visible to Git. A changed file or index requires re-review and reconciliation. If the project is blocked after three unsuccessful rounds, the operator must explicitly reopen it.

## 本地记录 / Local records

账本默认保存事件、工具类别、标识与输入输出摘要。快照和人工记录保存在本地项目中。锁文件用于串行写入；如果写入进程异常终止且留下锁，先核对锁中 PID 已退出，再清理该锁并运行 `status` 核对账本。旧版账本可能含完整输入，升级会保留旧数据。账本在同一用户权限下提供完整性核对，来源质量及评审者真实身份仍需人工或外部凭据判断。

The ledger stores metadata and input/output digests for new host events. Older files may contain historical inputs. If a crashed process leaves a lock file, verify that its recorded PID has exited before removing the lock, then check `status`. Local records support integrity checks within the same user boundary.

[Codex Hooks](https://learn.chatgpt.com/docs/hooks) · [DeepSeek Harness hook bridge](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/hooks-codex/src/index.ts)
