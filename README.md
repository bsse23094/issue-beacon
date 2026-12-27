# ✨ IssueBeacon  
## GitHub Issue Explorer & Analytics

**ILLUMINATE YOUR CODEBASE**  
A premium GitHub analytics and issue exploration platform built with **Angular 19** and **Tailwind CSS**.

[![Angular](https://img.shields.io/badge/Angular-19.2-DD0031?logo=angular)](https://angular.io/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-3.4-06B6D4?logo=tailwindcss)](https://tailwindcss.com/)

---

## 🌐 Live Demo

- **GitHub Pages:**  
  https://bsse23094.github.io/issue-beacon/

- **Vercel:**  
  https://issue-beacon-dpwfn9s0d-ahmed-ayyans-projects.vercel.app

---

## ✨ Features

### 🎨 Premium UI / UX
- Ultra-transparent **glassmorphism**
- Particle network canvas background  
- Smooth fade-in / slide / scale animations  
- Premium typography (Lexend, DM Sans, Instrument Sans)  
- Fully responsive layout  

### 🔍 Issue Explorer
- Browse issues from any public repository  
- Advanced filters: state, sort, direction, labels  
- Real‑time search  
- Secure markdown rendering  
- Pagination with GitHub Link header support  
- Issue detail modal with comments & metadata  

### 📊 Repository Analytics
- Statistics: stars, forks, watchers, issues, size  
- Language distribution donut chart  
- Contributor bar chart  
- Repository metadata  

### 📈 Commit Analytics
- Past‑30‑day commit timeline  
- 24‑hour frequency heatmap  
- Weekly/monthly stats & averages  
- Full commit history list  

### 👥 User Comparison
- Side‑by‑side comparison dashboard  
- Impact score algorithm  
- Language breakdown  
- Top repositories  
- Comparison matrix  

---

## 🧰 Tech Stack

| Category | Tech |
|---------|------|
| Framework | Angular 19 |
| Language | TypeScript 5.7 |
| Styling | Tailwind CSS 3.4 |
| State | RxJS 7.8 |
| HTTP | Angular HttpClient |
| Charts | Chart.js 4.5 |
| Markdown | Marked + DOMPurify |
| Storage | IndexedDB (idb) |
| Hosting | GitHub Pages, Vercel, Netlify |

---

## 🚀 Quick Start

### Prerequisites
- Node.js 22  
- npm  
- Git  

### Installation

```bash
git clone https://github.com/bsse23094/issue-beacon.git
cd issue-beacon
npm ci

# Create the ignored development configuration (leave githubToken empty).
cp src/environments/environment.template.ts src/environments/environment.local.ts
```

### Run

```bash
npm start
```

On Windows PowerShell use `Copy-Item src/environments/environment.template.ts src/environments/environment.local.ts` instead of cp if needed. On an existing checkout, preserve an existing local configuration. Then open **http://localhost:4200**.

---

## GitHub API rate limits and credential safety

The application can query public GitHub data without a token. Cache results, narrow searches, and respect API rate-limit responses.

All Angular environment values used by this client are compiled into browser-delivered JavaScript. A secret is not protected merely because an environment file is ignored by Git. Both environment.ts and environment.prod.ts are tracked; keep their githubToken values empty, and never put credentials in a published build. The development configuration uses the ignored environment.local.ts file. Keep that token empty for normal use too.

If authentication is needed for a deployed application, use a server-side credential flow with narrow permissions and explicit request limits; that architecture is not implemented here. See [rate-limit troubleshooting](RATE_LIMIT_FIX.md).
---

## 📖 Usage

### Browse Issues
- Enter repo owner + name  
- Filter by state, sort, labels  
- Search bar updates results instantly  
- Click an issue to view full details  

### Repository Analytics
- Star/fork counts  
- Languages donut chart  
- Contributors bar chart  

### Commit History
- Commit timeline  
- Hourly heatmap  
- Detailed commit list  

### User Comparison
- Two‑user comparison  
- Impact score  
- Most‑used languages  
- Top repos  

---

## 🏗 Architecture

```
src/
├── app/
│   ├── components/
│   │   ├── issue-list/
│   │   ├── issue-detail/
│   │   ├── repo-stats/
│   │   ├── commit-history/
│   │   └── user-compare/
│   ├── services/
│   │   ├── github.service.ts
│   │   ├── db.service.ts
│   │   ├── theme.service.ts
│   │   └── markdown.service.ts
│   ├── app.component.ts
│   ├── app.routes.ts
│   └── app.config.ts
├── environments/
├── styles.css
└── index.html
```

---

## 🎨 Design System

### Glass Variables

```css
--glass-surface: rgba(15, 20, 32, 0.08);
--glass-surface-hover: rgba(15, 20, 32, 0.13);
--glass-blur: blur(20px) saturate(180%);
```

### Gradients

```css
--gradient-primary: linear-gradient(135deg, #667eea, #764ba2);
--gradient-success: linear-gradient(135deg, #f093fb, #f5576c);
```

---

## 📦 Deployment

### GitHub Pages

```bash
npm run build -- --base-href=/issue-beacon/
npx angular-cli-ghpages --dir=dist/github-issue-explorer/browser
```

### Vercel

```bash
npm install -g vercel
vercel --prod
```

### Netlify
Upload the build folder:
```
dist/github-issue-explorer/browser/
```

---

## 🧪 Testing

```bash
npm test
npm test -- --watch=false --browsers=ChromeHeadless --code-coverage
```

---

## 🔮 Roadmap

- [ ] Organization analytics  
- [ ] PR analytics  
- [ ] Regex search  
- [ ] Widgets & customizable dashboard  
- [ ] Multi‑repo comparisons  
- [ ] PWA mode  
- [ ] Export to CSV/JSON  

---

## 🤝 Contributing

1. Fork  
2. Create branch  
3. Commit  
4. Push  
5. Open PR  

Never commit credentials or embed them in the published client. Keep tracked environment files token-free.

---

## 📝 License
The README previously identified MIT; no root LICENSE file is currently present. Confirm the license with the repository owner before reuse or redistribution.

---

## 👤 Author
**Ahmed Ayyan**  
GitHub: https://github.com/bsse23094

---

**Built using Angular 19 + Tailwind CSS**
