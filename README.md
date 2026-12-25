# AutoFlow - 网址规则自动填写与点击扩展

面向内网多实例登录与多步骤条件表单场景的 Chrome Manifest V3 自动化扩展。

## 核心功能

1. **多模式网址匹配**：支持通配符（`http://192.168.3.*:8080/login*`）、前缀、精确、正则 4 种规则，配置页内置实时网址匹配测试器。
2. **实时操作录制（Recorder）与元素拾取**：在弹窗一键开启「录制操作」，直接在网页完成填写、下拉选择、勾选和点击，停止后自动生成规则（密码字段自动抽离为敏感变量 `{{password}}`）；也支持单独拾取元素自动生成 CSS 选择器与 XPath。
3. **变量化、动态值与一键复制实例**：支持 `{{username}}`、`{{password}}` 等变量及动态表达式（`{{$date}}`、`{{$time}}`、`{{$timestamp}}`、`{{$rand:6}}`、`{{$host}}`、`{{$query:参数}}`），一键「复制为新实例」即可适配同项目其他内网 IP。
4. **多定位方式与 iframe 支持**：支持 CSS 选择器、**XPath 路径**与按按钮可见文本匹配；内容脚本开启 `all_frames: true` 并递归扫描同源 `iframe`，覆盖嵌套登录框与表单。
5. **顺序步骤、前置条件与重试回退策略**：支持 `input`（兼容 React/Vue 受控组件）、`check`、`select`、`click`、`keypress`、`scroll`、`wait`，每步可配置前置条件、重复次数、失败重试次数及失败策略（停止 / 跳过 / 刷新重试并防死循环）。
6. **防循环保护与团队规则导入导出**：支持同页冷却时间、SPA 路由监听、右下角悬浮状态条一键「暂停本页」、执行日志查看，以及按分组「脱敏导出（清空敏感变量）」或「完整导出」JSON 规则。

## 本地构建与加载

```powershell
# 在 AutoFlow 仓库根目录
npm run icons
npm run build
npm test
```

在 Chrome 打开 `chrome://extensions` → 开启开发者模式 → 「加载已解压的扩展程序」→ 选择本仓库 `extension/` 目录（或在 `ChromePlugins` 中心仓构建后的 `build/AutoFlow/unpacked/`）。
