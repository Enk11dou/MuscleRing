# 自动化测试

在根目录完成 [本地安装](../../../README.md#快速开始) 后，停止占用 4173 和 8000 端口的开发服务，运行以下命令。

```bash
.venv/bin/python -m pip install -r backend/requirements-dev.txt
npx playwright install chromium
npm run check
```

`check` 依次运行类型检查与构建、Node 单元测试、pytest 和 Chromium 测试。Playwright 在独立浏览器上下文中使用合成数据，覆盖逐组编辑、AI 草稿回滚、离线使用、统计和备份恢复。AI 与语音使用模拟响应，不验证模型效果或真机麦克风。

浏览器套件只运行 `*.spec.ts`。LAN 用例需单独启动 `npm run dev:lan` 并提供 `MUSCLERING_PHONE_URL`，常规检查会跳过它。已停用的计划、历史建议和旧界面不再作为验收目标。后端测试检查已停用接口不会转发训练历史。
