# 飞牛网页 SSH

在飞牛 fnOS 桌面中打开终端窗口，通过 SSH 操作 NAS 本机。开发者和发布者：**youshidada**。

当前发布 **1.0.2 内网版**。公网 FN Connect 入口尚未通过验证，不在此版本的支持范围内。

## 下载安装

从 [Releases](https://github.com/youshidada/fnos_ssh_tool/releases) 下载 `fn-webssh-v1.0.2.fpk` 和校验文件。

1. 在飞牛应用中心手动安装 FPK；应用依赖 `nodejs_v24` 运行时。
2. 在飞牛设置中开启 SSH，确保使用的账号具有 SSH 登录权限。
3. 通过内网地址登录飞牛，在桌面打开「飞牛网页 SSH」。
4. 输入 NAS 的 SSH 用户名和密码，即可使用终端。

本版本通过 FPK 手动分发，不代表已经上架飞牛应用商店。需要支持统一网关的 fnOS；不同系统版本、CPU 架构仍需实机验证。

## 功能

- 交互终端，支持中文、滚动、复制粘贴、窗口尺寸同步和字号调整。
- 默认浅色界面，可切换夜蓝、石墨、护眼绿和高对比主题。
- 仅连接 NAS 本机：先尝试 `127.0.0.1:22`，再尝试本机网卡 IPv4 地址。
- 页面和 WebSocket 通过 fnOS 统一网关访问；服务端检查网关提供的管理员身份。
- 连接诊断可查看 WebSocket 状态、网关身份、22 端口检测和最近应用日志，支持复制报告。
- 浏览器正常断开连接或停止应用时关闭 SSH 会话。

## 安全边界

应用不会保存 SSH 密码，也不记录终端输入输出。命令按 SSH 登录账号的权限执行，root 账号可完整控制主机。

使用 HTTP 访问时，浏览器到飞牛网关之间没有 TLS 加密，SSH 密码和终端内容可能被网络中的攻击者截获。建议使用 NAS 的 HTTPS 地址，且只在可信内网使用。

应用通过 Unix Socket 接入网关，不额外公开 TCP 管理端口。管理员鉴权依赖 fnOS 网关转发的身份信息；请勿绕过网关向网络暴露后端服务。开发预览模式会跳过这项网关鉴权，只绑定本机地址。

此工具尚未经过独立安全审计。提交诊断报告前请检查其中的地址、用户名和路径；日志中不应包含密码或命令内容。

## 本地开发

需要 Node.js 24 和 pnpm 11.25.0：

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

访问 `http://127.0.0.1:3080/app/fn-webssh/`。预览连接的 SSH 服务位于运行后端的机器，而不是浏览器所在的远程 NAS。

## 构建 FPK

安装官方 `fnpack`（本项目使用 1.2.3），再执行：

```sh
pnpm install --frozen-lockfile
pnpm run package
```

也可以通过 `FNPACK_BIN` 指定工具的完整路径。Windows PowerShell 示例：

```powershell
$env:FNPACK_BIN = "C:\path\to\fnpack.exe"
pnpm run package
```

输出为 `packaging/fnos/fn-webssh.fpk`。Linux 构建时保留 `packaging/fnos/cmd/` 中脚本的可执行权限。产物需要在目标 NAS 验证安装、启停、升级和 SSH 交互。

## 文件结构

- `src/`、`index.html`：终端界面和主题。
- `server.mjs`：WebSocket、SSH 连接、网关校验和诊断。
- `packaging/fnos/`：应用清单、生命周期脚本、桌面入口和图标。
- `scripts/`：打包与图标生成脚本。
- [CHANGELOG.md](CHANGELOG.md)：更新记录。

依赖包保留各自的许可证，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
