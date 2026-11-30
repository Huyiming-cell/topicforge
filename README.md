# TopicForge

**A local-first research-topic workbench for turning an early idea into structured questions, comparison plans, and evidence leads.**

TopicForge is an early alpha. Its default candidate generator uses transparent rules. An optional adapter can call a model service running on the user's own computer. Public literature lookup runs only after the user submits a search query.

Download the repository ZIP, extract it, and open `index.html` to try the workbench offline. The interface is in Chinese. Node.js is needed for the CLI and rebuilding the page.

## Try the browser workbench

Requirements: Node.js 22 or newer. No npm packages are required.

```sh
node build.js
```

Open `index.html` in a browser. Enter a case or select an example, then generate candidates. Open any candidate’s research proposal to read, print or save its editable Word draft. The batch download is a ZIP containing one Word file per candidate. A shorter discussion memo is also available. Two saved examples use synthetic records. The irrigation example links to a published study.

## Try the command line

Generate candidate questions from an example and the included evidence cards:

```sh
node cli.js run examples/air.json run-air
node cli.js select run-air A
node cli.js proposals run-air air-proposals
```

Search Europe PMC for public abstracts, then screen them against an example case:

```sh
node cli.js discover examples/ocr.json run-ocr "optical character recognition AND document"
node cli.js select run-ocr A
```

The output directory must be new. A run stores the input case, evidence snapshot, generated candidates, and a SHA-256 manifest so later changes can be detected.

To screen one topic with explicit comparison terms, run:

```sh
node cli.js prior-art examples/irrigation-topic.json "drip irrigation AND sprinkler irrigation AND water use efficiency" irrigation-report.json
```

The report distinguishes passages describing a comparison from additional reading where both conditions and the outcome appear in the title or abstract. Each lead links back to the paper.

## What it does

- Turns a case description, available resources, constraints, and a researcher-provided seed into structured candidate questions.
- Matches case terms to local evidence cards or a supplied abstract collection.
- Screens retrieved papers for explicit condition A, condition B, and outcome terms, and shows the text and location behind each match.
- Keeps methods, results, abstract text, and figure or table references in separate evidence fields.
- Builds a separate research proposal for each candidate from its question, comparison, resources, evidence and any recorded reading assessment. Exports Word proposals, JSON candidate records and Markdown discussion notes.
- Offers an optional adapter for a model service listening on `127.0.0.1`.

## Evidence and interpretation

Treat generated questions and literature matches as leads for researcher review. Before using an idea in a proposal or study, verify the source paper, study population, comparison, outcome, timing, feasibility, ethics, and relevant local requirements. A keyword match does not establish novelty, causal evidence, or scientific importance.

Literature coverage depends on the search terms and the records available through Europe PMC. Open full text is available only for some records. The condition and outcome screen uses explicit terms and can miss synonyms or wording in another language.

The current validation set contains automated regression tests and a browser smoke test. A measured researcher-productivity pilot and a representative external evaluation remain future work.

## Data and privacy

TopicForge has no application server or analytics service. The browser workbench processes imported cases in the page and saves files only when the user requests an export. A public search sends the text in the public-search field to Europe PMC. A local-model run sends the case and retrieved abstracts to the `127.0.0.1` endpoint selected by the user.

Avoid entering confidential or identifiable information into a public search query. Keep unpublished research notes and participant data in a local, access-controlled environment.

## Development

```sh
npm test
npm run build
```

The test suite uses Node.js built-in modules. The optional browser test in `tests/browser.cjs` also needs Playwright Core and a Chrome or Chromium executable. Set `PLAYWRIGHT_CORE` and `CHROME_PATH` to their installed locations before running it.

The `verification/` directory is intentionally ignored by Git. Use synthetic, shareable fixtures in tests and examples.

## License and source notes

The project is released under the MIT License. Sample literature cards include source titles and links for attribution. Third-party works remain subject to their own rights and terms. The two saved interface examples are synthetic and use reserved `example.org` URLs.

---

# TopicForge（中文）

**本地运行的课题工作台，用于把早期想法整理成研究问题、对照方案和文献线索。**

当前版本属于早期 alpha。默认候选生成器使用可检查的规则。用户也可以连接运行在自己电脑上的模型服务。公开文献检索只会在用户主动提交检索词后运行。

**最快试用**　下载仓库 ZIP，解压后双击 `index.html`。网页可直接离线使用。命令行和重新构建网页需要 Node.js。

## 运行网页工作台

需要 Node.js 22 或更高版本，无需安装 npm 依赖。

```sh
node build.js
```

用浏览器打开 `index.html`，填写条件或选择一个示例，点击「生成候选课题」。点「查看方向 A 的开题报告」可阅读、打印或保存可编辑的 Word 初稿。想一次拿到所有方向，点「下载全部开题报告（每题一份 Word）」，解压后每个文件对应一道题。需要简短组会材料时也可导出导师讨论稿。两份合成示例演示核读流程，滴灌与喷灌示例附有论文原文链接。

## 运行命令行

根据示例和随附资料卡生成候选问题：

```sh
node cli.js run examples/air.json run-air
node cli.js select run-air A
node cli.js proposals run-air air-proposals
```

检索 Europe PMC 公开摘要，再结合示例案例进行筛选：

```sh
node cli.js discover examples/ocr.json run-ocr "optical character recognition AND document"
node cli.js select run-ocr A
```

每次运行都需要指定一个新的输出目录。目录中保存案例输入、资料快照、候选和 SHA-256 文件清单，便于发现运行文件后续发生的变化。

按两组和指标检索时，先看“优先核读”里的比较原句。再看“延伸阅读”中的论文，那里列出的原句能帮你找到两组和指标提到的位置，是否来自同一次实验仍需核实。

## 功能

- 根据案例背景、可用资源、约束和研究者提供的想法生成结构化候选问题。
- 将案例词项与本地资料卡或导入的摘要集合匹配。
- 按条件 A、条件 B 和观察指标筛查公开检索结果，并展示对应原文和位置。
- 分开展示方法、结果、摘要以及图表线索。
- 每题形成一份 Word 开题初稿，包含立题依据、拟解决的问题、研究设计、资源条件、工作安排、结果判读和来源。核读笔记随对应方向进入报告。候选记录和简短讨论稿也可分别保存为 JSON 和 Markdown。
- 可选连接用户本机 `127.0.0.1` 上的模型服务。

## 证据与解释

请把生成的问题和文献匹配结果作为待研究者核对的线索。将想法用于申请书或实验前，应回到原文核实研究对象、对照、结局、时间点、可行性、伦理和本地要求。词项匹配本身不能证明新颖性、因果证据或科学重要性。

文献覆盖取决于检索词及 Europe PMC 可用记录。只有部分记录提供开放全文。两组和结局筛选依赖显式词项，可能漏掉同义表达或其他语言中的表述。

当前验证包括自动回归测试和浏览器冒烟测试。研究者效率的实测试点和有代表性的外部评估仍需后续完成。

## 数据与隐私

TopicForge 不含应用服务器或分析服务。网页工作台在页面内处理导入的案例，只有在用户要求导出时才保存文件。公开检索会把公开检索框中的文字发送给 Europe PMC。本机模型运行会把案例和检索摘要发送到用户指定的 `127.0.0.1` 服务。

公开检索词中请勿填写保密或可识别个人的信息。未发表研究笔记和参与者数据应保存在本地受控环境中。

## 开发

```sh
npm test
npm run build
```

测试使用 Node.js 内置模块。`tests/browser.cjs` 还需要 Playwright Core 和 Chrome 或 Chromium，可通过 `PLAYWRIGHT_CORE` 与 `CHROME_PATH` 指向本机安装位置。

Git 会忽略 `verification/` 目录。测试和示例请使用可公开分享的合成材料。

## 许可与来源

项目采用 MIT 许可证。样例文献卡保留来源标题和链接以便核对。第三方作品仍受其自身权利和许可约束。两份已保存的界面复核记录均为合成数据，并使用保留域名 `example.org`。
