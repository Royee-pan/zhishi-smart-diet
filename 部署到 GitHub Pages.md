# 部署到 GitHub Pages

作业要求「网页项目需部署到 GitHub Pages，确保链接可正常访问，仅上传代码不视为完成部署」。以下是从零到可访问链接的完整步骤。

---

## 一、准备

- 一个 GitHub 账号（没有就去 github.com 注册，免费）
- 本作品的全部源码（`index.html`、`styles.css`、`data.js`、`engine.js`、`art.js`、`app.js`、`test/`、`README.md`）
- 安装 Git（可选，也可以完全用网页上传）

---

## 二、创建仓库

1. 登录 GitHub，点右上角 `+` → **New repository**
2. 填写：
   - **Repository name**：`smartdiet`（可自定，只能用英文、数字、连字符）
   - **Visibility**：选 **Public**（Pages 免费版要求公开仓库）
   - 不要勾选 "Add a README file"（我们会自己传）
3. 点 **Create repository**

---

## 三、上传代码

### 方式 A：网页上传（不需要装 Git）

1. 进入刚创建的仓库，点 **Add file → Upload files**
2. 把 `index.html`、`styles.css`、`data.js`、`engine.js`、`art.js`、`app.js`、`README.md` 一起拖进上传区
3. **重要**：`index.html` 必须在仓库根目录，不能放进子文件夹，否则 Pages 找不到首页
4. 底部 Commit changes 填一句 `init: 智食 SmartDiet`，点 **Commit changes**
5. 再传一次 `test/` 目录：Upload files → 直接把整个 `test` 文件夹拖进去

### 方式 B：命令行

```bash
cd 项目目录
git init
git add .
git commit -m "init: 智食 SmartDiet"
git branch -M main
git remote add origin https://github.com/<你的用户名>/smartdiet.git
git push -u origin main
```

> 第一次 push 会要求登录。GitHub 已不支持密码，需要在
> Settings → Developer settings → Personal access tokens 生成一个 token 当密码用。

---

## 四、开启 GitHub Pages

1. 进入仓库，点 **Settings**（顶部标签栏）
2. 左侧菜单找到 **Pages**
3. **Source** 选 `Deploy from a branch`
4. **Branch** 选 `main`，目录选 `/ (root)`
5. 点 **Save**
6. 等待 1–3 分钟，刷新页面，顶部会出现绿色提示：

```
Your site is live at https://<用户名>.github.io/smartdiet/
```

这个链接就是作业要提交的**可访问链接**。

---

## 五、验证

用手机浏览器打开上面的链接，确认：

- [ ] 首屏出现「智食」大字与标语，三张菜品卡有图有菜名
- [ ] 能注册账号，能走完三步建档
- [ ] 「今日」页出现 9 道菜的餐单
- [ ] 点「就吃这个」，热量环数字变化
- [ ] 点菜名能看做法步骤

> 手机上如果样式异常，先强制刷新（下拉刷新或清缓存），Pages 首次部署的 CDN 缓存有时会滞后几分钟。

---

## 六、常见问题

**Q1：链接打开是 404**
- 检查仓库根目录是否**直接**有 `index.html`（不是 `zhishi/index.html`）
- 检查 Settings → Pages 的 Branch 是否已保存成功
- 首次部署需要等几分钟

**Q2：页面能开但样式全丢**
上传时 `styles.css` 没传上去，或文件名大小写不一致（GitHub Pages 区分大小写，必须是 `styles.css` 而不是 `Styles.css`）。

**Q3：改完代码线上没变**
Pages 有缓存。等 1–2 分钟，或强刷（Ctrl/Cmd + Shift + R）。

**Q4：想用自己的域名**
Settings → Pages → Custom domain 填写域名，然后在域名服务商加一条 CNAME 记录指向 `<用户名>.github.io`。

**Q5：仓库必须是 Public 吗**
免费账号的 Pages 只支持公开仓库。私有仓库需要 GitHub Pro。

---

## 七、提交清单对照

| 作业要求 | 本作品对应 |
| --- | --- |
| 作品源码上传至 GitHub | 六个源文件 + `test/` + `README.md` |
| 制作说明 | `README.md`（技术方案、功能、目录说明） |
| 运行说明 | `运行说明.md` |
| 可正常访问的仓库链接 | `https://github.com/<用户名>/smartdiet` |
| 部署到 GitHub Pages 的访问链接 | `https://<用户名>.github.io/smartdiet/` |
| 确保链接可正常访问 | 按第五节逐项验证 |
