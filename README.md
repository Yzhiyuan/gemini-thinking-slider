# Gemini 思考等级滑杆

在 Gemini 网页输入框右侧，点一次模型名就能换模型、调思考等级。滑块会跟手移动，松开时才提交；也可以直接点「低」「中」「高」。实际显示的模型和档位取决于当前账号的 Gemini 菜单。

**[安装或更新脚本](https://raw.githubusercontent.com/Yzhiyuan/gemini-thinking-slider/main/gemini-thinking-slider.user.js)**

<img src="docs/slider.png" width="303" alt="在本地模拟菜单中，Neon 模型已选中，模型列表底部的思考等级滑杆停在中档。">

## 在 Edge 中安装

1. 安装浏览器扩展 [篡改猴（Tampermonkey）](https://www.tampermonkey.net/)。
2. 打开 `edge://extensions`，进入篡改猴的「详细信息」，打开「允许用户脚本」。旧版 Edge 若没有这个开关，可在扩展管理页打开「开发人员模式」。[篡改猴官方说明](https://www.tampermonkey.net/faq.php?locale=en&q=Q209)
3. 点击上方安装链接，在篡改猴页面点「安装」或「更新」，然后刷新 [Gemini](https://gemini.google.com/)。

从本地安装过 2.2.1 的用户也请点一次安装链接，切换到 GitHub 更新源。若同时启用了 Greasy Fork 的 **Gemini Thinking Level Switch**，可在篡改猴里停用旧脚本，避免两个控件同时接管模型入口。

## 使用

- **选模型**　点输入框右侧的模型名，再点列表中的模型。页面会读取该模型提供的思考档位。
- **调档位**　拖动滑块后松开，或直接点档位文字。面板会保持打开，也可以立即点外部关闭。脚本会继续提交，并核对 Gemini 确认的档位。
- **键盘操作**　用 Tab 聚焦滑杆，方向键切换相邻档位，Home / End 跳到两端，Esc 收起面板。

如果当前模型没有提供思考等级，面板只显示模型列表。如果切换未获 Gemini 确认，可点提示下方的「打开 Gemini 原生菜单」查看实际选项。

## 本地验证

需要 Microsoft Edge 和 Python 3.10+。鼠标拖动测试另需 Node.js 22.4+，无需安装 npm 或 pip 依赖。在仓库根目录运行以下命令（Linux 下可将 `python` 换成 `python3`）。

```sh
python tests/edge_regression.py
python tests/edge_regression.py --pointer
```

测试使用临时 Edge 配置和本地模拟菜单，覆盖拖动只提交一次、点完立即关闭再打开、原生菜单分批加载、旧标题延迟更新和禁用档位。全部通过时，终端会显示 `ALL TESTS PASSED`。

## 许可与致谢

本项目采用 [MIT 许可证](LICENSE)。灵感来自 Papo 在 Greasy Fork 发布的 [Gemini Thinking Level Switch](https://greasyfork.org/en/scripts/602399-gemini-thinking-level-switch)，原脚本标注 MIT，脚本头署名为 Gemini。
