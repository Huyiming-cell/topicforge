# TopicForge 使用手册

第一次使用可以先跟着[首页的演示](../README.md#第一次用先导出一份示例讨论稿)下载一份 Word。以下命令均从项目根目录运行。

## 只查一个研究问题

联网后，在工作台展开「用一个问题查相近论文」，输入可公开的英文问题。也可在项目目录用 Node.js 22+ 运行下列命令。无需先填写案例。结果页展示前十篇导读及最多三篇查重匹配，题名和已定位的图表均可点击。在「在本次结果中查找」输入题名中的词或 DOI，可筛选整批题录。

~~~sh
node cli.js prior-art "Does evening light exposure change sleep timing?" search-result.json
~~~

问题查询在 PubMed 按几种检索式取回每式最多 12 条题录，合并排序，从最多 12 篇可尝试取得全文的记录中回查具体测量与图表。结果保留检索式、各式命中数、题录顺序和访问范围。图表链接指向原文。开放接口只有摘要时，可打开 PubMed 查看是否另有图注。英文关键词和 Europe PMC 字段检索式仍可用于候选内的查重入口。写入正式报告的引用仍需经过本次调研的筛读与核查。

### 检索后自动阅读前十篇

每篇结果显示可取得的发表年份、期刊与通讯作者。期刊取自检索题录或文章首页。通讯作者优先取原文明确标出的署名，多人共同通讯时逐一列出。原文未取得或缺少标记时，按公开 DOI 从 OpenAlex 补查。通讯作者信息供查找团队使用。

按本节的命令启动服务后，在同一台电脑打开 [工作台的文献检索页](http://127.0.0.1:4317/#literature)。输入一个可公开的英文问题，点「查这个问题」。模型根据题名和可得摘要给整批结果评相关性和阅读价值，各 0–5 分。先比相关性，同档按「阅读价值 + 年份分 + 期刊分」排序。总分相同时优先内容阅读价值，再沿用检索顺序。

年份按检索时的日历年计算。当年和上一年加 1.2 分，早 2–3 年加 0.6，早 4–5 年加 0.3，更早或年份未知加 0。期刊分取 OpenAlex 的期刊两年平均被引数乘以 0.025，四舍五入到百分位，上限 0.25，缺失加 0。界面逐篇显示加分。模型评分不可用时，先按检索词匹配度排序，仅在匹配度相同时比较加分，再比较数据库名次。保存检索时一并保存当次指标和基准年。旧版归档仍按保存时的规则打开。

工作台自动为前十写中文导读，用三段说明这项研究发现了什么、与问题有什么关系，以及能从证据推出多远。候选卡里的公开查重也使用这条流程。

**首次启动**需要 Node.js 22 或更高版本和一个可用的模型服务。下载并解压项目，在含有 `package.json` 的目录打开终端。以下是 PowerShell 示例。

- 已在本机 Claude 的用户设置中配置 Anthropic 兼容服务、API 凭据和模型名时，执行 `npm start -- --claude-profile`。此选项读取本机 `~/.claude/settings.json` 中同一配置的服务地址和凭据，支持用 `TOPICFORGE_MODEL` 指定该服务已提供的模型。
- 对于提供聊天补全接口的本机模型，按下面的方式启动，把模型名换成该服务实际加载的名称。使用自己的 HTTPS 兼容服务时，通过环境变量 `TOPICFORGE_API_KEY` 提供该服务的密钥。

~~~powershell
$env:TOPICFORGE_BASE_URL = 'http://127.0.0.1:8080/v1'
$env:TOPICFORGE_MODEL = 'YOUR_MODEL'
npm start
~~~

服务只在本机监听。公开问题和论文材料会提交给配置的模型服务，远程模型按提供方规则计费。每篇导读附可核查的原文摘句与位置，正文片段和摘要分开标示。仅有题录的名额显示缺少材料。单篇失败可重试，点击「保存本次查重」可保存已经写好的导读。重新打开保存的批次会恢复已有导读。模型整批评分失败时会提示并采用词项初排。单独打开静态 HTML 可看原文摘读和已保存导读；生成新中文导读请从本机服务进入。

「手动评阅」仍支持导出全部题录、导入外部学者评分和对应的前十篇导读。快速阅读的十篇上限独立于正式五年调研的全记录筛读。命令行的 `prior-art`、`lookup` 也会在相同的模型配置下生成导读。希望命令行使用上述 Claude 配置时设置 `TOPICFORGE_USE_CLAUDE_PROFILE=1`。

## 从输入到候选

1. **登记范围。** 写明研究对象、平台、条件和想法，再登记截止日、纳排标准及可公开的检索词。分别覆盖对象、平台、应用情境及其交叉，补入别名。按学科写明语言、文献类型等范围限制。每个库每行一条检索式。Europe PMC 支持其检索语法，Crossref 使用书目文本匹配或精确的 `doi:10.…`。
2. **取完登记路径。** 工作台查询 Europe PMC 和 Crossref 的所有结果页，对齐每条路径的命中数，按 DOI、PMID 等标识合并。无摘要的题录也进入筛读。网页可导出进度，随后在网页或命令行恢复。命令行每完成一页自动保存。
3. **逐篇筛读。** 每条去重记录都要有去向。明确符合预设排除标准的研究记录理由。相关或仍有疑问的研究查全文。纳入卡保存研究对象、实际比较、终点、结果、限制、全文来源和原文位置。可使用本机模型批量筛读，也可在工作台录入由研究者或其他 AI 核读的材料。全文缺失、模型无法处理或证据摘录核对失败的记录继续待处理。
4. **独立查漏并交付综述。** 让另一名研究者或 AI 从案例输入另拟检索词，通过已知相关论文及前后向引文核对覆盖，逐项复核决定选题的主张。可实跑补查，并将新检索路径加入新版本。记录最接近的工作、相反结果、漏项的处置和停止理由，下载调研报告。还有漏项时继续查阅。
5. **构题。** 仅在全部登记检索完成、所有记录处理完、纳入研究有完整阅读卡、独立查漏登记完成且版本一致后，各入口才允许构题。默认规则从经复核的实际比较提出独立复核问题，也可用本机模型生成不同问题。完成调研后允许产生零个方向。每题可导出一份讨论用 Word 初稿。博士开题仍需针对所选方向完成创新性、方法与资源评审，经修订后复审。

案例的可选字段 `outcomeAccess` 表示主要观察量所需数据的状况。工作台提供相同选项。`available` 表示已有数据或已确认能取得，`unconfirmed` 会把数据获取列入候选的待确认条件，`unavailable` 会暂停围绕该结局的构题和导出。旧案例仍可按原格式读取。对旧案例的中文自由描述，程序只能识别少数直接写明“缺哪个指标且无法补采”的表达，以及同时禁止观察记录和计数的情形。可能借助历史资料、合作者或后续补测取得数据时仍可构题。数据判断以所选状态为准。

## 命令行试用

用公开空气传感器案例运行检索。示例固定了截止日以便重现，用于新调研时可更新范围文件。结果页来自实时数据库，重复检索时命中数可能变化。

~~~sh
node cli.js review-init examples/air.json examples/air-review-scope.json air-review.json
node cli.js review-fetch air-review.json
node cli.js review-report air-review.json progress.md
~~~

在工作台点「恢复调研进度」打开 `air-review.json` 可以查看范围、筛读记录和剩余工作。即使两个数据库均取完全部页，尚有研究待判时仍会停在文献调研。

网络中断后可再次执行 `review-fetch`。若数据库计数已变或游标过期，用新文件按原范围重新登记检索，保留两次结果以核对差异。强制结束进程后如有残留的 `.lock` 文件，先确认其中记录的进程和其他写入者均已停止，再移除该锁文件恢复。

### AI 批量筛读

使用支持兼容聊天接口和 JSON 响应的本机模型服务。替换下方模型名、端口和可选全文目录。命令行逐条保存筛读进度。

~~~sh
node cli.js review-read air-review.json YOUR_MODEL 8080
node cli.js review-retry air-review.json
node cli.js review-read air-review.json YOUR_MODEL 8080 ./fulltexts
~~~

程序优先读取指定目录中以记录编号命名的合法 UTF-8 全文（如 `R-….txt`），或用 PMCID 向 Europe PMC 获取开放全文。使用本地文件时，请在开头保留真实题名、DOI 或 PMID。模型产生的纳入卡记录段落号和可逐字回查的摘录。没有本机服务时，可以用 `review-decide REVIEW.json RECORD_ID DECISION.json` 录入独立完成的筛读结果。纳入决定的字段为 `status: "include"`、`reason`、`fulltext`、`locator`、`model`（研究对象）、`comparison`、`outcome`、`finding`、`limitations`。排除项记录 `status: "exclude"` 和满足纳排标准的具体理由。

### 添加独立查漏的证据

另拟的 `supplement.json` 记录核查者标识 `reviewer`、补充路线数组 `routes`（每项含 `source` 和 `query`），可附查引得到的 `knownDois`。例如从近邻论文的参考文献找到一篇研究后，用 DOI 做已知文献找回测试。按主题改写的同义词检索和已知文献检查回答不同的问题。

~~~sh
node cli.js review-challenge air-review.json examples/air-review-challenge.json check.json
node cli.js review-extend air-review.json check.json air-review-v2.json
node cli.js review-fetch air-review-v2.json
~~~

查漏包列出与原库的重叠、新发现及已知论文的找回情况。扩展保留原文件，新版继承原检索和既有筛读，追加检索及新结果需要处理。类型、语言或研究问题等实质范围发生变化时，用新的范围文件重新登记。查漏发现的五年窗口以前的直接先例可在 `nearest` 中列出其出处与影响。

在全部筛读完成后，使用工作台「独立查漏与调研结论」填写核查记录，或先运行 `node cli.js review-audit-draft air-review-v2.json audit.json` 创建带证据版本的空表，交给独立核查者填写。增补研究或修改阅读结论后，需要重新出表核查。审查文件包含 `reviewer`、`method`、`findings`、`conclusion`、`stateOfField`、`nearest`、`conflicts`、`checkedIds`（已独立核对的记录编号）和 `unresolved`（未处理漏项数）。可设 `topicDisposition: "no_topics"` 结束本轮。

~~~sh
node cli.js review-seal air-review-v2.json audit.json
node cli.js review-report air-review-v2.json review.md
node cli.js run examples/air.json run-air air-review-v2.json
node cli.js select run-air A
node cli.js proposals run-air air-proposals
~~~

`select` 和 `proposals` 用于有候选的运行。也可用 `node cli.js model examples/air.json air-review-v2.json model-run YOUR_MODEL 8080` 从已复核材料构题。输出目录和新报告文件需要使用新名称。每次构题保存案例、证据、候选和 SHA-256 文件清单。查看全部命令可运行 `node cli.js --help`。

### 批量撰写与复审博士开题报告

在工作台的真实案例中展开「批量撰写与复审博士开题报告」，保存候选文件，或直接使用 CLI 的运行目录。启动兼容聊天接口、支持 JSON 输出的本机模型服务。分别填写撰写和评审角色的模型名。同一服务可以提供两个模型，也可以让一个模型分会话扮演两个角色。

~~~sh
node cli.js proposals-reviewed run-air reports WRITER_MODEL REVIEWER_MODEL 8080
node cli.js proposals-reviewed TopicForge-候选.json selected-reports WRITER_MODEL REVIEWER_MODEL 8080 A,C
~~~

命令核验案例的五年调研版本，按题分批考察全部已纳入的全文阅读卡，并保留各题的直接引用。每一题依次经过起草、单独一轮 AI 评审、返修和复审。正文涉及先例的论述关联阅读卡编号、段落引证和原文定位。程序检查摘录是否存在于对应阅读卡，主张与论文之间的科学关系由评审判断。全文卡或报告超过模型窗口时，须更换支持该长度的模型或检查服务设置。

每个方向有自己的 Word 文件、分题证据、前后稿和两轮评语。批次目录的 `batch.json` 列出本轮所选方向和逐题结果。所有复审维度均获 AI 认可的文件标为「AI复审稿」，有未解决意见的文件标为「待修订」，失败的方向保存已完成的步骤。存在待修订或失败的方向时，命令退出码为 1，可指定这些方向并换新目录重跑。AI 意见供开题讨论，正式评定由使用单位决定。

## 邀请一位朋友独立试用

托管者可启动单独的限额试用服务。Node.js 监听本机 4328（参与者入口）和 4329（仅本机结果页）。用 HTTPS 隧道只转发 4328，并设置环境变量 `TOPICFORGE_TRIAL_ORIGIN` 为隧道的 HTTPS 来源（不带末尾斜杠），`TOPICFORGE_TRIAL_DIR` 为仓库以外的私有记录目录。使用前述模型配置，运行 `node trial-host.js serve`，使用 Claude 配置则加 `--claude-profile`。在相同环境运行 `node trial-host.js invite`，把完整链接私发给一位测试者。新邀请默认限一个浏览器、有效期 48 小时。浏览器点击同意后才占名额。多人共用邀请时，各浏览器的试用记录分开，整条邀请共享 60 次模型请求。试用时保持主机和隧道在线。

朋友先看到说明并同意，随后能直接在浏览器使用工作台。邀请人访问本机 `http://127.0.0.1:4329/` 查看步骤、时间和错误类别。研究内容默认留在浏览器中。朋友可点「分享我的案例和现有结果」预览、删改，再点「确认发给邀请人」。这会发送框里的案例、已登记的范围和题录数、当前查论文结果的前十篇及已有导读、候选和当前打开的文稿。可以在任意阶段分享。邀请人按浏览器展开「查看分享内容」即可阅读。导出事件只说明发起下载。关闭页面可能没有结束记录。受邀网页支持检索、AI 导读、调研登记、构题和导出开题讨论草稿。批量 AI 撰写与复审仍使用前述命令行。普通本机与离线工作台均不启用试用记录。

## 验证记录

在公开的 PurpleAir 案例中，Europe PMC 返回 298 条记录，Crossref 返回 72 条，合并后有 343 条。独立查漏找回了一篇现场研究，补查后共有 344 条。完成 1 张全文阅读卡时，仍有 343 条待判，规则和模型两个构题入口都暂停。这个案例验证了查漏与暂停机制。关于研究者能节约多少时间、产出的课题质量如何，目前仍在试用中。[补查找回的研究](https://doi.org/10.5194/amt-15-3315-2022) · [完成全文筛读的研究](https://doi.org/10.3390/s22249669)

## 数据去向与开发

普通离线工作台不记录试用行为。在线检索会把公开检索式发送到对应文献库，也会使用公开论文标识补查全文与题录。AI 导读把问题和论文材料发送给使用者配置的模型服务。正式批量筛读和报告复审连接本机兼容接口，后续数据去向取决于该服务的配置。受邀试用会在参与者同意后记录步骤和时间，详情见上节。请将私有案例、取得的全文和模型输出保存在公开仓库以外。

运行测试与重建单文件工作台：

~~~sh
npm test
npm run build
~~~

测试使用 Node.js 内置模块。若要运行浏览器测试，设置 `PLAYWRIGHT_CORE` 与 `CHROME_PATH` 指向已安装的 Playwright Core 和 Chrome 或 Chromium，然后运行 `node tests/browser.cjs`。源码采用 [MIT 许可证](../LICENSE)。第三方论文沿用各自的许可。
