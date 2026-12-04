# TopicForge

TopicForge is a local-first research workbench. Enter a research setting, available resources and an optional idea. The first research task is a rolling five-year literature review. The workbench shows what was searched, how each study was screened and which findings support each proposed question. The interface and generated documents are in Chinese.

**快速试用**　下载仓库 ZIP 并解压，双击 `index.html`。新案例从「文献调研」开始。以前保存的示例可单独浏览。命令行需要 Node.js 22 或更高版本，无须安装项目依赖。

## 只查一个研究问题

打开工作台的「用一个问题查相近论文」，输入可公开的英文问题，也可在命令行直接运行。无需先填写案例。 结果先显示最多三篇优先核读的论文，题名和已定位的图表均可点击。在「在本次结果中查找」输入题名中的词或 DOI，可筛选整批题录。

~~~sh
node cli.js prior-art "Does evening light exposure change sleep timing?" search-result.json
~~~

问题查询在 PubMed 按几种检索式取回每式最多 12 条题录，合并排序，从最多 12 篇可尝试取得全文的记录中回查具体测量与图表。结果保留检索式、各式命中数、题录顺序和访问范围。图表链接指向原文。开放接口只有摘要时，可打开 PubMed 查看是否另有图注。英文关键词和 Europe PMC 字段检索式仍可用于候选内的查重入口。写入正式报告的引用仍需经过本次调研的筛读与核查。

### 只给最值得读的十篇写导读

检索完成后展开「文献导读 · 前十篇」，或在「用一个问题查相近论文」中打开已保存的查重 JSON。工作台先根据问题词在各篇题名与摘要中的覆盖程度给出检索初排。开放全文可用性不影响这份初排。旧版检索文件也可导入评分，其中缺少的摘要需由评阅者打开题录补读。

1. 点击「导出待评全部论文」，将清单交给学者或 AI。清单含评分尺度。逐篇填写相关性 `relevance`、阅读价值 `reading_value`（各 0–5 整数）及理由 `reason`，可在 `audit` 中注明是谁评的、用了什么材料。
2. 点击「导入评分或前十篇导读」。文件中的问题和所有论文链接须与本次检索逐一对应。工作台按相关性优先、阅读价值其次排序，双同分按原检索顺序。点击「导出前十篇写作清单」，文章不足十篇时采用实际数量。
3. 让评阅者填写清单中的 `brief`，解释研究问题、实际结果、贡献与适用边界，并提供图号或结果段位置。读到正文标记 `full_text`，仅有摘要标记 `abstract`，仅有题录则留 `null`。写完导回同一个入口，再点「保存本次查重」保留导读。第十一名起保留题录，前十篇中资料不足的名额留空。

评分与梗概均由外部评阅者填写。工作台负责排序、对应检索题录和限制写作范围，解析文件后不会自动核实判断与原文是否相符。这个十篇上限仅用于快速导读，正式五年调研仍需处理全部检索记录。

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

## What the release verifies

The public PurpleAir trial retrieved 298 Europe PMC records and 72 Crossref records with the example scope, yielding 343 distinct records. An independent citation check recovered one field study missing from that search. Adding it produced a 344-record review with one full-text card and 343 pending decisions. Both generation commands stopped at that point. This is a reproducible example of detecting a missed study. Index contents and counts can change. [Missed field study](https://doi.org/10.5194/amt-15-3315-2022) · [Study read in full](https://doi.org/10.3390/s22249669)

- Both the browser and CLI validate the same case, scope, five-year window, page counts, dispositions, full-text cards and independent audit record before generating candidates. Subsequent edits invalidate the recorded decision.
- The registered sources are Europe PMC and Crossref. Source overlap, search vocabulary, language and full-text access affect coverage. Registration and a local hash can establish file consistency. A researcher's or agent's judgment, the independence of the review, and the scientific support for a claim still require inspection of the underlying materials.
- The optional reader checks exact excerpts against retrieved paragraphs. A fast public lookup remains available via `lookup` or `prior-art`. Those results are reading leads. Saved historical and synthetic examples have their own, labelled viewing path.
- Performance validation to date covers retrieved pages, screening records and software behavior. Researcher productivity and the scientific quality of doctoral proposals are separate evaluation objectives.

## Privacy, development and license

The workbench has no application server or analytics. Registered public queries and dates go to their respective literature databases. PDF/text handling, evidence files and model calls stay on the host except for requests to fetch open literature. The model adapter calls the chosen port on `127.0.0.1`. Only enter information suitable for publication into public query fields. Keep private case files, legally obtained full text and model outputs outside the public repository.

~~~sh
npm test
npm run build
~~~

Tests use Node’s built-in modules. For the browser test, set `PLAYWRIGHT_CORE` and `CHROME_PATH` to your installed Playwright Core and Chrome/Chromium, then run `node tests/browser.cjs`. The single-file workbench can be used offline to inspect or edit local evidence. Retrieving new pages requires network access.

MIT license for the source code. Literature metadata links back to the original sources. Third-party articles remain subject to their own licenses.
