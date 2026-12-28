# 从一句话到一条训练记录

以首页的卧推为例。输入「卧推 65 公斤，4 组，每组 8 次」，再输入「最后一组改成 7 次」。保存后，统计页显示 **2,015 kg·次**，即 65 × (8 + 8 + 8 + 7)。

![训练记录的数据流](images/architecture.svg)

## AI 如何只改最后一组

1. [编辑器](../frontend/src/app/App.tsx)把当前表格交给 [Agent 客户端](../frontend/src/app/workout-agent.ts)。每一轮都以当前草稿为准，手动修改会带入下一轮。
2. 客户端通过 AG-UI 请求 FastAPI 的 `/api/v1/workout-agent`。[服务端工具](../backend/agent_lab.py)按动作和组的 ID 定位目标。修改第四组次数时，其余组的重量、次数和顺序保持不变。
3. 客户端等本轮成功结束，再校验 ID、单位、数值和肌群映射。响应中断、校验失败或表格已被手动修改时，旧响应不能覆盖当前草稿。用户也可以撤销本轮修改。

模型可能理解错训练描述。请在保存前核对表格。完整训练库留在当前浏览器中，服务端没有直接写入该库的权限。

## 草稿和历史如何分开

草稿可以自动保存在本机。点击保存时，[存储层](../frontend/src/data/workout-repository.ts)会检查记录修订号与草稿标识，在同一个 IndexedDB 事务中写入训练并处理草稿。遇到版本冲突时，事务中止，已有记录保留。

[肌群匹配](../frontend/src/app/training-load.ts)优先使用本地信息。启用 AI 时，未识别的新动作可在训练保存后按名称补充部位。后台结果只能在原修订号仍有效时写回，失败不影响已保存的训练。

## 统计如何复核

[吨位](../frontend/src/domain/recorded-tonnage.ts)按已完成组计算。上例第四组少做一次，吨位就从 2,080 降到 2,015 kg·次，完成组数仍为 4。训练量按主力部位 1、协同部位 0.5 折算。未识别的部位保持未知。

[疲劳估计](../frontend/src/domain/fatigue.ts)使用独立的时间衰减规则，不能用于判断生理恢复程度。

## 相关测试

- [手动改表、撤销与过期响应](../frontend/tests/browser/workout-agent.spec.ts)
- [自动匹配与后台写入冲突](../frontend/tests/browser/training-review.spec.ts)
- [备份恢复与迁移回滚](../frontend/tests/browser/backup-migration.spec.ts)

[返回项目首页](../README.md)
