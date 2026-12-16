# dsh-session-delete-plus

[中文](#中文) | [English](#english)

## 预览 / Preview

![删除会话 / Delete Session](docs/images/delete-session.png)

![删除全部会话 / Delete All Sessions](docs/images/delete-all-sessions.png)

## 中文

给 DSH（DeepSeek Harness）侧边栏加上"**删除会话**"：一键把一个会话的本地记录彻底删掉，另附工作区级的"归档全部 / 删除全部"批量操作。

### 功能

| 菜单位置 | 菜单项 | 作用 |
|---|---|---|
| 会话行 `…` 菜单 / 右键菜单 | **删除会话** | 永久删除该会话的全部本地记录（含日志文件），不可恢复 |
| 工作区行 `…` 菜单 | **归档全部会话** | 一键隐藏该工作区的所有会话，记录保留 |
| 工作区行 `…` 菜单 | **删除全部会话** | 清空该工作区的所有会话（含已归档） |

菜单文案自动跟随 GUI 语言（中文 / 英文）。

### 删除时会发生什么

1. 弹出红色确认框，写明要删的是哪个会话（批量操作会写明数量）；
2. 删除该会话在 `~/.dsh/sessions/` 下的本地文件（在受限沙箱内执行，只碰这个会话自己的目录）；
3. 同步清理它在系统账目和缓存里的残留；
4. 会话立刻从侧边栏消失，重启 DSH 后也不会回来。

**注意两点：**

- 删的是本地记录，**不可恢复**；重要对话请先自己留好内容。
- 本进程里打开过的会话可以直接删，不用先重启 DSH。正在运行任务的会话会被**强制终止**后删除（没有优雅收尾，未写完的输出可能丢失）；删除当前正在查看的会话会断掉当前窗口（相当于关掉正在用的对话）。

### 安装

#### 从 npm 安装（推荐）

在 DSH 的插件管理里安装 `dsh-session-delete-plus`，或命令行：

```bash
dsh plugin --profile <你的profile名> add dsh-session-delete-plus
```

装完刷新页面即可使用（新装的宿主半在重启 DSH 后加载最稳妥）。

#### 从源码安装

想改代码或装未发布版本时用这个。先克隆并打包：

```bash
git clone https://github.com/0-atom/dsh-session-delete-plus.git
cd dsh-session-delete-plus
npm pack          # 生成 dsh-session-delete-plus-0.1.1.tgz（版本号随 package.json）
```

再把本地 tarball 装进目标 profile（包内 `cordis.patch.yml` 随层自动挂载，无需手动编辑）：

```bash
dsh plugin --profile <你的profile名> add ./dsh-session-delete-plus-0.1.1.tgz
```

不用 `dsh plugin` 时的手动兜底：把 tarball 装进 profile 目录，再自己加挂载行。

```bash
cd ~/.dsh/profiles/<你的profile名>
pnpm add <tarball 路径>   # 用绝对路径；Windows 形如 C:\path\to\dsh-session-delete-plus-0.1.1.tgz
```

在该 profile 的 `cordis.patch.yml` 追加：

```yaml
- insert:
    - id: dsh-session-delete-plus
      name: dsh-session-delete-plus
```

重启 DSH 生效。

### 兼容性

- DSH `0.1.0-rc.6`、`0.2.x` 与 `0.3.x`（在 0.2.2-rc.5、0.3.0-rc.2 实测通过）
- Windows / Linux（删除命令按平台自动选择）

### 说明

- 侧边栏这个菜单官方暂未开放扩展点，插件采用 DOM 注入实现。若未来大版本调整侧栏结构导致菜单注入不上，仅是菜单项缺失，不影响 DSH 其他功能。
- 本项目参考了 [dsh-session-delete](https://github.com/vtxf/dsh-session-delete)。

## English

Adds **Delete Session** to the DSH (DeepSeek Harness) sidebar: wipe a session's local records in one click, plus workspace-level **Archive All / Delete All** bulk actions.

### Features

| Menu location | Item | Effect |
|---|---|---|
| Session row `…` menu / right-click menu | **Delete Session** | Permanently deletes all local records of the session (log files included); irreversible |
| Workspace row `…` menu | **Archive All Sessions** | Hides every session in the workspace in one click; records are kept |
| Workspace row `…` menu | **Delete All Sessions** | Wipes every session in the workspace (archived ones included) |

Menu labels follow the GUI language automatically (Chinese / English).

### What happens when you delete

1. A red confirmation dialog spells out which session is being deleted (bulk actions show the count);
2. The session's local files under `~/.dsh/sessions/` are removed (run inside a restricted sandbox that only touches that session's own directory);
3. Its leftovers in the system ledger and caches are cleaned up in sync;
4. The session vanishes from the sidebar immediately and does not come back after restarting DSH.

**Two things to note:**

- This deletes local records and is **irreversible**; save any important conversation content yourself first.
- Sessions opened in this process can be deleted directly, no DSH restart needed. A session running a task is **force-terminated** before deletion (no graceful shutdown, so unwritten output may be lost); deleting the session you are currently viewing disconnects the current window (like closing the conversation you are using).

### Installation

#### From npm (recommended)

Install `dsh-session-delete-plus` from DSH's plugin manager, or via the CLI:

```bash
dsh plugin --profile <your-profile> add dsh-session-delete-plus
```

Refresh the page after installing (restarting DSH is the safest way to load the newly installed host half).

#### From source

Use this if you want to modify the code or install an unpublished version. Clone and pack first:

```bash
git clone https://github.com/0-atom/dsh-session-delete-plus.git
cd dsh-session-delete-plus
npm pack          # produces dsh-session-delete-plus-0.1.1.tgz (version follows package.json)
```

Then install the local tarball into the target profile (the bundled `cordis.patch.yml` is mounted automatically with the layer, no manual editing):

```bash
dsh plugin --profile <your-profile> add ./dsh-session-delete-plus-0.1.1.tgz
```

Manual fallback (without `dsh plugin`): install the tarball into the profile directory, then add the mount row yourself.

```bash
cd ~/.dsh/profiles/<your-profile>
pnpm add <path-to-tarball>   # use an absolute path, e.g. /path/to/dsh-session-delete-plus-0.1.1.tgz
```

Append to that profile's `cordis.patch.yml`:

```yaml
- insert:
    - id: dsh-session-delete-plus
      name: dsh-session-delete-plus
```

Restart DSH to take effect.

### Compatibility

- DSH `0.1.0-rc.6`, `0.2.x`, and `0.3.x` (tested on 0.2.2-rc.5 and 0.3.0-rc.2)
- Windows / Linux (the removal command is chosen automatically per platform)

### Notes

- The official sidebar menu exposes no extension point yet, so the plugin injects via the DOM. If a future major version reshapes the sidebar and the menu can no longer be injected, only the menu items go missing — the rest of DSH is unaffected.
- This project references [dsh-session-delete](https://github.com/vtxf/dsh-session-delete).

## License

MIT