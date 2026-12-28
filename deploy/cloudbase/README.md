# 容器运行说明

在项目根目录执行 `npm run build` 和 `npm run package:cloudbase`。打包脚本使用 zip 和 unzip，将前端产物、后端运行文件与容器配置打包到项目上一级目录。

在解压后的目录构建 Docker 镜像。容器监听 9000 端口，健康探针为 `GET /healthz`。通过服务端环境变量设置准确的 HTTPS 来源和独立的访问密码，参考 `runtime.env.example`。保持公开访问关闭。使用 AI 时另行配置服务端密钥。

浏览器按来源隔离训练记录。切换域名前请先导出备份。
