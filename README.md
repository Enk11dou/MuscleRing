<h1 align="center">
  <img src="docs/images/musclering.svg" width="32" alt="" align="absmiddle">
  MuscleRing
</h1>

<p align="center"><strong>用一句话，记录每一次力量训练。</strong></p>
<p align="center">逐组核对重量和次数，用肌群图回顾近 7 天的训练。</p>

<p align="center">
  <a href="https://github.com/Enk11dou/MuscleRing/releases/latest"><img src="https://img.shields.io/github/v/release/Enk11dou/MuscleRing?color=547d17&amp;label=release" alt="最新版本"></a>
  <a href="https://github.com/Enk11dou/MuscleRing/actions/workflows/ci.yml"><img src="https://github.com/Enk11dou/MuscleRing/actions/workflows/ci.yml/badge.svg?branch=main" alt="主分支自动化测试"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Enk11dou/MuscleRing?color=547d17" alt="MIT 许可"></a>
</p>

<p align="center">
  <a href="#核心功能">核心功能</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#技术架构">技术架构</a>
</p>

![演示：卧推 65 公斤，4 组，每组 8 次。把最后一组改成 7 次，保存后查看肌群图和吨位。](docs/images/workout.gif)

<p align="center"><sub>15 秒演示 · 实际应用界面，示例数据与模拟 AI 回复。</sub></p>

## 核心功能

<p align="center">
  <img src="docs/images/home.png" width="32%" alt="肌群图显示近 7 天 4 次训练，共 16 组">
  <img src="docs/images/record.png" width="32%" alt="卧推训练单，输入「最后一组改成 7 次」">
  <img src="docs/images/stats.png" width="32%" alt="修改并保存后，卧推 4 组的吨位为 2,015 kg·次">
</p>

- **肌群图**　按部位查看训练量、设置目标。疲劳估计仅供参考。
- **逐组记录**　可参考上次训练，手动调整重量、次数、RPE 和备注，组间一键计时。
- **AI 助手**　用自然语言补组或修改指定组。可撤销，确认保存后才写入训练历史。
- **训练统计**　按动作比较近 7 天、前 7 天和近 28 天的组数与吨位。
- **离线使用**　首次加载后可离线手动记录，支持导出与恢复备份。

## 快速开始

使用 Node.js 24.x（≥ 24.13）和 Python 3.12。手动记录无需 API 密钥。

```bash
git clone https://github.com/Enk11dou/MuscleRing.git
cd MuscleRing
npm ci
python3.12 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt -r backend/requirements-agent-lab.txt
npm run build
npm start
```

打开 [localhost:8000](http://localhost:8000)。训练记录保存在当前浏览器的 IndexedDB 中，换设备、换域名或清理站点数据前请先导出备份。

<details>
<summary>Windows 安装说明</summary>

用 `py -3.12 -m venv .venv` 创建环境，将安装依赖命令中的 Python 路径换为 `.venv\Scripts\python.exe`。

</details>

<details>
<summary>启用 AI 助手与数据说明</summary>

将 `.env.example` 复制为 `.env`，填写服务端的 `DEEPSEEK_API_KEY` 并重启。请勿提交密钥。

使用助手时，当前输入、训练单和本页相关对话会发送给 DeepSeek。启用 AI 后，保存时仍无法识别的新动作可能单独发送名称以匹配肌群。完整训练历史不会随请求上传。调试记录可能包含输入原文，分享前请检查内容。

</details>

## 技术架构

![浏览器中手动编辑或通过可选的 AI 服务修改草稿。用户保存后，IndexedDB 持久化训练记录，浏览器据此计算统计数据。](docs/images/architecture.svg)

在两个终端分别运行 `npm run backend` 和 `npm run dev`，即可启动开发环境。

[从一句话到一条训练记录](docs/architecture.md) · [运行自动化测试](frontend/tests/browser/README.md)

## 许可

[MIT](LICENSE) · 人体图使用 [js-rich-body-highlighter](docs/licenses/js-rich-body-highlighter-MIT.txt)。
