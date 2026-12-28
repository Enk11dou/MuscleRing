<h1 align="center">MuscleRing</h1>

<p align="center">用自然语言记录力量训练，在肌群图上查看每周训练量。数据保存在本机。</p>

<p align="center">
  <img src="docs/images/home.png" width="32%" alt="肌群图显示近 7 天训练量">
  <img src="docs/images/record.png" width="32%" alt="逐组记录卧推重量、次数和 RPE，用一句话修改最后一组">
  <img src="docs/images/stats.png" width="32%" alt="按动作查看训练次数、完成组数和吨位">
</p>

## 功能

- **自然语言录入**　输入「卧推 65 公斤 4 组，每组 8 次」，再说「最后一组改成 7 次」。可撤销，确认保存后才写入训练历史。
- **逐组记录**　手动调整重量、次数、RPE 和备注，参考上次训练，组间一键计时。
- **肌群图**　查看近 7 天训练量，设定部位目标。疲劳估计仅供参考。
- **训练统计**　按动作比较不同时间段的组数、吨位和历史表现。
- **离线使用**　首次加载后可离线手动记录，支持导出和恢复备份。

## 快速开始

使用 Node.js 24.13+（24.x）和 Python 3.12，在项目根目录运行以下命令。

```bash
npm ci
python3.12 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt -r backend/requirements-agent-lab.txt
npm run build
npm start
```

打开 [localhost:8000](http://localhost:8000)。Windows 下用 `py -3.12` 创建环境，并将 Python 路径换为 `.venv\Scripts\python.exe`。

**AI 可选。** 将 `.env.example` 复制为 `.env`，在服务端配置 `DEEPSEEK_API_KEY` 后重启。使用助手时，当前输入、训练单和本页相关对话会发送给 DeepSeek。启用 AI 后，未识别的新动作可能单独发送名称以匹配肌群。

训练记录保存在当前浏览器的 IndexedDB 中。更换设备、域名或清理站点数据前，请先导出备份。

## 开发

React · TypeScript · Vite · IndexedDB · FastAPI · Pydantic AI · AG-UI

运行 `npm run backend` 和 `npm run dev` 启动开发环境。运行 [自动化测试](frontend/tests/browser/README.md) 无需模型密钥。

## 许可

[MIT](LICENSE) · 人体图使用 [js-rich-body-highlighter](docs/licenses/js-rich-body-highlighter-MIT.txt)。
