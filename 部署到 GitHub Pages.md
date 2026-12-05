# 部署到 GitHub Pages（已完成 · 实录）

> **状态：已上线**　部署日期：2026-12-05
> **可访问链接：https://royee-pan.github.io/zhishi-smart-diet/**
> 作业要求「网页项目需部署到 GitHub Pages，确保链接可正常访问，仅上传代码不视为完成部署」——本文既是部署实录，也是可复现的步骤说明。

---

## 一、部署结果

| 项目 | 内容 |
| --- | --- |
| 源码仓库 | https://github.com/Royee-pan/zhishi-smart-diet |
| Pages 访问链接 | **https://royee-pan.github.io/zhishi-smart-diet/** |
| 仓库可见性 | Public（Pages 免费版要求） |
| 部署源 | `main` 分支 · `/`（根目录） |
| 推送文件 | 55 个（含 32 张菜品照片、4 张 README 截图、7 个源码文件、课程材料） |
| 仓库体积 | 约 11 MB（已排除 `img/raw/` 的 52 MB 原始生成图） |
| 构建状态 | `built`，首次构建约 40 秒 |
| 线上校验 | 全部 55 个文件 HTTP 200，无坏链 |

---

## 二、实际部署步骤

### 1. 创建仓库

GitHub → 右上角 `+` → **New repository**：

- **Repository name**：`zhishi-smart-diet`
- **Visibility**：**Public**
- 不勾 "Add a README file"（本地已有）
- 点 **Create repository**

### 2. 推送代码

仓库根目录必须是 `index.html` 所在层级，不能多套一层文件夹。

```bash
cd submission
git init -b main
git add -A
git commit -m "智食 SmartDiet · 初始提交：个性化膳食推荐与饮食记录"
git remote add origin https://github.com/Royee-pan/zhishi-smart-diet.git
git push -u origin main
```

> `.gitignore` 已排除 `img/raw/`（52 MB 原始生成图，带完整 AIGC 标识，只留本地）。仓库里用的是 `img/dish/*.jpg`——已按界面构图裁切并压缩到 720×720。

> GitHub 已不支持密码推送，需在 Settings → Developer settings → Personal access tokens 生成 Token 当作密码使用（勾 `repo` 与 `workflow`）。

### 3. 开启 Pages

**网页操作**：仓库 → **Settings** → 左侧 **Pages** → Source 选 `Deploy from a branch` → Branch 选 `main`、目录 `/ (root)` → **Save**。

**命令行等价操作**（本次实际使用）：

```bash
curl -X POST \
  -H "Authorization: token <你的Token>" \
  -H "Accept: application/vnd.github+json" \
  https://api.github.com/repos/Royee-pan/zhishi-smart-diet/pages \
  -d '{"source":{"branch":"main","path":"/"}}'
```

### 4. 等待构建

首次约 30–90 秒。查询状态：

```bash
curl -H "Authorization: token <你的Token>" \
  https://api.github.com/repos/Royee-pan/zhishi-smart-diet/pages/builds/latest
```

`status` 变为 `built` 即可访问。

---

## 三、部署后验证

用手机浏览器打开链接，逐项确认：

- [x] 首屏出现「智食」大字与标语，三张菜品卡**有实拍照片**（清蒸鲈鱼 / 番茄炒蛋 / 蒜蓉西兰花）
- [x] 能注册账号，能走完三步建档
- [x] 「今日」页出现 9 道菜的餐单
- [x] 点「就吃这个」，热量环数字变化
- [x] 点菜名能看做法步骤
- [x] 菜品照片、样式表、脚本全部加载成功（无 404）

> 自动化校验：对部署目录下全部 55 个文件逐一发起请求，全部返回 `200`；`img/dish/001.jpg` 返回 `image/jpeg`、128,037 字节。

> Pages 首次部署的 CDN 缓存有时滞后几分钟。若样式异常，先强刷（下拉刷新或 Ctrl/Cmd + Shift + R）。

---

## 四、常见问题

**Q1：链接打开是 404**
- 检查仓库根目录是否**直接**有 `index.html`（不是 `zhishi/index.html`）
- 检查 Settings → Pages 的 Branch 是否保存成功
- 首次部署需要等 1–3 分钟

**Q2：页面能开但样式全丢**
`styles.css` 没传上去，或文件名大小写不一致。GitHub Pages 区分大小写，必须是 `styles.css`。

**Q3：菜品照片显示空白，但本地打开正常**
检查 `photos.js` 与 `img/dish/` 是否都在仓库内，且相对路径为 `img/dish/001.jpg`（不带前导 `/`）。本次部署已确认两者齐全。

**Q4：改完代码线上没变**
Pages 有缓存，等 1–2 分钟或强刷。

**Q5：想用自己的域名**
Settings → Pages → Custom domain 填写域名，再在域名服务商加一条 CNAME 记录指向 `royee-pan.github.io`。

**Q6：仓库必须是 Public 吗**
免费账号的 Pages 只支持公开仓库，私有仓库需 GitHub Pro。

---

## 五、提交对照

| 作业要求 | 本作品对应 |
| --- | --- |
| 作品源码上传至 GitHub | https://github.com/Royee-pan/zhishi-smart-diet |
| 制作说明 | `README.md`（技术方案、功能、目录说明） |
| 运行说明 | `运行说明.md` |
| 可正常访问的仓库链接 | https://github.com/Royee-pan/zhishi-smart-diet |
| 部署到 Pages 的访问链接 | **https://royee-pan.github.io/zhishi-smart-diet/** |
| 确保链接可正常访问 | 已完成，见第三节 |
