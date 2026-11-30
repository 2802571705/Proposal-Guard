# Section contracts

## 1. 摘要与结论
- Purpose: 用一段话说清问题、办法、证据与边界。
- Target words: 260
- Must include: 设计阶段门禁；主张与证据的力度关系；成对反事实审计；跨宿主；依赖失效；三类宿主；可检验的失败线。
- Must avoid: 空泛的「提升效率」「智能体时代」；未经验证的通过率；把门禁说成科学真实性验证。
- Evidence / citation needs: 只引用后文编号 S1–S17。
- Link to previous: 开篇。
- Link to next: 问题与空白。

## 2. 问题与空白
- Purpose: 说明现有门禁检查流程，没有检查主张与证据的力度关系，也没有检查评审是否对证据变化作出反应。
- Target words: 800
- Must include: citation laundering；ForceBench 的 47.2% 与 24.5%；EvidenceFlip 的 0.213–0.488；P10 的绑定对象；P07 的构建与评审同源；P28 的字段建议；gate-oriented-sdd 与 specgate-cli 的流程门禁；三类宿主差异。
- Must avoid: 把问题归因于模型能力不足；声称所有方案都不可靠；把引用存在等同于引用支持。
- Evidence / citation needs: S1–S14。
- Link to previous: 从摘要的边界展开。
- Link to next: 既有方案为什么不够。

## 3. 既有方案与可复用基础
- Purpose: 证明设计基于现有开源实现与论文，不凭空设计。
- Target words: 1100
- Must include: Claude Code 原生 hook；Codex hooks.json 与插件清单；DSH 桥接包与事件；stop-that-shit 的统一事件；harness-hooks 的安装合并；gate-oriented-sdd 的审查收据与规则哈希；specgate-cli 的冻结验收工具；P10 的过程证据；P07 的宿主闸门与 agent 评审；P28 的 change contract；EvidenceFlip 与 ForceBench 的测量；ftl-reasons 的失效传播；researchwrite 与 idea-review 的角色。
- Must avoid: 把参考项目说成直接可用；把未读到的官方文档当作已验证；把哈希门禁说成本设计的创新。
- Evidence / citation needs: 每个项目给出仓库、文档或论文链接与本地证据路径。
- Link to previous: 接问题。
- Link to next: 设计目标。

## 4. 设计目标与非目标
- Purpose: 固定成功标准与边界。
- Target words: 520
- Must include: 七个目标；四个强制动作；三类宿主；可核对；幂等安装；可卸载；失败可恢复；非目标四条。
- Must avoid: 声称验证科学真实性；声称防止恶意伪造；声称覆盖全部宿主版本。
- Evidence / citation needs: 无。
- Link to previous: 从缺口推出目标。
- Link to next: 总体架构。

## 5. 总体架构
- Purpose: 给出组件、数据流与项目目录。
- Target words: 1100
- Must include: 核心控制器；事件归一化；设计包；力度校准器；变体生成器；成对审计器；阶段状态机；证据账本；依赖图；宿主适配器；安装器；CLI；项目目录 `.proposal-guard/`。
- Must avoid: 只画图不解释数据流；把控制器写成提示词集合。
- Evidence / citation needs: DSH 事件签名与 Claude/Codex 输入输出。
- Link to previous: 接目标。
- Link to next: 事件模型。

## 6. 统一事件模型
- Purpose: 定义 GateEvent v1 的字段、事件类型、去重与决策。
- Target words: 850
- Must include: 事件类型；字段表；去重键；内容哈希；工具分类；技能识别；时间与工作目录；allow、deny、ask、context、stop 五种决策。
- Must avoid: 依赖某个宿主的私有字段；把自然语言当作结构化数据。
- Evidence / citation needs: S1–S3 的输入字段差异。
- Link to previous: 架构中的归一化层。
- Link to next: 设计包。

## 7. 设计包与主张模型
- Purpose: 定义可检查的设计包格式与主张、证据、担保、证伪条件。
- Target words: 1000
- Must include: YAML 示例；claim 字段；evidence 字段；warrant；falsifier；artifact；source 引用；`D<hash>` 与 `E<n>` 的引用规则。
- Must avoid: 让模型自由填写无法核对的长文本；把主张数量当作质量。
- Evidence / citation needs: P28 的 change contract 字段；ForceBench 的五轴。
- Link to previous: 事件如何进入设计包。
- Link to next: 力度校准。

## 8. 证据力度校准
- Purpose: 定义五轴力度层级、比较规则与阻断条件。
- Target words: 1000
- Must include: relation、modality、scope、temporality、numeric 五轴；0–3 级；author_force 与两条独立 annotations；每条 evidence 的两条 labels；每轴取两条标签较小值；hard_violation 与 soft_violation 的判定；预注册总体合格版误拒不超过 20%；加权 kappa 低于 0.6 时停止 P2、标 limited、返回 P0 修订轴定义，不合并三轴；示例；校准器输出；无法判定时的 ask。
- Must avoid: 把校准说成事实核查；让评审模型替代确定性比较；用 max 聚合掩盖标注分歧。
- Evidence / citation needs: S11 的 47.2% 与 24.5%；S10 的敏感性结果。
- Link to previous: 设计包中的 author_force、annotations 与 evidence labels。
- Link to next: 反事实审计。

## 9. 反事实敏感性审计
- Purpose: 定义变体类型、生成规则、盲化、成对判断、敏感性与稳定性指标。
- Target words: 1100
- Must include: substitute、surface、delete、irrelevant、force_raise 五类变体；同一来源真实段落；随机顺序；评审判断支持、不足、反驳与是否像人工构造；Δinc、Δart、Δdel、valid_acceptance 四项主指标；evidence_responsiveness 只报告区间；detection_rate 只作诊断、不设 0.30 通过线；恒定拒绝与恒定接受只作无效标记；P1 40 条主张×四版×两条件=320 次、P2 20 份简报×2 版×3 条件=120 次；报告 bootstrap 区间与最小可检测效应；不设效能通过线；失败后的处理。
- Must avoid: 伪造来源；让评审看到变体标签；把审计当作科学真实验证。
- Evidence / citation needs: S10 的 0.213–0.488 与 1.000；S12 的标签偏置。
- Link to previous: 力度校准之后的第二层。
- Link to next: 状态机。

## 10. 阶段状态机与准入条件
- Purpose: 定义阶段、转移条件、阻塞动作与恢复。
- Target words: 1100
- Must include: idle、research、design、audit、review、commit、approved、blocked；进入与退出条件；研究阶段的最低证据；设计包校验；审计阈值；审查通过条件；`turn.stop` 的阻断逻辑；最多三轮。
- Must avoid: 允许跳阶段；把状态放在模型上下文中；把所有任务都强制。
- Evidence / citation needs: idea-review 的产物结构与审查步骤。
- Link to previous: 审计结果如何改变阶段。
- Link to next: 证据账本。

## 11. 证据账本与版本绑定
- Purpose: 说明如何把工具事件变成可核对证据，并把审查绑定到设计版本。
- Target words: 850
- Must include: 追加式 JSONL；字段；哈希链；工具事件编号；来源编号；设计哈希；审查文件清单与哈希；无效证据的判定；账本校验命令。
- Must avoid: 把工具成功等同于结论正确；允许模型自填证据编号；声称账本不可篡改。
- Evidence / citation needs: PostToolUse 与 tools/post-execute 的可得字段。
- Link to previous: 状态机读取账本。
- Link to next: 宿主适配器。

## 12. 宿主适配器
- Purpose: 逐个说明 Claude Code、Codex、DSH 的事件映射、阻塞能力与限制。
- Target words: 1500
- Must include: Claude 的 settings.json 结构、UserPromptSubmit、PreToolUse、PostToolUse、Stop；Codex 的 hooks.json、插件清单、信任哈希；DSH 的 profile bundles、agent/pre-step、tools/pre-execute、tools/post-execute、agent/turn-stopping、steer；统一决策映射表。
- Must avoid: 把 Codex 写成 hooks.toml；把 DSH 当作只有提示词注入；隐去不支持的宿主事件。
- Evidence / citation needs: S1–S3 的官方文档链接、本机配置文件路径、源码行号。
- Link to previous: 账本中的事件来自适配器。
- Link to next: 安装器。

## 13. 安装器与配置合并
- Purpose: 说明安装、卸载、幂等、冲突处理与信任步骤。
- Target words: 900
- Must include: `proposal-guard install --host claude|codex|dsh|all`；写入路径；合并策略；备份；卸载；`doctor` 检查；Codex 的 `/hooks` 信任；DSH 重启提示；Windows 路径与命令转义。
- Must avoid: 覆盖用户同名的其他 hook；把安装成功等同于门禁生效。
- Evidence / citation needs: S5 的合并策略、S2 的信任哈希、S3 的 bundles。
- Link to previous: 适配器的配置文件。
- Link to next: 触发与范围。

## 14. 审查协议与失败回退
- Purpose: 说明如何调用 nature-skills 与 idea-review，如何判定通过，失败如何回退。
- Target words: 1400
- Must include: researchwrite 的 compose 模式与 foundation 文件；idea-review 的 init、search、screen、fetch、notes、landscape、seeds、proposals、review、chair、report；两份评审的来源；`subagent` 代评的合规写法；R1–R9 裁决规则；失败回 design 的具体动作；依赖失效与 stale 标记；最多回退轮数；design hash 重新绑定。
- Must avoid: 把 idea-review 的综合评审当作打分；伪造第二份评审；跳过全文阅读；声称能恢复代码执行状态。
- Evidence / citation needs: S16、S17 与 S10–S15。
- Link to previous: 审查是状态机中的一个阶段。
- Link to next: 测试。

## 15. 验证与测试
- Purpose: 说明如何证明实现与设计主张成立。
- Target words: 1300
- Must include: 单元测试；集成测试；三类宿主的真实配置安装；doctor --probe 的 session_id/nonce 回传与 hook_verified 绑定；负向测试；P0 40 条证据单元、P1 40 条主张×四版×两条件=320 次、P2 20 份简报×2 版×3 条件=120 次；Δinc、Δart、Δdel、valid_acceptance；报告 bootstrap 区间与最小可检测效应，不设效能通过线；跨宿主各 10 条已知路径注入；12 次 stale；20 个未记录变化；Windows 路径测试；测试命令与预期输出。
- Must avoid: 使用 mock 冒充宿主；只测纯函数不测配置写入；用构造数据代替全部验证。
- Evidence / citation needs: 无。
- Link to previous: 审查协议之后。
- Link to next: 限制与风险。

## 16. 限制、风险与结论
- Purpose: 诚实说明不能保证的事情，并收束到交付物。
- Target words: 700
- Must include: 语义真实性；恶意伪造；评审偏差；变体生成的可察觉性；跨版本漂移；隐私与凭据；成本；误拒；对科研评审的替代边界；交付物清单；首个可验证实验。
- Must avoid: 过度承诺；把限制写成免责声明；重复摘要。
- Evidence / citation needs: S10–S15 的局限。
- Link to previous: 测试能证明与不能证明的范围。
- Link to next: 无。
